import crypto from "node:crypto";
import { access, readdir, stat } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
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
  type clearLastSelectionRpc,
  type copyTurnRefRpc,
  type createRefForkRpc,
  type inspectTurnsRpc,
  type LastForkSelection,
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
  clearLastSelection,
  loadLastSelection,
  loadSnapshotById,
  resolveIndexPathIfExists,
  resolveTranscriptPathIfExists,
  saveLastSelection,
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

function summarizeInstructionForTitle(raw: string | undefined): string {
  if (!raw) return "";
  const singleLine = raw.replace(/\s+/g, " ").trim();
  if (!singleLine) return "";
  return singleLine.length > 56 ? `${singleLine.slice(0, 55).trimEnd()}…` : singleLine;
}

function slugifyBranch(title: string): string {
  const clean = stripRefForkPrefix(title)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 28)
    .replace(/-+$/g, "");
  const suffix = crypto.randomBytes(2).toString("hex");
  return `rfork/${clean || "session"}-${suffix}`;
}

function normalizeBranchInput(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9/-]+/g, "-")
    .replace(/-{2,}/g, "-")
    .replace(/\/{2,}/g, "/")
    .replace(/^[-/]+|[-/]+$/g, "")
    .slice(0, 100)
    .replace(/[-/]+$/g, "");
}

function expandUserPath(rawPath: string, baseCwd: string): string {
  const trimmed = rawPath.trim();
  if (trimmed === "~") return os.homedir();
  if (trimmed.startsWith("~/") || trimmed.startsWith("~\\")) {
    return path.resolve(os.homedir(), trimmed.slice(2));
  }
  return path.isAbsolute(trimmed) ? path.resolve(trimmed) : path.resolve(baseCwd, trimmed);
}

async function isExistingDirectory(dirPath: string): Promise<boolean> {
  try {
    const info = await stat(dirPath);
    return info.isDirectory();
  } catch {
    return false;
  }
}

async function hasDotGit(dirPath: string): Promise<boolean> {
  try {
    await access(path.join(dirPath, ".git"));
    return true;
  } catch {
    return false;
  }
}

async function findGitRepoRoot(startPath: string): Promise<string | null> {
  let current = path.resolve(startPath);
  for (let depth = 0; depth < 20; depth += 1) {
    if (await hasDotGit(current)) {
      return current;
    }
    const parent = path.dirname(current);
    if (parent === current) break;
    current = parent;
  }
  return null;
}

async function discoverCandidateGitRepos(
  baseCwd: string,
  modifiedFiles: string[],
): Promise<string[]> {
  const seen = new Set<string>();
  const ordered: string[] = [];

  const addIfUnique = (repoRoot: string | null) => {
    if (!repoRoot || seen.has(repoRoot)) return;
    seen.add(repoRoot);
    ordered.push(repoRoot);
  };

  // 1. Prioritize git repos touched in the conversation's edited files.
  const checkedDirs = new Set<string>();
  for (const filePath of modifiedFiles) {
    const abs = path.isAbsolute(filePath) ? filePath : path.resolve(baseCwd, filePath);
    const dir = path.dirname(abs);
    if (checkedDirs.has(dir)) continue;
    checkedDirs.add(dir);
    addIfUnique(await findGitRepoRoot(dir));
    if (ordered.length >= 12) return ordered;
  }

  // 2. Also scan immediate child directories of baseCwd (common for multi-repo folders like ~/projects).
  try {
    const entries = await readdir(baseCwd, { withFileTypes: true });
    const childDirs = entries
      .filter((e) => e.isDirectory() && !e.name.startsWith(".") && e.name !== "node_modules")
      .map((e) => path.join(baseCwd, e.name))
      .slice(0, 40);
    const checks = await Promise.all(
      childDirs.map(async (dir) => ((await hasDotGit(dir)) ? dir : null)),
    );
    for (const repo of checks) {
      addIfUnique(repo);
      if (ordered.length >= 12) break;
    }
  } catch {
    // Ignore unreadable directories.
  }

  return ordered;
}

async function discoverCandidateLocalDirs(
  baseCwd: string,
  projectRoots: string[],
  candidateGitRepos: string[],
): Promise<string[]> {
  const resolvedBase = path.resolve(baseCwd);
  const seen = new Set<string>([resolvedBase]);
  const ordered: string[] = [];

  const addIfUnique = (dirPath: string | null | undefined) => {
    if (!dirPath) return;
    const normalized = path.resolve(dirPath);
    if (seen.has(normalized)) return;
    seen.add(normalized);
    ordered.push(normalized);
  };

  for (const root of projectRoots) {
    addIfUnique(root);
    if (ordered.length >= 16) return ordered;
  }

  for (const repo of candidateGitRepos) {
    addIfUnique(repo);
    if (ordered.length >= 16) return ordered;
  }

  const scanSubdirs = async (parentDir: string) => {
    try {
      const entries = await readdir(parentDir, { withFileTypes: true });
      for (const entry of entries) {
        if (!entry.isDirectory() || entry.name.startsWith(".") || entry.name === "node_modules") {
          continue;
        }
        addIfUnique(path.join(parentDir, entry.name));
        if (ordered.length >= 16) break;
      }
    } catch {
      // Ignore unreadable directories.
    }
  };

  await scanSubdirs(resolvedBase);

  const parentDir = path.dirname(resolvedBase);
  if (ordered.length < 16 && parentDir !== resolvedBase && parentDir !== os.homedir()) {
    await scanSubdirs(parentDir);
  }

  return ordered;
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
  const [entries, configResult, providerSnap, workspacesRes, lastSelection] = await Promise.all([
    fetchAllTimelineEntries(paseo, input.agentId),
    paseo.config.get().catch(() => null),
    paseo.providers.snapshot({ cwd: agent.cwd }).catch(() => null),
    paseo.workspaces
      .list({
        page: { limit: 200 },
        sort: [{ key: "activity_at", direction: "desc" }],
      })
      .catch(() => null),
    loadLastSelection().catch(() => null),
  ]);

  const turns = groupEntriesIntoTurns(entries).map(toTurnSummary);
  const gitRepoRoot = await findGitRepoRoot(agent.cwd);
  const isGitRepo = Boolean(gitRepoRoot);
  const touchedFiles = turns.flatMap((t) => t.modifiedFiles);
  const candidateGitRepos = isGitRepo
    ? []
    : await discoverCandidateGitRepos(agent.cwd, touchedFiles);

  const rawWorkspaces = (workspacesRes?.entries ?? []).filter(
    (ws) => !ws.archivingAt && !ws.background,
  );
  const workspaces = rawWorkspaces
    .map((ws) => ({
      id: ws.id,
      name: ws.name || ws.projectDisplayName || ws.id,
      projectDisplayName: ws.projectDisplayName || ws.name || ws.id,
      directory: ws.workspaceDirectory ?? ws.projectRootPath,
      workspaceKind: ws.workspaceKind,
      isCurrent: Boolean(agent.workspaceId && ws.id === agent.workspaceId),
    }))
    .sort((a, b) => Number(a.isCurrent) - Number(b.isCurrent));

  const workspaceProjectRoots = rawWorkspaces.map((ws) => ws.projectRootPath).filter(Boolean);
  const candidateLocalDirs = await discoverCandidateLocalDirs(
    agent.cwd,
    workspaceProjectRoots,
    candidateGitRepos,
  );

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
        .map((m) => {
          const thinkingOptions = (m.thinkingOptions ?? []).map((opt) => ({
            id: opt.id,
            label: opt.label,
            isDefault: Boolean(opt.isDefault),
          }));
          const defaultThinkingOptionId =
            m.defaultThinkingOptionId ??
            thinkingOptions.find((opt) => opt.isDefault)?.id ??
            null;
          return {
            id: m.id,
            label: m.label,
            isDefault: Boolean(m.isDefault),
            ...(thinkingOptions.length > 0 ? { thinkingOptions } : {}),
            ...(defaultThinkingOptionId ? { defaultThinkingOptionId } : {}),
          };
        }),
      modes: (entry.modes ?? []).map((m) => ({
        id: m.id,
        label: m.label,
      })),
    }));

  const sourceThinkingOptionId =
    (agent as { thinkingOptionId?: string | null }).thinkingOptionId ?? null;

  return {
    agentId: agent.id,
    workspaceId: agent.workspaceId ?? null,
    title: agent.title?.trim() || `${agent.provider} session`,
    cwd: agent.cwd,
    isGitRepo,
    gitRepoRoot,
    candidateGitRepos,
    candidateLocalDirs,
    workspaces,
    provider: agent.provider,
    model: agent.model ?? null,
    thinkingOptionId: sourceThinkingOptionId,
    turns,
    profiles,
    providers,
    lastSelection,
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

  // 2. Resolve parent lineage first so exported index.md can link earlier ancestors too.
  const parentMetadata = (sourceAgent as { metadata?: Record<string, unknown> }).metadata;
  const parentLineage = parseLineage(parentMetadata);
  const priorAncestors = (parentLineage?.ancestors ?? []).slice(0, MAX_ANCESTORS - 1);

  const memoryAccessMode = input.memoryAccessMode ?? settings.memoryAccessMode;
  const shouldExportFiles = settings.exportTranscriptFile || memoryAccessMode === "file-only";

  const { snapshotPath, transcriptPath, indexPath } = await saveSnapshot(
    snapshot,
    shouldExportFiles,
    priorAncestors.map((a) => ({
      sourceTitle: a.sourceTitle,
      cutoffTurnIndex: a.cutoffTurnIndex,
      indexPath: a.indexPath ?? null,
      transcriptPath: a.transcriptPath,
    })),
  );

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
    indexPath,
    forkedAt,
  };
  const lineage: RefForkLineage = {
    version: 1,
    ancestors: [newAncestor, ...priorAncestors],
    memoryAccessMode,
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
  const instructionTitle = summarizeInstructionForTitle(input.instruction);
  const autoTitleBody = instructionTitle || baseTitle;
  const forkTitle =
    input.title?.trim() ||
    (cutoffTurnIndex > 0 && cutoffTurnIndex < allTurns.length
      ? `[RefFork #${cutoffTurnIndex}] ${autoTitleBody}`
      : `[RefFork] ${autoTitleBody}`);

  let targetWorkspaceId = sourceAgent.workspaceId ?? null;
  let targetCwd = sourceAgent.cwd;

  if (workspaceMode === "existing") {
    const requestedWorkspaceId = input.targetWorkspaceId?.trim();
    if (!requestedWorkspaceId) {
      throw new Error(
        "Target workspace is required when forking into an existing workspace.",
      );
    }
    const existingWorkspace = await paseo.workspaces.ref(requestedWorkspaceId).refresh();
    if (!existingWorkspace || existingWorkspace.archivingAt) {
      throw new Error(`Target workspace not found or archived: ${requestedWorkspaceId}`);
    }
    targetWorkspaceId = existingWorkspace.id;
    targetCwd =
      existingWorkspace.workspaceDirectory ?? existingWorkspace.projectRootPath ?? sourceAgent.cwd;
  } else if (workspaceMode === "local") {
    const rawLocalCwd = input.localWorkspaceCwd?.trim();
    if (!rawLocalCwd) {
      throw new Error(
        "Directory path is required when creating a new local workspace.",
      );
    }
    const resolvedLocalDir = expandUserPath(rawLocalCwd, sourceAgent.cwd);
    if (!(await isExistingDirectory(resolvedLocalDir))) {
      throw new Error(
        `Cannot create local workspace: "${resolvedLocalDir}" does not exist or is not a directory.`,
      );
    }
    const localTitle = input.localWorkspaceTitle?.trim() || forkTitle;
    const workspace = await paseo.workspaces.create({
      title: localTitle,
      source: {
        kind: "directory",
        path: resolvedLocalDir,
      },
    });
    targetWorkspaceId = workspace.id;
    targetCwd = workspace.directory ?? resolvedLocalDir;
  } else if (workspaceMode === "worktree") {
    const requestedWorktreeCwd = input.worktreeSourceCwd?.trim()
      ? expandUserPath(input.worktreeSourceCwd, sourceAgent.cwd)
      : sourceAgent.cwd;
    const resolvedRepoRoot = await findGitRepoRoot(requestedWorktreeCwd);
    if (!resolvedRepoRoot) {
      throw new Error(
        `Cannot create Git worktree: "${requestedWorktreeCwd}" is not inside a Git repository. Select a Git repository folder or use "New tab in current Workspace".`,
      );
    }

    const rawBranch = input.worktreeBranchName?.trim();
    const branchName = rawBranch
      ? normalizeBranchInput(rawBranch) || slugifyBranch(baseTitle)
      : slugifyBranch(baseTitle);
    const baseBranch = input.worktreeBaseBranch?.trim() || undefined;
    const workspace = await paseo.workspaces.create({
      title: forkTitle,
      source: {
        kind: "worktree",
        cwd: requestedWorktreeCwd,
        action: "branch-off",
        branchName,
        ...(baseBranch ? { baseBranch } : {}),
      },
    });
    targetWorkspaceId = workspace.id;
    targetCwd = workspace.directory ?? requestedWorktreeCwd;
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
      indexPath,
      memoryAccessMode,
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
      indexPath,
      memoryAccessMode,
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
    indexPath,
    memoryAccessMode,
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

  // 9. Persist UI selection for next time (conservative workspace memory: only remember same/worktree).
  if (input.rememberSelection) {
    const trimmedProviderInput = input.provider?.trim() || "";
    let savedTargetKind: LastForkSelection["targetKind"] = "same";
    let savedProfileId: string | null = null;
    let savedProvider: string | null = null;
    let savedModel: string | null = null;
    let savedModeId: string | null = null;
    const savedThinkingOptionId = input.thinkingOptionId?.trim() || null;

    if (requestedProfileId) {
      savedTargetKind = "profile";
      savedProfileId = requestedProfileId;
    } else if (trimmedProviderInput) {
      const [prov, ...modelRest] = trimmedProviderInput.split("/");
      if (prov) {
        savedTargetKind = "provider";
        savedProvider = prov;
        savedModel = modelRest.join("/") || null;
        savedModeId = input.modeId?.trim() || null;
      }
    }

    const selectionToSave: LastForkSelection = {
      version: 1,
      targetKind: savedTargetKind,
      profileId: savedProfileId,
      provider: savedProvider,
      model: savedModel,
      modeId: savedModeId,
      thinkingOptionId: savedThinkingOptionId,
      workspaceMode: workspaceMode === "worktree" ? "worktree" : "same",
      contextMode,
      memoryAccessMode,
      intent,
      updatedAt: new Date().toISOString(),
    };

    try {
      await saveLastSelection(selectionToSave);
    } catch (err) {
      console.error(
        "[paseo-ref-fork] failed to persist last selection:",
        err instanceof Error ? err.message : String(err),
      );
    }
  }

  return {
    forkId,
    agentId: created.id,
    workspaceId: created.workspaceId ?? targetWorkspaceId,
    title: forkTitle,
    cutoffTurnIndex,
    totalSourceTurns: allTurns.length,
    transcriptPath,
    indexPath,
    memoryAccessMode,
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
  const [transcriptPath, indexPath] = await Promise.all([
    resolveTranscriptPathIfExists(input.forkId),
    resolveIndexPathIfExists(input.forkId),
  ]);

  return {
    forkId: snapshot.forkId,
    sourceAgentId: snapshot.sourceAgentId,
    sourceTitle: snapshot.sourceTitle,
    sourceProvider: snapshot.sourceProvider,
    cutoffTurnIndex: snapshot.cutoffTurnIndex,
    totalSourceTurns: snapshot.totalSourceTurns,
    forkedAt: snapshot.forkedAt,
    transcriptPath,
    indexPath,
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

  // Always export the cleaned Markdown transcript + index for Copy Ref so any target agent can read it directly.
  const { snapshotPath, transcriptPath, indexPath } = await saveSnapshot(snapshot, true);

  const text = buildCopyTurnRefText({
    snapshot,
    snapshotPath,
    transcriptPath,
    indexPath,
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

export async function handleClearLastSelection(
  _input: RpcInput<typeof clearLastSelectionRpc>,
): Promise<RpcOutput<typeof clearLastSelectionRpc>> {
  const cleared = await clearLastSelection();
  return { cleared };
}
