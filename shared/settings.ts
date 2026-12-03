import { defineSettings } from "@getpaseo/plugin";
import { z } from "zod";

export const refForkContextModeSchema = z.enum(["focused", "recent", "full"]);
export type RefForkContextMode = z.output<typeof refForkContextModeSchema>;

export const refForkLanguageSchema = z.enum(["auto", "en", "zh-CN"]);
export type RefForkLanguage = z.output<typeof refForkLanguageSchema>;

export const refForkCopyRefModeSchema = z.enum(["full-turn", "compact"]);
export type RefForkCopyRefMode = z.output<typeof refForkCopyRefModeSchema>;

export const refForkMemoryAccessSchema = z.enum(["tool", "file-only"]);
export type RefForkMemoryAccess = z.output<typeof refForkMemoryAccessSchema>;

export const refForkSettingsSchema = z.object({
  /** UI language: auto follows Paseo's app locale, or override to English / Simplified Chinese. */
  language: refForkLanguageSchema.catch("auto"),
  /** Append a lightweight per-turn action bar (Copy Ref + Ref Fork) at the end of each completed turn. */
  showPerTurnBar: z.boolean().catch(true),
  /** Content verbosity when clicking Copy Ref on a turn. */
  copyRefMode: refForkCopyRefModeSchema.catch("full-turn"),
  /** Default workspace isolation when opening the Reference Fork screen. */
  defaultWorkspaceMode: z.enum(["same", "worktree"]).catch("same"),
  /** Default behavior of the newly forked agent. */
  defaultIntent: z.enum(["continue", "standby"]).catch("continue"),
  /**
   * How the forked agent accesses parent history:
   * - file-only (default): injects zero tools; agent reads `index.md` (with line ranges) and `parent-transcript.md` via native file tools.
   * - tool: injects a single compact `parent_memory` tool via `agent.open.before` (useful for strict workspace sandboxes).
   */
  memoryAccessMode: refForkMemoryAccessSchema.catch("file-only"),
  /**
   * Context handoff mode:
   * - recent (default): inline the latest cutoff turn verbatim (bounded by tailCharBudget) alongside lazy external memory.
   * - focused: pure reference only (parent metadata + memory pointer + fork instruction, zero cutoff-turn excerpt).
   * - full: pure reference prompt instructing the agent to read the parent history before continuing.
   */
  defaultContextMode: refForkContextModeSchema.catch("recent"),
  /** Max characters when contextMode is "recent". */
  tailCharBudget: z.number().int().min(2000).max(36000).catch(8000),
  /** Also write cleaned Markdown transcript + index files alongside snapshot.json (always enabled in file-only mode). */
  exportTranscriptFile: z.boolean().catch(true),
});

export type RefForkSettings = z.output<typeof refForkSettingsSchema>;

export const DEFAULT_REF_FORK_SETTINGS: RefForkSettings = refForkSettingsSchema.parse({});

export const refForkSettings = defineSettings({
  id: "ref-fork",
  scope: "host",
  version: 1,
  schema: refForkSettingsSchema,
});
