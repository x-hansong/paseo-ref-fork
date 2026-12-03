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

interface ParentMemoryArgs {
  action: "list" | "search" | "read";
  query?: string;
  regex?: boolean;
  scope?: "all" | "user" | "assistant" | "tool" | "reasoning";
  turnStart?: number;
  turnEnd?: number;
  includeToolOutputs?: boolean;
  includeReasoning?: boolean;
  offset?: number;
  limit?: number;
  maxChars?: number;
  ancestorIndex?: number;
}

async function executeParentMemory(args: ParentMemoryArgs, context: AgentToolContext) {
  const ancestorIndex = args.ancestorIndex ?? 0;
  const resolved = await resolveAncestorSnapshot(context, ancestorIndex);
  if (!resolved.ok) {
    return { isError: true, text: resolved.error };
  }

  const { lineage, ancestor, snapshot } = resolved;

  if (args.action === "list") {
    const offset = args.offset ?? 0;
    const limit = Math.min(100, Math.max(1, args.limit ?? 30));
    const slice = snapshot.turns.slice(offset, offset + limit);
    const lines: string[] = [
      `Parent: ${ancestor.sourceTitle} (${ancestor.sourceProvider})`,
      `Indexed Turns: ${snapshot.turns.length} (cutoff #${ancestor.cutoffTurnIndex}/${ancestor.totalSourceTurns})`,
    ];

    if (lineage.ancestors.length > 1) {
      lines.push(
        `Ancestors (${lineage.ancestors.length}): ${lineage.ancestors
          .map((a, idx) => `[${idx}] ${a.sourceTitle} (${a.cutoffTurnIndex}t)`)
          .join(" -> ")}`,
      );
    }

    lines.push("");
    if (slice.length === 0) {
      lines.push(`No turns at offset ${offset} (total: ${snapshot.turns.length}).`);
    } else {
      for (const turn of slice) {
        const user =
          turn.userMessages.length > 0
            ? singleLinePreview(turn.userMessages.join(" "), 120)
            : "(no prompt)";
        const assistant =
          turn.assistantMessages.length > 0
            ? singleLinePreview(turn.assistantMessages[turn.assistantMessages.length - 1]!, 120)
            : "(no reply)";
        const files =
          turn.modifiedFiles.length > 0 ? `\n  edited: ${turn.modifiedFiles.join(", ")}` : "";
        lines.push(
          `#${turn.turnIndex} (${turn.toolCalls.length} tools, ~${turn.charCount} chars)\n  user: ${user}\n  assistant: ${assistant}${files}`,
        );
      }
    }

    if (offset + slice.length < snapshot.turns.length) {
      lines.push("", `More turns: action="list", offset=${offset + slice.length}.`);
    }

    return {
      text: lines.join("\n"),
      structuredContent: {
        action: "list",
        ancestorIndex,
        totalAncestors: lineage.ancestors.length,
        totalTurns: snapshot.turns.length,
        offset,
        returned: slice.length,
      },
    };
  }

  if (args.action === "search") {
    const query = args.query?.trim();
    if (!query) {
      return { isError: true, text: 'action="search" requires a non-empty `query`.' };
    }

    const useRegex = args.regex ?? false;
    const scope = args.scope ?? "all";
    const limit = Math.min(30, Math.max(1, args.limit ?? 10));

    let compiledRegex: RegExp | null = null;
    const lowered = query.toLowerCase();
    if (useRegex) {
      try {
        compiledRegex = new RegExp(query, "i");
      } catch (err) {
        return {
          isError: true,
          text: `Invalid regex "${query}": ${err instanceof Error ? err.message : String(err)}`,
        };
      }
    }

    const findMatch = (text: string): { index: number; length: number } | null => {
      if (!text) return null;
      if (compiledRegex) {
        const m = compiledRegex.exec(text);
        return m ? { index: m.index, length: m[0].length } : null;
      }
      const idx = text.toLowerCase().indexOf(lowered);
      return idx >= 0 ? { index: idx, length: query.length } : null;
    };

    const hits: Array<{ turnIndex: number; field: string; snippet: string }> = [];

    for (const turn of snapshot.turns) {
      if (hits.length >= limit) break;

      const candidates: Array<{ field: string; text: string }> = [];
      if (scope === "all" || scope === "user") {
        for (const msg of turn.userMessages) candidates.push({ field: "user", text: msg });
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
        for (const err of turn.errors) candidates.push({ field: "error", text: err });
      }
      if (scope === "all" || scope === "reasoning") {
        for (const r of turn.reasoning) candidates.push({ field: "reasoning", text: r });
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
        text: `No matches for "${query}" (regex=${useRegex}, scope=${scope}) across ${snapshot.turns.length} turns in "${snapshot.sourceTitle}".`,
        structuredContent: { action: "search", matches: [] },
      };
    }

    const lines = [
      `Found ${hits.length} match(es) for "${query}" in "${snapshot.sourceTitle}":`,
      "",
      ...hits.map((h) => `- **Turn #${h.turnIndex}** [${h.field}]: ${h.snippet}`),
    ];

    return {
      text: lines.join("\n"),
      structuredContent: { action: "search", matches: hits },
    };
  }

  // action === "read"
  if (args.turnStart === undefined) {
    return { isError: true, text: 'action="read" requires `turnStart` (1-based turn number).' };
  }

  const total = snapshot.turns.length;
  if (total === 0) {
    return { text: `Parent session "${snapshot.sourceTitle}" has no recorded turns.` };
  }

  const clampedStart = Math.max(1, Math.min(total, args.turnStart));
  const clampedEnd = Math.max(clampedStart, Math.min(total, args.turnEnd ?? clampedStart));
  const includeToolOutputs = args.includeToolOutputs ?? false;
  const includeReasoning = args.includeReasoning ?? false;
  const maxChars = Math.min(40000, Math.max(1000, args.maxChars ?? 12000));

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
      action: "read",
      sourceTitle: snapshot.sourceTitle,
      turnStart: clampedStart,
      turnEnd: clampedEnd,
      totalTurns: total,
      truncated: body.length > maxChars,
    },
  };
}

const baseInputFields = {
  action: z.enum(["list", "search", "read"]).describe("Operation."),
  query: z.string().min(1).optional().describe("search: text or regex."),
  regex: z.boolean().optional().describe("search: regex mode."),
  scope: z
    .enum(["all", "user", "assistant", "tool", "reasoning"])
    .optional()
    .describe("search: field filter."),
  turnStart: z.number().int().min(1).optional().describe("read: first 1-based turn."),
  turnEnd: z.number().int().min(1).optional().describe("read: last 1-based turn."),
  includeToolOutputs: z.boolean().optional().describe("read: include tool logs/diffs."),
  includeReasoning: z.boolean().optional().describe("read: include reasoning."),
  offset: z.number().int().min(0).optional().describe("list: 0-based offset."),
  limit: z.number().int().min(1).max(100).optional().describe("list/search: max items."),
  maxChars: z.number().int().min(1000).max(40000).optional().describe("read: max chars."),
};

const singleAncestorTool: AgentToolDefinition = defineAgentTool({
  name: "parent_memory",
  title: "Parent session memory",
  description:
    "Read-only parent session memory. Use action='list' for turn index, 'search' for text/regex lookup, or 'read' for verbatim turns (tool outputs off by default).",
  input: z.object(baseInputFields),
  execute: (args, context) => executeParentMemory(args, context),
});

const multiAncestorTool: AgentToolDefinition = defineAgentTool({
  name: "parent_memory",
  title: "Parent session memory",
  description:
    "Read-only parent session memory across ancestors. Use action='list', 'search', or 'read' (tool outputs off by default); ancestorIndex 0=parent, 1=grandparent.",
  input: z.object({
    ...baseInputFields,
    ancestorIndex: z.number().int().min(0).optional().describe("0=parent, 1=grandparent."),
  }),
  execute: (args, context) => executeParentMemory(args, context),
});

export function getParentMemoryTools(ancestorCount: number): readonly AgentToolDefinition[] {
  return [ancestorCount > 1 ? multiAncestorTool : singleAncestorTool];
}
