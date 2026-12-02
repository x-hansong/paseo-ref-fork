import {
  defineAgentTool,
  type AgentToolContext,
  type AgentToolDefinition,
} from "@getpaseo/plugin/server";
import { z } from "zod";
import {
  REF_FORK_METADATA_KEY,
  refForkLineageSchema,
  type RefForkAncestor,
  type RefForkLineage,
} from "../shared/contracts";
import { loadSnapshotByPath } from "./storage";
import {
  singleLinePreview,
  truncateHead,
  truncateTail,
  type StoredSnapshot,
  type StoredTurn,
} from "./timeline";

export function parseLineage(
  metadata: Readonly<Record<string, unknown>> | undefined | null,
): RefForkLineage | null {
  if (!metadata || typeof metadata !== "object") return null;
  const raw = metadata[REF_FORK_METADATA_KEY];
  if (!raw || typeof raw !== "object") return null;
  const parsed = refForkLineageSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

async function resolveAncestorSnapshot(
  context: AgentToolContext,
  ancestorIndex: number,
): Promise<
  | { ok: true; lineage: RefForkLineage; ancestor: RefForkAncestor; snapshot: StoredSnapshot }
  | { ok: false; error: string }
> {
  let lineage = parseLineage(context.agent.metadata);
  if (!lineage) {
    try {
      const refreshed = await context.paseo.agents.ref(context.agent.id).refresh();
      const refreshedMeta = (refreshed?.agent as { metadata?: Record<string, unknown> } | undefined)
        ?.metadata;
      lineage = parseLineage(refreshedMeta);
    } catch {
      // Ignore refresh errors and report missing lineage below.
    }
  }

  if (!lineage || lineage.ancestors.length === 0) {
    return {
      ok: false,
      error: "This agent has no Reference Fork parent session metadata attached.",
    };
  }

  const idx = Math.max(0, ancestorIndex);
  const ancestor = lineage.ancestors[idx];
  if (!ancestor) {
    return {
      ok: false,
      error: `ancestorIndex ${idx} is out of range. Available ancestor indices: 0..${lineage.ancestors.length - 1}.`,
    };
  }

  const snapshot = await loadSnapshotByPath(ancestor.snapshotPath);
  if (!snapshot) {
    return {
      ok: false,
      error: `Parent session snapshot file could not be loaded from ${ancestor.snapshotPath}.`,
    };
  }

  return { ok: true, lineage, ancestor, snapshot };
}

function formatTurnForReading(
  turn: StoredTurn,
  options: { includeToolOutputs: boolean; includeReasoning: boolean },
): string {
  const sections: string[] = [
    `## Turn #${turn.turnIndex}${turn.timestamp ? ` (${turn.timestamp})` : ""} [seq ${turn.seqStart}..${turn.seqEnd}]`,
  ];

  if (turn.userMessages.length > 0) {
    sections.push(`### User\n${turn.userMessages.join("\n\n")}`);
  }

  if (turn.assistantMessages.length > 0) {
    sections.push(`### Assistant\n${turn.assistantMessages.join("\n\n")}`);
  }

  if (turn.errors.length > 0) {
    sections.push(`### Errors\n${turn.errors.map((e) => `- ${e}`).join("\n")}`);
  }

  if (turn.toolCalls.length > 0) {
    const toolLines: string[] = [];
    for (const tc of turn.toolCalls) {
      toolLines.push(`- \`${tc.summary}\` [${tc.status}]`);
      if (tc.error) {
        toolLines.push(`  Error: ${truncateHead(tc.error, 1200)}`);
      }
      if (options.includeToolOutputs && tc.output) {
        toolLines.push("  ```text");
        toolLines.push(truncateTail(tc.output, 3500));
        toolLines.push("  ```");
      }
    }
    sections.push(`### Tool Calls (${turn.toolCalls.length})\n${toolLines.join("\n")}`);
  }

  if (options.includeReasoning && turn.reasoning.length > 0) {
    sections.push(`### Reasoning\n${turn.reasoning.join("\n\n")}`);
  }

  return sections.join("\n\n");
}

function buildSnippet(text: string, matchIndex: number, matchLength: number, radius = 160): string {
  const start = Math.max(0, matchIndex - radius);
  const end = Math.min(text.length, matchIndex + matchLength + radius);
  const prefix = start > 0 ? "…" : "";
  const suffix = end < text.length ? "…" : "";
  return `${prefix}${text.slice(start, end).replace(/\s+/g, " ")}${suffix}`;
}

export const listParentTurnsTool: AgentToolDefinition = defineAgentTool({
  name: "list_parent_turns",
  title: "List parent session turns",
  description:
    "Browse the turn index of the parent session (read-only external memory). Shows each turn's number, user prompt preview, modified files, tool count, and size so you can decide which turns to read with read_parent_session.",
  input: z.object({
    ancestorIndex: z
      .number()
      .int()
      .min(0)
      .optional()
      .default(0)
      .describe("0 = direct parent (default), 1 = grandparent, etc."),
    offset: z
      .number()
      .int()
      .min(0)
      .optional()
      .default(0)
      .describe("Zero-based turn offset for paging."),
    limit: z
      .number()
      .int()
      .min(1)
      .max(100)
      .optional()
      .default(30)
      .describe("Maximum number of turns to return (1..100)."),
  }),
  async execute({ ancestorIndex, offset, limit }, context) {
    const resolved = await resolveAncestorSnapshot(context, ancestorIndex);
    if (!resolved.ok) {
      return { isError: true, text: resolved.error };
    }

    const { lineage, ancestor, snapshot } = resolved;
    const slice = snapshot.turns.slice(offset, offset + limit);
    const lines: string[] = [
      `Parent Session: ${ancestor.sourceTitle} (${ancestor.sourceProvider})`,
      `Indexed Turns: ${snapshot.turns.length} (cutoff #${ancestor.cutoffTurnIndex} of ${ancestor.totalSourceTurns})`,
    ];

    if (lineage.ancestors.length > 1) {
      lines.push(
        `Lineage Chain (${lineage.ancestors.length} ancestors): ${lineage.ancestors
          .map((a, idx) => `[${idx}] ${a.sourceTitle} (${a.cutoffTurnIndex}t)`)
          .join(" -> ")}`,
      );
    }

    lines.push("");
    if (slice.length === 0) {
      lines.push(`No turns at offset ${offset} (total indexed turns: ${snapshot.turns.length}).`);
    } else {
      for (const turn of slice) {
        const user = turn.userMessages.length > 0
          ? singleLinePreview(turn.userMessages.join(" "), 120)
          : "(no prompt)";
        const assistant =
          turn.assistantMessages.length > 0
            ? singleLinePreview(turn.assistantMessages[turn.assistantMessages.length - 1]!, 120)
            : "(no reply)";
        const files =
          turn.modifiedFiles.length > 0
            ? `\n  edited: ${turn.modifiedFiles.join(", ")}`
            : "";
        lines.push(
          `#${turn.turnIndex} (${turn.toolCalls.length} tools, ~${turn.charCount} chars)\n  user: ${user}\n  assistant: ${assistant}${files}`,
        );
      }
    }

    if (offset + slice.length < snapshot.turns.length) {
      lines.push("");
      lines.push(
        `More turns available: call list_parent_turns with offset=${offset + slice.length}.`,
      );
    }

    return {
      text: lines.join("\n"),
      structuredContent: {
        ancestorIndex,
        totalAncestors: lineage.ancestors.length,
        totalTurns: snapshot.turns.length,
        offset,
        returned: slice.length,
      },
    };
  },
});

export const searchParentSessionTool: AgentToolDefinition = defineAgentTool({
  name: "search_parent_session",
  title: "Search parent session",
  description:
    "Search the parent session's external memory by keyword or regex. Returns matching turn numbers and surrounding snippets so you can selectively inspect them with read_parent_session.",
  input: z.object({
    query: z.string().min(1).describe("Keyword or regular expression pattern to search for."),
    mode: z
      .enum(["substring", "regex"])
      .optional()
      .default("substring")
      .describe("Case-insensitive substring (default) or regex."),
    scope: z
      .enum(["all", "user", "assistant", "tool", "reasoning"])
      .optional()
      .default("all")
      .describe("Which part of each turn to search."),
    ancestorIndex: z
      .number()
      .int()
      .min(0)
      .optional()
      .default(0)
      .describe("0 = direct parent (default), 1 = grandparent, etc."),
    limit: z
      .number()
      .int()
      .min(1)
      .max(30)
      .optional()
      .default(10)
      .describe("Maximum matches to return (1..30)."),
  }),
  async execute({ query, mode, scope, ancestorIndex, limit }, context) {
    const resolved = await resolveAncestorSnapshot(context, ancestorIndex);
    if (!resolved.ok) {
      return { isError: true, text: resolved.error };
    }

    let regex: RegExp | null = null;
    const lowered = query.toLowerCase();
    if (mode === "regex") {
      try {
        regex = new RegExp(query, "i");
      } catch (err) {
        return {
          isError: true,
          text: `Invalid regex "${query}": ${err instanceof Error ? err.message : String(err)}`,
        };
      }
    }

    const findMatch = (text: string): { index: number; length: number } | null => {
      if (!text) return null;
      if (regex) {
        const m = regex.exec(text);
        return m ? { index: m.index, length: m[0].length } : null;
      }
      const idx = text.toLowerCase().indexOf(lowered);
      return idx >= 0 ? { index: idx, length: query.length } : null;
    };

    const hits: Array<{ turnIndex: number; field: string; snippet: string }> = [];
    const { snapshot } = resolved;

    for (const turn of snapshot.turns) {
      if (hits.length >= limit) break;

      const candidates: Array<{ field: string; text: string }> = [];
      if (scope === "all" || scope === "user") {
        for (const msg of turn.userMessages) {
          candidates.push({ field: "user", text: msg });
        }
      }
      if (scope === "all" || scope === "assistant") {
        for (const msg of turn.assistantMessages) {
          candidates.push({ field: "assistant", text: msg });
        }
      }
      if (scope === "all" || scope === "tool") {
        for (const tc of turn.toolCalls) {
          candidates.push({
            field: `tool:${tc.name}`,
            text: [tc.summary, tc.error ?? "", tc.output ?? ""].filter(Boolean).join("\n"),
          });
        }
        for (const err of turn.errors) {
          candidates.push({ field: "error", text: err });
        }
      }
      if (scope === "all" || scope === "reasoning") {
        for (const r of turn.reasoning) {
          candidates.push({ field: "reasoning", text: r });
        }
      }

      for (const candidate of candidates) {
        if (hits.length >= limit) break;
        const match = findMatch(candidate.text);
        if (match) {
          hits.push({
            turnIndex: turn.turnIndex,
            field: candidate.field,
            snippet: buildSnippet(candidate.text, match.index, match.length),
          });
        }
      }
    }

    if (hits.length === 0) {
      return {
        text: `No matches for "${query}" (mode=${mode}, scope=${scope}) across ${snapshot.turns.length} turns in "${snapshot.sourceTitle}".`,
        structuredContent: { matches: [] },
      };
    }

    const lines = [
      `Found ${hits.length} match(es) for "${query}" in "${snapshot.sourceTitle}":`,
      "",
      ...hits.map((h) => `- **Turn #${h.turnIndex}** [${h.field}]: ${h.snippet}`),
    ];

    return {
      text: lines.join("\n"),
      structuredContent: { matches: hits },
    };
  },
});

export const readParentSessionTool: AgentToolDefinition = defineAgentTool({
  name: "read_parent_session",
  title: "Read parent session turns",
  description:
    "Read specific turns verbatim from the parent session's external memory. Keeps verbose tool outputs collapsed by default to save tokens; set includeToolOutputs=true only when you need command logs or diffs.",
  input: z.object({
    turnStart: z.number().int().min(1).describe("First 1-based turn number to read."),
    turnEnd: z
      .number()
      .int()
      .min(1)
      .optional()
      .describe("Last 1-based turn number to read (inclusive). Defaults to turnStart."),
    includeToolOutputs: z
      .boolean()
      .optional()
      .default(false)
      .describe("Include raw tool outputs (command logs, diffs, file reads). Default false."),
    includeReasoning: z
      .boolean()
      .optional()
      .default(false)
      .describe("Include assistant reasoning/thinking blocks if recorded. Default false."),
    maxChars: z
      .number()
      .int()
      .min(1000)
      .max(40000)
      .optional()
      .default(12000)
      .describe("Maximum character budget for the returned text."),
    ancestorIndex: z
      .number()
      .int()
      .min(0)
      .optional()
      .default(0)
      .describe("0 = direct parent (default), 1 = grandparent, etc."),
  }),
  async execute(
    { turnStart, turnEnd, includeToolOutputs, includeReasoning, maxChars, ancestorIndex },
    context,
  ) {
    const resolved = await resolveAncestorSnapshot(context, ancestorIndex);
    if (!resolved.ok) {
      return { isError: true, text: resolved.error };
    }

    const { snapshot } = resolved;
    const total = snapshot.turns.length;
    if (total === 0) {
      return { text: `Parent session "${snapshot.sourceTitle}" has no recorded turns.` };
    }

    const clampedStart = Math.max(1, Math.min(total, turnStart));
    const clampedEnd = Math.max(clampedStart, Math.min(total, turnEnd ?? clampedStart));

    const selected = snapshot.turns.filter(
      (t) => t.turnIndex >= clampedStart && t.turnIndex <= clampedEnd,
    );

    const body = selected
      .map((turn) => formatTurnForReading(turn, { includeToolOutputs, includeReasoning }))
      .join("\n\n---\n\n");

    const bounded = truncateHead(body, maxChars);
    return {
      text: bounded,
      structuredContent: {
        sourceTitle: snapshot.sourceTitle,
        turnStart: clampedStart,
        turnEnd: clampedEnd,
        totalTurns: total,
        truncated: body.length > maxChars,
      },
    };
  },
});

export const PARENT_MEMORY_TOOLS: readonly AgentToolDefinition[] = [
  listParentTurnsTool,
  searchParentSessionTool,
  readParentSessionTool,
];
