import type { PluginHandlerContext } from "@getpaseo/plugin/server";

type PaseoApi = PluginHandlerContext["paseo"];
type TimelinePage = Awaited<
  ReturnType<ReturnType<PaseoApi["agents"]["ref"]>["timeline"]["refetch"]>
>;
type AgentTimelineItem = TimelinePage["entries"][number]["item"];
type ToolCallTimelineItem = Extract<AgentTimelineItem, { type: "tool_call" }>;
import {
  LINEAGE_CARD_KIND,
  TURN_BAR_KIND,
  type TurnSummary,
} from "../shared/contracts";

export interface StoredToolCall {
  callId: string;
  name: string;
  status: string;
  summary: string;
  filePath?: string;
  output?: string;
  error?: string;
}

export interface StoredTurn {
  turnIndex: number;
  turnId: string | null;
  turnIds: string[];
  seqStart: number;
  seqEnd: number;
  timestamp: string | null;
  userMessages: string[];
  assistantMessages: string[];
  reasoning: string[];
  toolCalls: StoredToolCall[];
  errors: string[];
  modifiedFiles: string[];
  readFiles: string[];
  charCount: number;
}

export interface StoredSnapshot {
  version: 1;
  forkId: string;
  sourceAgentId: string;
  sourceWorkspaceId: string | null;
  sourceTitle: string;
  sourceProvider: string;
  sourceCwd: string;
  cutoffSeq: number | null;
  cutoffTurnIndex: number;
  totalSourceTurns: number;
  forkedAt: string;
  turns: StoredTurn[];
}

interface RawTimelineEntry {
  seqStart: number;
  seqEnd: number;
  turnId?: string | null;
  timestamp?: string | null;
  item: AgentTimelineItem;
}

// Strip ANSI CSI/OSC escape sequences and normalize line endings.
// eslint-disable-next-line no-control-regex
const ANSI_OSC_RE = /\u001b\][^\u0007\u001b]*(?:\u0007|\u001b\\)/g;
// eslint-disable-next-line no-control-regex
const ANSI_CSI_RE = /\u001b\[[0-?]*[ -/]*[@-~]/g;
// eslint-disable-next-line no-control-regex
const ANSI_OTHER_RE = /\u001b[@-Z\\-_]/g;

const MAX_RAW_TOOL_OUTPUT_CHARS = 12_000;
const MAX_TIMELINE_PAGES = 50;
const PAGE_LIMIT = 200;

export function cleanText(raw: string): string {
  const cleaned = raw
    .replace(ANSI_OSC_RE, "")
    .replace(ANSI_CSI_RE, "")
    .replace(ANSI_OTHER_RE, "")
    .replace(/\r\n?/g, "\n")
    .replace(/\n{3,}/g, "\n\n");
  return cleaned.trim();
}

export function singleLinePreview(raw: string, maxChars: number): string {
  const oneLine = cleanText(raw).replace(/\s+/g, " ").trim();
  if (oneLine.length <= maxChars) return oneLine;
  return `${oneLine.slice(0, Math.max(0, maxChars - 1))}…`;
}

export function truncateTail(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text;
  const omitted = text.length - maxChars;
  const notice = `[... omitted ${omitted.toLocaleString()} earlier chars ...]\n\n`;
  const keep = Math.max(200, maxChars - notice.length);
  return `${notice}${text.slice(-keep)}`;
}

export function truncateHead(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text;
  const omitted = text.length - maxChars;
  const notice = `\n\n[... truncated ${omitted.toLocaleString()} trailing chars ...]`;
  const keep = Math.max(200, maxChars - notice.length);
  return `${text.slice(0, keep)}${notice}`;
}

function isOwnPluginItem(item: AgentTimelineItem): boolean {
  return (
    item.type === "plugin" &&
    (item.kind === TURN_BAR_KIND || item.kind === LINEAGE_CARD_KIND)
  );
}

function safeJsonStringify(value: unknown, maxChars: number): string {
  try {
    const raw = typeof value === "string" ? value : JSON.stringify(value, null, 2);
    if (!raw) return "";
    return truncateTail(cleanText(raw), maxChars);
  } catch {
    return "";
  }
}

function extractToolCall(item: ToolCallTimelineItem): {
  toolCall: StoredToolCall;
  modifiedFile?: string;
  readFile?: string;
} {
  const detail = item.detail;
  let summary = item.name;
  let filePath: string | undefined;
  let output: string | undefined;
  let modifiedFile: string | undefined;
  let readFile: string | undefined;

  switch (detail.type) {
    case "shell": {
      const cmd = singleLinePreview(detail.command, 140);
      const exitSuffix =
        detail.exitCode !== undefined && detail.exitCode !== null
          ? ` (exit ${detail.exitCode})`
          : "";
      summary = `$ ${cmd}${exitSuffix}`;
      if (detail.output) {
        output = truncateTail(cleanText(detail.output), MAX_RAW_TOOL_OUTPUT_CHARS);
      }
      break;
    }
    case "read": {
      filePath = detail.filePath;
      readFile = detail.filePath;
      summary = `read ${detail.filePath}`;
      if (detail.content) {
        output = truncateHead(cleanText(detail.content), 4_000);
      }
      break;
    }
    case "edit": {
      filePath = detail.filePath;
      modifiedFile = detail.filePath;
      summary = `edit ${detail.filePath}`;
      const diffText = detail.unifiedDiff ?? detail.newString;
      if (diffText) {
        output = truncateHead(cleanText(diffText), 6_000);
      }
      break;
    }
    case "write": {
      filePath = detail.filePath;
      modifiedFile = detail.filePath;
      summary = `write ${detail.filePath}`;
      if (detail.content) {
        output = truncateHead(cleanText(detail.content), 4_000);
      }
      break;
    }
    case "search": {
      const label = detail.toolName ?? "search";
      summary = `${label} ${singleLinePreview(detail.query, 100)}`;
      if (detail.content) {
        output = truncateHead(cleanText(detail.content), 4_000);
      } else if (detail.filePaths && detail.filePaths.length > 0) {
        output = detail.filePaths.slice(0, 50).join("\n");
      }
      break;
    }
    case "fetch": {
      summary = `fetch ${detail.url}`;
      if (detail.result) {
        output = truncateHead(cleanText(detail.result), 4_000);
      }
      break;
    }
    case "plan": {
      summary = "plan";
      if (detail.text) {
        output = truncateHead(cleanText(detail.text), 8_000);
      }
      break;
    }
    case "sub_agent": {
      summary = detail.description
        ? `sub_agent: ${singleLinePreview(detail.description, 120)}`
        : `sub_agent (${detail.subAgentType ?? item.name})`;
      if (detail.log) {
        output = truncateTail(cleanText(detail.log), 6_000);
      }
      break;
    }
    case "worktree_setup": {
      summary = `worktree_setup ${detail.branchName}`;
      if (detail.log) {
        output = truncateTail(cleanText(detail.log), 4_000);
      }
      break;
    }
    case "plain_text": {
      summary = detail.label ? `${item.name}: ${singleLinePreview(detail.label, 100)}` : item.name;
      if (detail.text) {
        output = truncateTail(cleanText(detail.text), 6_000);
      }
      break;
    }
    case "unknown": {
      summary = item.name;
      if (detail.output !== undefined && detail.output !== null) {
        output = safeJsonStringify(detail.output, 4_000);
      }
      break;
    }
  }

  const errorText =
    item.status === "failed" && item.error !== null && item.error !== undefined
      ? safeJsonStringify(item.error, 2_000)
      : undefined;

  return {
    toolCall: {
      callId: item.callId,
      name: item.name,
      status: item.status,
      summary,
      ...(filePath ? { filePath } : {}),
      ...(output ? { output } : {}),
      ...(errorText ? { error: errorText } : {}),
    },
    modifiedFile,
    readFile,
  };
}

export async function fetchAllTimelineEntries(
  paseo: PaseoApi,
  agentId: string,
): Promise<RawTimelineEntry[]> {
  const handle = paseo.agents.ref(agentId);
  const bySeq = new Map<number, RawTimelineEntry>();
  const retirements: Array<{ seq: number; retireFromSeq: number }> = [];

  let cursor: { epoch: string; seq: number } | undefined;

  for (let pageIndex = 0; pageIndex < MAX_TIMELINE_PAGES; pageIndex += 1) {
    const page = await handle.timeline.refetch({
      direction: "before",
      ...(cursor ? { cursor } : {}),
      limit: PAGE_LIMIT,
      projection: "projected",
    });

    const pageRetirements = (
      page as { retirements?: Array<{ seq: number; retireFromSeq: number }> }
    ).retirements;
    if (Array.isArray(pageRetirements)) {
      for (const r of pageRetirements) {
        retirements.push(r);
      }
    }

    for (const rawEntry of page.entries) {
      const entry = rawEntry as unknown as RawTimelineEntry;
      if (isOwnPluginItem(entry.item)) continue;
      bySeq.set(entry.seqStart, entry);
    }

    if (!page.hasOlder || !page.startCursor) {
      break;
    }
    if (cursor && cursor.seq === page.startCursor.seq && cursor.epoch === page.startCursor.epoch) {
      break;
    }
    cursor = page.startCursor;
  }

  // Apply rewind retirements if any.
  if (retirements.length > 0) {
    for (const [seqStart] of bySeq) {
      for (const r of retirements) {
        if (seqStart >= r.retireFromSeq && seqStart < r.seq) {
          bySeq.delete(seqStart);
          break;
        }
      }
    }
  }

  return [...bySeq.values()].sort((a, b) => a.seqStart - b.seqStart);
}

export function groupEntriesIntoTurns(entries: readonly RawTimelineEntry[]): StoredTurn[] {
  const turns: StoredTurn[] = [];
  let current: StoredTurn | null = null;
  let modifiedSet = new Set<string>();
  let readSet = new Set<string>();
  let turnIdSet = new Set<string>();

  const flush = () => {
    if (!current) return;
    current.modifiedFiles = [...modifiedSet];
    current.readFiles = [...readSet];
    current.turnIds = [...turnIdSet];
    current.charCount =
      current.userMessages.reduce((sum, s) => sum + s.length, 0) +
      current.assistantMessages.reduce((sum, s) => sum + s.length, 0) +
      current.toolCalls.reduce(
        (sum, t) => sum + t.summary.length + (t.output?.length ?? 0) + (t.error?.length ?? 0),
        0,
      ) +
      current.errors.reduce((sum, s) => sum + s.length, 0);
    turns.push(current);
  };

  const startTurn = (entry: RawTimelineEntry) => {
    flush();
    modifiedSet = new Set<string>();
    readSet = new Set<string>();
    turnIdSet = new Set<string>();
    if (entry.turnId) turnIdSet.add(entry.turnId);
    current = {
      turnIndex: turns.length + 1,
      turnId: entry.turnId ?? null,
      turnIds: [],
      seqStart: entry.seqStart,
      seqEnd: entry.seqEnd,
      timestamp: entry.timestamp ?? null,
      userMessages: [],
      assistantMessages: [],
      reasoning: [],
      toolCalls: [],
      errors: [],
      modifiedFiles: [],
      readFiles: [],
      charCount: 0,
    };
  };

  for (const entry of entries) {
    const item = entry.item;

    if (item.type === "user_message") {
      startTurn(entry);
      const cleaned = cleanText(item.text);
      if (cleaned) current!.userMessages.push(cleaned);
      continue;
    }

    if (!current) {
      startTurn(entry);
    }

    current!.seqEnd = Math.max(current!.seqEnd, entry.seqEnd);
    if (entry.turnId) {
      if (!current!.turnId) current!.turnId = entry.turnId;
      turnIdSet.add(entry.turnId);
    }
    if (!current!.timestamp && entry.timestamp) {
      current!.timestamp = entry.timestamp;
    }

    switch (item.type) {
      case "assistant_message": {
        const cleaned = cleanText(item.text);
        if (cleaned) current!.assistantMessages.push(cleaned);
        break;
      }
      case "reasoning": {
        const cleaned = cleanText(item.text);
        if (cleaned) current!.reasoning.push(truncateHead(cleaned, 4_000));
        break;
      }
      case "tool_call": {
        const { toolCall, modifiedFile, readFile } = extractToolCall(item);
        current!.toolCalls.push(toolCall);
        if (modifiedFile) modifiedSet.add(modifiedFile);
        if (readFile) readSet.add(readFile);
        break;
      }
      case "error": {
        const cleaned = cleanText(item.message);
        if (cleaned) current!.errors.push(cleaned);
        break;
      }
      case "notification": {
        if (item.level === "error" || item.level === "warning") {
          const cleaned = cleanText(item.message);
          if (cleaned) current!.errors.push(`[${item.level}] ${cleaned}`);
        }
        break;
      }
      default:
        break;
    }
  }

  flush();
  return turns;
}

export function sliceTurnsByCutoff(
  allTurns: readonly StoredTurn[],
  options: { cutoffTurnIndex?: number; cutoffSeq?: number },
): { selectedTurns: StoredTurn[]; cutoffTurnIndex: number; cutoffSeq: number | null } {
  if (allTurns.length === 0) {
    return { selectedTurns: [], cutoffTurnIndex: 0, cutoffSeq: null };
  }

  if (options.cutoffTurnIndex !== undefined) {
    const clamped = Math.max(1, Math.min(allTurns.length, options.cutoffTurnIndex));
    const selected = allTurns.slice(0, clamped);
    const last = selected[selected.length - 1]!;
    return { selectedTurns: selected, cutoffTurnIndex: clamped, cutoffSeq: last.seqEnd };
  }

  if (options.cutoffSeq !== undefined) {
    // Include all turns that started at or before cutoffSeq.
    const selected = allTurns.filter((turn) => turn.seqStart <= options.cutoffSeq!);
    if (selected.length > 0) {
      const last = selected[selected.length - 1]!;
      return {
        selectedTurns: selected,
        cutoffTurnIndex: last.turnIndex,
        cutoffSeq: options.cutoffSeq,
      };
    }
  }

  const last = allTurns[allTurns.length - 1]!;
  return {
    selectedTurns: [...allTurns],
    cutoffTurnIndex: last.turnIndex,
    cutoffSeq: last.seqEnd,
  };
}

/**
 * Detect a prior Reference Fork handoff prompt and extract only the user's real Task / Fork Instruction
 * so multi-generation previews, index.md entries, and `recent` turns never nest boilerplate.
 */
export function extractRefForkUserTask(raw: string): {
  isRefForkPrompt: boolean;
  task: string | null;
} {
  const cleaned = cleanText(raw);
  const isRefForkPrompt =
    cleaned.startsWith("Reference Fork from read-only parent session") ||
    cleaned.startsWith("Continue from a Reference Fork") ||
    cleaned.startsWith("Continue work from a Reference Fork");
  if (!isRefForkPrompt) {
    return { isRefForkPrompt: false, task: null };
  }

  const instrMatch = cleaned.match(
    /## (?:Fork Instruction|Task)\s*\n+([\s\S]+?)(?:\n\n(?:Start from |Use the fork instruction |Briefly confirm )|$)/,
  );
  const extracted = instrMatch?.[1]?.trim() ?? "";
  return {
    isRefForkPrompt: true,
    task: extracted.length > 0 ? extracted : null,
  };
}

export function extractConciseUserHint(userText: string, maxChars: number): string {
  const { isRefForkPrompt, task } = extractRefForkUserTask(userText);
  if (isRefForkPrompt) {
    if (task) {
      return `[RefFork] ${singleLinePreview(task, Math.max(20, maxChars - 10))}`;
    }
    return "[RefFork] (continue from parent)";
  }
  return singleLinePreview(cleanText(userText), maxChars);
}

export function toTurnSummary(turn: StoredTurn): TurnSummary {
  const userRaw = turn.userMessages.join("\n").trim();
  const assistantRaw = turn.assistantMessages[turn.assistantMessages.length - 1] ?? "";
  return {
    turnIndex: turn.turnIndex,
    turnId: turn.turnId,
    seqStart: turn.seqStart,
    seqEnd: turn.seqEnd,
    timestamp: turn.timestamp,
    userPreview: userRaw ? extractConciseUserHint(userRaw, 140) : "(No user prompt)",
    assistantPreview: assistantRaw
      ? singleLinePreview(assistantRaw, 160)
      : turn.toolCalls.length > 0
        ? `[${turn.toolCalls.length} tool call(s)]`
        : "(No assistant reply)",
    modifiedFiles: turn.modifiedFiles,
    toolCount: turn.toolCalls.length,
    charCount: turn.charCount,
  };
}

export interface TranscriptTurnRange {
  turnIndex: number;
  startLine: number;
  endLine: number;
}

export interface RenderedTranscriptBundle {
  transcriptMarkdown: string;
  indexMarkdown: string;
  ranges: TranscriptTurnRange[];
}

export interface IndexAncestorLink {
  sourceTitle: string;
  cutoffTurnIndex: number;
  indexPath: string | null;
  transcriptPath: string | null;
}

export function renderTranscriptWithIndex(
  snapshot: StoredSnapshot,
  options?: {
    transcriptPath?: string | null;
    priorAncestors?: readonly IndexAncestorLink[];
  },
): RenderedTranscriptBundle {
  const out: string[] = [];
  const pushLines = (text: string) => {
    for (const line of text.split("\n")) {
      out.push(line);
    }
  };

  pushLines(`# Parent Session Transcript (Read-Only Reference)`);
  pushLines("");
  pushLines(`- **Fork ID**: \`${snapshot.forkId}\``);
  pushLines(`- **Source Agent**: ${snapshot.sourceTitle} (\`${snapshot.sourceAgentId}\`)`);
  pushLines(`- **Source Provider**: ${snapshot.sourceProvider}`);
  pushLines(`- **Working Directory**: \`${snapshot.sourceCwd}\``);
  pushLines(`- **Turns Included**: ${snapshot.cutoffTurnIndex} / ${snapshot.totalSourceTurns}`);
  pushLines(`- **Snapshot Time**: ${snapshot.forkedAt}`);
  pushLines("");
  pushLines("---");
  pushLines("");

  const ranges: TranscriptTurnRange[] = [];

  for (const turn of snapshot.turns) {
    const startLine = out.length + 1;
    pushLines(`## Turn #${turn.turnIndex}${turn.timestamp ? ` (${turn.timestamp})` : ""}`);
    pushLines("");

    if (turn.userMessages.length > 0) {
      pushLines("### User");
      pushLines(turn.userMessages.join("\n\n"));
      pushLines("");
    }

    if (turn.toolCalls.length > 0) {
      pushLines(`### Tool Calls (${turn.toolCalls.length})`);
      for (const tc of turn.toolCalls) {
        pushLines(`- \`${tc.summary}\` [${tc.status}]`);
        if (tc.error) {
          pushLines(`  - Error: ${singleLinePreview(tc.error, 300)}`);
        }
      }
      pushLines("");
    }

    if (turn.assistantMessages.length > 0) {
      pushLines("### Assistant");
      pushLines(turn.assistantMessages.join("\n\n"));
      pushLines("");
    }

    if (turn.errors.length > 0) {
      pushLines("### Errors");
      for (const err of turn.errors) {
        pushLines(`- ${err}`);
      }
      pushLines("");
    }

    const endLine = out.length;
    ranges.push({ turnIndex: turn.turnIndex, startLine, endLine });

    pushLines("---");
    pushLines("");
  }

  const rangeByTurn = new Map(ranges.map((r) => [r.turnIndex, r]));
  const indexLines: string[] = [
    `# Parent Session Index: ${snapshot.sourceTitle}`,
    `- Source: ${snapshot.sourceProvider} (\`${snapshot.sourceAgentId}\`) · Turns: 1–${snapshot.cutoffTurnIndex}/${snapshot.totalSourceTurns}`,
  ];
  if (options?.transcriptPath) {
    indexLines.push(`- Transcript: \`${options.transcriptPath}\``);
  }
  indexLines.push(
    `- Usage: read specific turns by line range (\`Lstart-Lend\`) from the transcript, or grep/rg it.`,
    "",
  );

  for (const turn of snapshot.turns) {
    const range = rangeByTurn.get(turn.turnIndex);
    const loc = range ? ` [L${range.startLine}-L${range.endLine}]` : "";
    const chars =
      turn.charCount >= 1000 ? `${(turn.charCount / 1000).toFixed(1)}k` : String(turn.charCount);
    const user =
      turn.userMessages.length > 0
        ? extractConciseUserHint(turn.userMessages.join("\n"), 110)
        : "(no prompt)";
    const assistant =
      turn.assistantMessages.length > 0
        ? singleLinePreview(turn.assistantMessages[turn.assistantMessages.length - 1]!, 110)
        : "(no reply)";
    indexLines.push(`- **#${turn.turnIndex}**${loc} (${turn.toolCalls.length} tools, ~${chars} chars)`);
    indexLines.push(`  - user: ${user}`);
    indexLines.push(`  - assistant: ${assistant}`);
    if (turn.modifiedFiles.length > 0) {
      indexLines.push(`  - edited: ${turn.modifiedFiles.slice(0, 6).join(", ")}${turn.modifiedFiles.length > 6 ? ` (+${turn.modifiedFiles.length - 6})` : ""}`);
    }
  }

  const ancestors = options?.priorAncestors ?? [];
  if (ancestors.length > 0) {
    indexLines.push("", "## Earlier Ancestors");
    for (let i = 0; i < ancestors.length; i += 1) {
      const a = ancestors[i]!;
      const ref = a.indexPath ?? a.transcriptPath ?? "(snapshot only)";
      indexLines.push(`- [${i + 1}] ${a.sourceTitle} (${a.cutoffTurnIndex}t): \`${ref}\``);
    }
  }

  return {
    transcriptMarkdown: out.join("\n"),
    indexMarkdown: `${indexLines.join("\n")}\n`,
    ranges,
  };
}

export function renderMarkdownTranscript(snapshot: StoredSnapshot): string {
  return renderTranscriptWithIndex(snapshot).transcriptMarkdown;
}
