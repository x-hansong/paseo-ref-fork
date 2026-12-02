import { defineSettings } from "@getpaseo/plugin";
import { z } from "zod";

export const refForkContextModeSchema = z.enum(["focused", "recent", "full"]);
export type RefForkContextMode = z.output<typeof refForkContextModeSchema>;

export const refForkLanguageSchema = z.enum(["auto", "en", "zh-CN"]);
export type RefForkLanguage = z.output<typeof refForkLanguageSchema>;

export const refForkCopyRefModeSchema = z.enum(["full-turn", "compact"]);
export type RefForkCopyRefMode = z.output<typeof refForkCopyRefModeSchema>;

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
   * Context handoff mode:
   * - focused (default): metadata + short status hints only; agent pulls history via external-memory tools.
   * - recent: also inline the latest cutoff turn verbatim (bounded by tailCharBudget).
   * - full: reference-only prompt instructing the agent to read the parent history before continuing.
   */
  defaultContextMode: refForkContextModeSchema.catch("focused"),
  /** Max characters when contextMode is "recent". */
  tailCharBudget: z.number().int().min(2000).max(36000).catch(8000),
  /** Also write a cleaned parent-transcript.md fallback file alongside snapshot.json. */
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
