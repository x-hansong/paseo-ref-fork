import { defineRpc } from "@getpaseo/plugin";
import { z } from "zod";

export const REF_FORK_LABEL_KEY = "ref_fork/enabled";
export const REF_FORK_METADATA_KEY = "ref_fork.lineage";

export const TURN_BAR_KIND = "ref-fork-turn-bar";
export const TURN_BAR_VERSION = 1;

export const LINEAGE_CARD_KIND = "ref-fork-lineage";
export const LINEAGE_CARD_VERSION = 1;

export const turnBarDataSchema = z.object({
  turnId: z.string().nullable(),
  cutoffSeq: z.number().int().nonnegative(),
  turnIndex: z.number().int().positive().optional(),
  createdAt: z.string(),
});

export type TurnBarData = z.output<typeof turnBarDataSchema>;

export const lineageCardDataSchema = z.object({
  forkId: z.string(),
  sourceAgentId: z.string(),
  sourceWorkspaceId: z.string().nullable(),
  sourceTitle: z.string(),
  sourceProvider: z.string(),
  cutoffTurnIndex: z.number().int().nonnegative(),
  totalSourceTurns: z.number().int().nonnegative(),
  transcriptPath: z.string().nullable(),
  indexPath: z.string().nullable().optional(),
  memoryAccessMode: z.enum(["tool", "file-only"]).optional(),
  forkedAt: z.string(),
  ancestorCount: z.number().int().positive(),
  standby: z.boolean().optional(),
});

export type LineageCardData = z.output<typeof lineageCardDataSchema>;

export const refForkAncestorSchema = z.object({
  forkId: z.string(),
  sourceAgentId: z.string(),
  sourceWorkspaceId: z.string().nullable(),
  sourceTitle: z.string(),
  sourceProvider: z.string(),
  cutoffTurnIndex: z.number().int().nonnegative(),
  totalSourceTurns: z.number().int().nonnegative(),
  snapshotPath: z.string(),
  transcriptPath: z.string().nullable(),
  indexPath: z.string().nullable().optional(),
  forkedAt: z.string(),
});

export type RefForkAncestor = z.output<typeof refForkAncestorSchema>;

export const refForkLineageSchema = z.object({
  version: z.literal(1),
  ancestors: z.array(refForkAncestorSchema).min(1),
  standbyContextPath: z.string().nullable().optional(),
  memoryAccessMode: z.enum(["tool", "file-only"]).optional(),
});

export type RefForkLineage = z.output<typeof refForkLineageSchema>;

export const turnSummarySchema = z.object({
  turnIndex: z.number().int().positive(),
  turnId: z.string().nullable(),
  seqStart: z.number().int().nonnegative(),
  seqEnd: z.number().int().nonnegative(),
  timestamp: z.string().nullable(),
  userPreview: z.string(),
  assistantPreview: z.string(),
  modifiedFiles: z.array(z.string()),
  toolCount: z.number().int().nonnegative(),
  charCount: z.number().int().nonnegative(),
});

export type TurnSummary = z.output<typeof turnSummarySchema>;

export const profileOptionSchema = z.object({
  id: z.string(),
  name: z.string(),
  provider: z.string(),
  model: z.string().nullable(),
  modeId: z.string().nullable(),
  thinkingOptionId: z.string().nullable(),
  notes: z.string().nullable(),
});

export type ProfileOption = z.output<typeof profileOptionSchema>;

export const providerThinkingOptionSchema = z.object({
  id: z.string(),
  label: z.string(),
  isDefault: z.boolean().optional(),
});

export type ProviderThinkingOption = z.output<typeof providerThinkingOptionSchema>;

export const providerModelOptionSchema = z.object({
  id: z.string(),
  label: z.string(),
  isDefault: z.boolean(),
  thinkingOptions: z.array(providerThinkingOptionSchema).optional(),
  defaultThinkingOptionId: z.string().nullable().optional(),
});

export type ProviderModelOption = z.output<typeof providerModelOptionSchema>;

export const providerModeOptionSchema = z.object({
  id: z.string(),
  label: z.string(),
});

export const providerOptionSchema = z.object({
  provider: z.string(),
  label: z.string(),
  status: z.string(),
  defaultModeId: z.string().nullable(),
  models: z.array(providerModelOptionSchema),
  modes: z.array(providerModeOptionSchema),
});

export type ProviderOption = z.output<typeof providerOptionSchema>;

export const workspaceOptionSchema = z.object({
  id: z.string(),
  name: z.string(),
  projectDisplayName: z.string(),
  directory: z.string(),
  workspaceKind: z.enum(["directory", "local_checkout", "checkout", "worktree"]),
  isCurrent: z.boolean(),
});

export type WorkspaceOption = z.output<typeof workspaceOptionSchema>;

export const lastForkSelectionSchema = z.object({
  version: z.literal(1),
  targetKind: z.enum(["same", "profile", "provider"]),
  profileId: z.string().nullable().optional(),
  provider: z.string().nullable().optional(),
  model: z.string().nullable().optional(),
  modeId: z.string().nullable().optional(),
  thinkingOptionId: z.string().nullable().optional(),
  workspaceMode: z.enum(["same", "worktree"]),
  contextMode: z.enum(["focused", "recent", "full"]),
  memoryAccessMode: z.enum(["tool", "file-only"]),
  intent: z.enum(["continue", "standby"]),
  updatedAt: z.string(),
});

export type LastForkSelection = z.output<typeof lastForkSelectionSchema>;

export const inspectTurnsRpc = defineRpc({
  name: "ref-fork.inspect-turns",
  input: z.object({
    agentId: z.string().min(1),
  }),
  output: z.object({
    agentId: z.string(),
    workspaceId: z.string().nullable(),
    title: z.string(),
    cwd: z.string(),
    isGitRepo: z.boolean(),
    gitRepoRoot: z.string().nullable(),
    candidateGitRepos: z.array(z.string()),
    candidateLocalDirs: z.array(z.string()),
    workspaces: z.array(workspaceOptionSchema),
    provider: z.string(),
    model: z.string().nullable(),
    thinkingOptionId: z.string().nullable().optional(),
    turns: z.array(turnSummarySchema),
    profiles: z.array(profileOptionSchema),
    providers: z.array(providerOptionSchema),
    lastSelection: lastForkSelectionSchema.nullable().optional(),
  }),
});

export const createRefForkRpc = defineRpc({
  name: "ref-fork.create",
  input: z.object({
    sourceAgentId: z.string().min(1),
    cutoffSeq: z.number().int().nonnegative().optional(),
    cutoffTurnIndex: z.number().int().positive().optional(),
    profileId: z.string().optional(),
    profileHint: z.string().optional(),
    provider: z.string().optional(),
    modeId: z.string().optional(),
    thinkingOptionId: z.string().optional(),
    workspaceMode: z.enum(["same", "existing", "local", "worktree"]).optional(),
    targetWorkspaceId: z.string().optional(),
    localWorkspaceCwd: z.string().optional(),
    localWorkspaceTitle: z.string().optional(),
    worktreeSourceCwd: z.string().optional(),
    worktreeBranchName: z.string().optional(),
    worktreeBaseBranch: z.string().optional(),
    contextMode: z.enum(["focused", "recent", "full"]).optional(),
    memoryAccessMode: z.enum(["tool", "file-only"]).optional(),
    intent: z.enum(["continue", "standby"]).optional(),
    instruction: z.string().optional(),
    title: z.string().optional(),
    rememberSelection: z.boolean().optional(),
  }),
  output: z.object({
    forkId: z.string(),
    agentId: z.string(),
    workspaceId: z.string().nullable(),
    title: z.string(),
    cutoffTurnIndex: z.number().int().nonnegative(),
    totalSourceTurns: z.number().int().nonnegative(),
    transcriptPath: z.string().nullable(),
    indexPath: z.string().nullable().optional(),
    memoryAccessMode: z.enum(["tool", "file-only"]).optional(),
    standby: z.boolean(),
  }),
});

export const readSnapshotPreviewRpc = defineRpc({
  name: "ref-fork.read-snapshot-preview",
  input: z.object({
    forkId: z.string().min(1),
  }),
  output: z.object({
    forkId: z.string(),
    sourceAgentId: z.string(),
    sourceTitle: z.string(),
    sourceProvider: z.string(),
    cutoffTurnIndex: z.number().int().nonnegative(),
    totalSourceTurns: z.number().int().nonnegative(),
    forkedAt: z.string(),
    transcriptPath: z.string().nullable(),
    indexPath: z.string().nullable().optional(),
    turns: z.array(turnSummarySchema),
  }),
});

export const copyTurnRefRpc = defineRpc({
  name: "ref-fork.copy-turn-ref",
  input: z.object({
    agentId: z.string().min(1),
    cutoffSeq: z.number().int().nonnegative().optional(),
    cutoffTurnIndex: z.number().int().positive().optional(),
    locale: z.enum(["en", "zh-CN"]).optional(),
  }),
  output: z.object({
    refId: z.string(),
    agentId: z.string(),
    turnIndex: z.number().int().nonnegative(),
    totalTurns: z.number().int().nonnegative(),
    snapshotPath: z.string(),
    transcriptPath: z.string().nullable(),
    text: z.string(),
  }),
});

export const clearLastSelectionRpc = defineRpc({
  name: "ref-fork.clear-last-selection",
  input: z.object({}),
  output: z.object({
    cleared: z.boolean(),
  }),
});
