import crypto from "node:crypto";
import type { RpcInput, RpcOutput } from "@getpaseo/plugin";
import type {
  PluginHandlerContext,
  PluginSettings,
} from "@getpaseo/plugin/server";
type JsonValue =
  | string
  | number
  | boolean
  | null
  | JsonValue[]
  | { [key: string]: JsonValue };
import {
  LINEAGE_CARD_KIND,
  LINEAGE_CARD_VERSION,
  REF_FORK_LABEL_KEY,
  REF_FORK_METADATA_KEY,
  lineageCardDataSchema,
  type copyTurnRefRpc,
  type createRefForkRpc,
  type inspectTurnsRpc,
  type readSnapshotPreviewRpc,
  type RefForkAncestor,
  type RefForkLineage,
} from "../shared/contracts";
import {
  DEFAULT_REF_FORK_SETTINGS,
  type RefForkSettings,
  type refForkSettingsSchema,
} from "../shared/settings";
import {
  buildCopyTurnRefText,
  buildHandoffPrompt,
  buildStandbySystemContext,
} from "./prompt";
import {
  loadSnapshotById,
  resolveTranscriptPathIfExists,
  saveSnapshot,
  saveStandbyContext,
} from "./storage";
import {
  fetchAllTimelineEntries,
  groupEntriesIntoTurns,
  sliceTurnsByCutoff,
  toTurnSummary,
  type StoredSnapshot,
} from "./timeline";
import { parseLineage } from "./tools";

type SettingsHandle = PluginSettings<typeof refForkSettingsSchema>;

const MAX_ANCESTORS = 5;

async function readSettings(settings: SettingsHandle): Promise<RefForkSettings> {
  try {
    const state = await settings.read();
    if (state.status === "ready") return state.values;
  } catch {
    // Fallback to defaults.
  }
  return DEFAULT_REF_FORK_SETTINGS;
}

function makeForkId(): string {
  return `rf_${Date.now().toString(36)}_${crypto.randomBytes(4).toString("hex")}`;
}

function makeCopyRefId(
  agentId: string,
  cutoffTurnIndex: number,
  cutoffSeq: number | null,
): string {
  const safeAgent = agentId.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 12) || "agent";
  return `ref_${safeAgent}_t${cutoffTurnIndex}_s${cutoffSeq ?? 0}`;
}

function stripRefForkPrefix(title: string): string {
  return title.replace(/^(?:\[RefFork(?:\s+#\d+)?\]\s*)+/i, "").trim();
}

function slugifyBranch(title: string): string {
  const clean = stripRefForkPrefix(title)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 28);
  const suffix = crypto.randomBytes(2).toString("hex");
  return `rfork/${clean || "session"}-${suffix}`;
}

export async function handleInspectTurns(
  input: RpcInput<typeof inspectTurnsRpc>,
  context: PluginHandlerContext,
): Promise<RpcOutput<typeof inspectTurnsRpc>> {
  const { paseo } = context;
  const agentHandle = paseo.agents.ref(input.agentId);
  const refreshed = await agentHandle.refresh();
  if (!refreshed) {
    throw new Error(`Agent not found: ${input.agentId}`);
  }

  const agent = refreshed.agent;
  const [entries, configResult, providerSnap] = await Promise.all([
    fetchAllTimelineEntries(paseo, input.agentId),
    paseo.config.get().catch(() => null),
    paseo.providers.snapshot({ cwd: agent.cwd }).catch(() => null),
  ]);

  const turns = groupEntriesIntoTurns(entries).map(toTurnSummary);

  const profiles = (configResult?.config.agentProfiles ?? []).map((p) => ({
    id: p.id,
    name: p.name,
    provider: p.provider,
    model: p.model ?? null,
    modeId: p.modeId ?? null,
    thinkingOptionId: p.thinkingOptionId ?? null,
    notes: p.notes ?? null,
  }));

  const providers = (providerSnap?.entries ?? [])
    .filter((entry) => entry.enabled && entry.status === "ready")
    .map((entry) => ({
      provider: entry.provider,
      label: entry.label ?? entry.provider,
      status: entry.status,
      defaultModeId: entry.defaultModeId ?? null,
      models: (entry.models ?? [])
        .filter((m) => m.isSelectable !== false)
        .map((m) => ({
          id: m.id,
          label: m.label,
          isDefault: Boolean(m.isDefault),
        })),
      modes: (entry.modes ?? []).map((m) => ({
        id: m.id,
        label: m.label,
      })),
    }));

  return {
    agentId: agent.id,
    workspaceId: agent.workspaceId ?? null,
    title: agent.title?.trim() || `${agent.provider} session`,
    cwd: agent.cwd,
    provider: agent.provider,
    model: agent.model ?? null,
    turns,
    profiles,
    providers,
  };
}

export async function handleCreateRefFork(
  input: RpcInput<typeof createRefForkRpc>,
  context: PluginHandlerContext,
  settingsHandle: SettingsHandle,
): Promise<RpcOutput<typeof createRefForkRpc>> {
  const { paseo } = context;
  const settings = await readSettings(settingsHandle);

  const sourceHandle = paseo.agents.ref(input.sourceAgentId);
  const refreshed = await sourceHandle.refresh();
  if (!refreshed) {
    throw new Error(`Source agent not found: ${input.sourceAgentId}`);
  }
  const sourceAgent = refreshed.agent;
  const sourceTitle = sourceAgent.title?.trim() || `${sourceAgent.provider} session`;
  const sourceProviderLabel = sourceAgent.model
    ? `${sourceAgent.provider}/${sourceAgent.model}`
    : sourceAgent.provider;

  // 1. Fetch & snapshot parent turns up to the requested cutoff.
  const entries = await fetchAllTimelineEntries(paseo, input.sourceAgentId);
  const allTurns = groupEntriesIntoTurns(entries);
  const { selectedTurns, cutoffTurnIndex, cutoffSeq } = sliceTurnsByCutoff(allTurns, {
    cutoffTurnIndex: input.cutoffTurnIndex,
    cutoffSeq: input.cutoffSeq,
  });

  const forkId = makeForkId();
  const forkedAt = new Date().toISOString();

  const snapshot: StoredSnapshot = {
    version: 1,
    forkId,
    sourceAgentId: sourceAgent.id,
    sourceWorkspaceId: sourceAgent.workspaceId ?? null,
    sourceTitle,
    sourceProvider: sourceProviderLabel,
    sourceCwd: sourceAgent.cwd,
    cutoffSeq,
    cutoffTurnIndex,
    totalSourceTurns: allTurns.length,
    forkedAt,
    turns: selectedTurns,
  };

  const { snapshotPath, transcriptPath } = await saveSnapshot(
    snapshot,
    settings.exportTranscriptFile,
  );

  // 2. Build multi-generation ancestor chain (if parent itself was a Reference Fork).
  const parentMetadata = (sourceAgent as { metadata?: Record<string, unknown> }).metadata;
  const parentLineage = parseLineage(parentMetadata);
  const newAncestor: RefForkAncestor = {
    forkId,
    sourceAgentId: sourceAgent.id,
    sourceWorkspaceId: sourceAgent.workspaceId ?? null,
    sourceTitle,
    sourceProvider: sourceProviderLabel,
    cutoffTurnIndex,
    totalSourceTurns: allTurns.length,
    snapshotPath,
    transcriptPath,
    forkedAt,
  };
  const lineage: RefForkLineage = {
    version: 1,
    ancestors: [newAncestor, ...(parentLineage?.ancestors ?? [])].slice(0, MAX_ANCESTORS),
  };

  // 3. Resolve target agent configuration (Profile > Explicit provider > Source agent default).
  const workspaceMode = input.workspaceMode ?? settings.defaultWorkspaceMode;
  const intent = input.intent ?? settings.defaultIntent;
  const contextMode = input.contextMode ?? settings.defaultContextMode;

  const sourceExtra = sourceAgent as {
    currentModeId?: string | null;
    thinkingOptionId?: string | null;
    options?: Record<string, unknown> | null;
  };

  let targetProvider = input.provider?.trim() || sourceProviderLabel;
  let targetModeId = input.modeId?.trim() || undefined;
  let targetThinkingOptionId = input.thinkingOptionId?.trim() || undefined;
  let targetOptions: Record<string, unknown> | undefined;
  let targetSystemPrompt: string | undefined;

  const requestedProfileId = input.profileId?.trim() || undefined;
  const requestedProfileHint = input.profileHint?.trim() || undefined;

  if (requestedProfileId || requestedProfileHint) {
    const configRes = await paseo.config.get();
    const profiles = configRes.config.agentProfiles ?? [];
    const profile = requestedProfileId
      ? profiles.find((p) => p.id === requestedProfileId)
      : profiles.find(
          (p) =>
            p.id.toLowerCase() === requestedProfileHint!.toLowerCase() ||
            p.name.toLowerCase() === requestedProfileHint!.toLowerCase(),
        );
    if (!profile) {
      throw new Error(`Agent profile not found: ${requestedProfileId ?? requestedProfileHint}`);
    }
    targetProvider = profile.model ? `${profile.provider}/${profile.model}` : profile.provider;
    targetModeId = input.modeId?.trim() || profile.modeId || undefined;
    targetThinkingOptionId =
      input.thinkingOptionId?.trim() || profile.thinkingOptionId || undefined;
    const mergedOpts = {
      ...(profile.featureValues ?? {}),
      ...(profile.options ?? {}),
    };
    if (Object.keys(mergedOpts).length > 0) {
      targetOptions = mergedOpts;
    }
    if (profile.systemPrompt) {
      targetSystemPrompt = profile.systemPrompt;
    }
  } else if (!input.provider?.trim()) {
    // Same model/provider as source: preserve mode, thinking option, and provider options.
    if (!targetModeId && sourceExtra.currentModeId) {
      targetModeId = sourceExtra.currentModeId;
    }
    if (!targetThinkingOptionId && sourceExtra.thinkingOptionId) {
      targetThinkingOptionId = sourceExtra.thinkingOptionId;
    }
    if (sourceExtra.options && Object.keys(sourceExtra.options).length > 0) {
      targetOptions = { ...sourceExtra.options };
    }
  }

  // 4. Resolve or create target workspace.
  const baseTitle = stripRefForkPrefix(sourceTitle) || sourceTitle;
  const forkTitle =
    input.title?.trim() ||
    (cutoffTurnIndex > 0 && cutoffTurnIndex < allTurns.length
      ? `[RefFork #${cutoffTurnIndex}] ${baseTitle}`
      : `[RefFork] ${baseTitle}`);

  let targetWorkspaceId = sourceAgent.workspaceId ?? null;
  let targetCwd = sourceAgent.cwd;

  if (workspaceMode === "worktree") {
    const branchName = input.worktreeBranchName?.trim() || slugifyBranch(baseTitle);
    const baseBranch = input.worktreeBaseBranch?.trim() || undefined;
    const workspace = await paseo.workspaces.create({
      title: forkTitle,
      source: {
        kind: "worktree",
        cwd: sourceAgent.cwd,
        action: "branch-off",
        branchName,
        ...(baseBranch ? { baseBranch } : {}),
      },
    });
    targetWorkspaceId = workspace.id;
    targetCwd = workspace.directory ?? sourceAgent.cwd;
  }

  // 5. Prepare handoff context:
  //    - standby: persist system-prompt handoff context for `agent.open.before` and do NOT send an initial turn.
  //    - continue: build the initial user prompt to send after appending the lineage card.
  const isStandby = intent === "standby";
  let initialPrompt: string | null = null;

  if (isStandby) {
    const standbyContext = buildStandbySystemContext({
      snapshot,
      targetCwd,
      transcriptPath,
      contextMode,
      tailCharBudget: settings.tailCharBudget,
      ancestorCount: lineage.ancestors.length,
    });
    lineage.standbyContextPath = await saveStandbyContext(forkId, standbyContext);
  } else {
    initialPrompt = buildHandoffPrompt({
      snapshot,
      targetCwd,
      transcriptPath,
      contextMode,
      tailCharBudget: settings.tailCharBudget,
      intent,
      instruction: input.instruction,
      ancestorCount: lineage.ancestors.length,
    });
  }

  // 6. Create the independent forked agent first (no `parent` so it stays a peer tab),
  //    append the lineage card at the very top of its timeline, then optionally kick off turn #1.
  const agentConfig = {
    provider: targetProvider,
    ...(targetModeId ? { modeId: targetModeId } : {}),
    ...(targetThinkingOptionId ? { thinkingOptionId: targetThinkingOptionId } : {}),
    ...(targetOptions ? { options: targetOptions } : {}),
    ...(targetSystemPrompt ? { systemPrompt: targetSystemPrompt } : {}),
  };

  const agentMetadata: Record<string, JsonValue> = {
    [REF_FORK_METADATA_KEY]: lineage as unknown as JsonValue,
  };

  const createCommon = {
    config: agentConfig,
    title: forkTitle,
    labels: { [REF_FORK_LABEL_KEY]: "true" },
    metadata: agentMetadata,
  };

  const created = targetWorkspaceId
    ? await paseo.workspaces.ref(targetWorkspaceId).agents.create(createCommon)
    : await paseo.agents.create({ ...createCommon, cwd: targetCwd });

  // 7. Append the lineage card before any user message so it renders cleanly at the top.
  const cardData = lineageCardDataSchema.parse({
    forkId,
    sourceAgentId: sourceAgent.id,
    sourceWorkspaceId: sourceAgent.workspaceId ?? null,
    sourceTitle,
    sourceProvider: sourceProviderLabel,
    cutoffTurnIndex,
    totalSourceTurns: allTurns.length,
    transcriptPath,
    forkedAt,
    ancestorCount: lineage.ancestors.length,
    standby: isStandby,
  });

  try {
    await created.timeline.append({
      type: "plugin",
      id: `rfork-lineage-${forkId}`,
      kind: LINEAGE_CARD_KIND,
      version: LINEAGE_CARD_VERSION,
      data: cardData,
    });
  } catch (err) {
    console.error(
      "[paseo-ref-fork] failed to append lineage card:",
      err instanceof Error ? err.message : String(err),
    );
  }

  // 8. In "continue" mode, send the lightweight Reference Fork prompt immediately.
  //    In "standby" mode, leave the agent idle (zero initial tokens); context is injected via `agent.open.before`.
  if (initialPrompt) {
    await created.send(initialPrompt);
  }

  return {
    forkId,
    agentId: created.id,
    workspaceId: created.workspaceId ?? targetWorkspaceId,
    title: forkTitle,
    cutoffTurnIndex,
    totalSourceTurns: allTurns.length,
    transcriptPath,
    standby: isStandby,
  };
}

export async function handleReadSnapshotPreview(
  input: RpcInput<typeof readSnapshotPreviewRpc>,
): Promise<RpcOutput<typeof readSnapshotPreviewRpc>> {
  const snapshot = await loadSnapshotById(input.forkId);
  if (!snapshot) {
    throw new Error(`Snapshot not found for forkId: ${input.forkId}`);
  }
  const transcriptPath = await resolveTranscriptPathIfExists(input.forkId);

  return {
    forkId: snapshot.forkId,
    sourceAgentId: snapshot.sourceAgentId,
    sourceTitle: snapshot.sourceTitle,
    sourceProvider: snapshot.sourceProvider,
    cutoffTurnIndex: snapshot.cutoffTurnIndex,
    totalSourceTurns: snapshot.totalSourceTurns,
    forkedAt: snapshot.forkedAt,
    transcriptPath,
    turns: snapshot.turns.map(toTurnSummary),
  };
}

export async function handleCopyTurnRef(
  input: RpcInput<typeof copyTurnRefRpc>,
  context: PluginHandlerContext,
  settingsHandle: SettingsHandle,
): Promise<RpcOutput<typeof copyTurnRefRpc>> {
  const { paseo } = context;
  const settings = await readSettings(settingsHandle);

  const sourceHandle = paseo.agents.ref(input.agentId);
  const refreshed = await sourceHandle.refresh();
  if (!refreshed) {
    throw new Error(`Agent not found: ${input.agentId}`);
  }
  const sourceAgent = refreshed.agent;
  const sourceTitle = sourceAgent.title?.trim() || `${sourceAgent.provider} session`;
  const sourceProviderLabel = sourceAgent.model
    ? `${sourceAgent.provider}/${sourceAgent.model}`
    : sourceAgent.provider;

  const entries = await fetchAllTimelineEntries(paseo, input.agentId);
  const allTurns = groupEntriesIntoTurns(entries);
  const { selectedTurns, cutoffTurnIndex, cutoffSeq } = sliceTurnsByCutoff(allTurns, {
    cutoffTurnIndex: input.cutoffTurnIndex,
    cutoffSeq: input.cutoffSeq,
  });

  const refId = makeCopyRefId(sourceAgent.id, cutoffTurnIndex, cutoffSeq);
  const snapshot: StoredSnapshot = {
    version: 1,
    forkId: refId,
    sourceAgentId: sourceAgent.id,
    sourceWorkspaceId: sourceAgent.workspaceId ?? null,
    sourceTitle,
    sourceProvider: sourceProviderLabel,
    sourceCwd: sourceAgent.cwd,
    cutoffSeq,
    cutoffTurnIndex,
    totalSourceTurns: allTurns.length,
    forkedAt: new Date().toISOString(),
    turns: selectedTurns,
  };

  // Always export the cleaned Markdown transcript for Copy Ref so any target agent can read it directly.
  const { snapshotPath, transcriptPath } = await saveSnapshot(snapshot, true);

  const text = buildCopyTurnRefText({
    snapshot,
    snapshotPath,
    transcriptPath,
    mode: settings.copyRefMode,
    charBudget: settings.tailCharBudget,
    locale: input.locale ?? "en",
  });

  return {
    refId,
    agentId: sourceAgent.id,
    turnIndex: cutoffTurnIndex,
    totalTurns: allTurns.length,
    snapshotPath,
    transcriptPath,
    text,
  };
}
