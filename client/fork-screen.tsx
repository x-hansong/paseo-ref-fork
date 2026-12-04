import {
  type PluginScreenProps,
  useRpc,
  useSettings,
} from "@getpaseo/plugin/client";
import {
  Icon,
  Loading,
  Modal,
  ScrollView,
  TextInput,
  useToast,
} from "@getpaseo/plugin/client/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState } from "react";
import { Pressable, Text, View } from "react-native";
import {
  clearLastSelectionRpc,
  createRefForkRpc,
  inspectTurnsRpc,
  type ProfileOption,
  type ProviderModelOption,
  type ProviderOption,
  type ProviderThinkingOption,
  type TurnSummary,
  type WorkspaceOption,
} from "../shared/contracts";
import {
  DEFAULT_REF_FORK_SETTINGS,
  type RefForkContextMode,
  type RefForkMemoryAccess,
  refForkSettings,
} from "../shared/settings";
import { useRefForkI18n } from "./i18n";

type TargetKind = "same" | "profile" | "provider";
type ActiveModal = "turns" | "target" | "workspace" | "behavior" | null;
export type PrepareStandbyComposerFn = (agentId: string, draftText?: string) => void;

function parseIntent(value: string | undefined): "continue" | "standby" | undefined {
  if (value === "continue" || value === "standby") return value;
  return undefined;
}

function parseContextMode(value: string | undefined): RefForkContextMode | undefined {
  if (value === "focused" || value === "recent" || value === "full") return value;
  return undefined;
}

function parseMemoryAccess(value: string | undefined): RefForkMemoryAccess | undefined {
  if (value === "tool" || value === "file-only") return value;
  return undefined;
}

function parsePositiveInt(value: string | undefined): number | undefined {
  if (!value) return undefined;
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
}

function parseNonNegativeInt(value: string | undefined): number | undefined {
  if (!value) return undefined;
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : undefined;
}

function formatChars(chars: number): string {
  if (chars >= 1000) return `${(chars / 1000).toFixed(1)}k`;
  return String(chars);
}

function pathBasename(inputPath: string): string {
  const parts = inputPath.split(/[\\/]/).filter(Boolean);
  return parts[parts.length - 1] ?? inputPath;
}

function findModelOption(
  providers: readonly ProviderOption[],
  providerId: string | null | undefined,
  modelId: string | null | undefined,
): ProviderModelOption | undefined {
  if (!providerId) return undefined;
  const prov = providers.find((p) => p.provider === providerId);
  if (!prov) return undefined;
  if (modelId) {
    const exact = prov.models.find((m) => m.id === modelId);
    if (exact) return exact;
  }
  return prov.models.find((m) => m.isDefault) ?? prov.models[0];
}

function getModelThinkingOptions(
  model: ProviderModelOption | undefined,
): ProviderThinkingOption[] {
  return model?.thinkingOptions ?? [];
}

function getModelDefaultThinkingId(model: ProviderModelOption | undefined): string {
  if (!model) return "";
  if (model.defaultThinkingOptionId) return model.defaultThinkingOptionId;
  return model.thinkingOptions?.find((opt) => opt.isDefault)?.id ?? "";
}

function matchThinkingOptionId(
  options: readonly ProviderThinkingOption[],
  requested: string | null | undefined,
): string | null {
  const trimmed = requested?.trim();
  if (!trimmed) return null;
  const lower = trimmed.toLowerCase();
  const matched = options.find(
    (opt) => opt.id.toLowerCase() === lower || opt.label.toLowerCase() === lower,
  );
  return matched ? matched.id : null;
}

function resolveThinkingLabel(
  options: readonly ProviderThinkingOption[],
  optionId: string | null | undefined,
): string {
  if (!optionId) return "";
  return options.find((opt) => opt.id === optionId)?.label ?? optionId;
}

export function createRefForkScreen(prepareStandbyComposer?: PrepareStandbyComposerFn) {
  return function BoundRefForkScreen(props: PluginScreenProps) {
    return <RefForkScreen {...props} prepareStandbyComposer={prepareStandbyComposer} />;
  };
}

export function RefForkScreen({
  theme,
  layout,
  params,
  navigation,
  prepareStandbyComposer,
}: PluginScreenProps & { prepareStandbyComposer?: PrepareStandbyComposerFn }) {
  const agentId = params.agentId?.trim() ?? "";
  const initialCutoffSeq = parseNonNegativeInt(params.cutoffSeq);
  const initialCutoffTurnIndex = parsePositiveInt(params.cutoffTurnIndex);
  const initialInstruction = params.instruction ?? "";
  const initialProviderHint = params.providerHint?.trim() ?? "";
  const initialProfileHint = params.profileHint?.trim() ?? "";
  const initialContextMode = parseContextMode(params.contextMode);
  const initialMemoryAccess = parseMemoryAccess(params.memoryAccessMode);
  const initialIntent = parseIntent(params.intent);
  const initialThinkingOptionId = params.thinkingOptionId?.trim() ?? "";
  const isAutoRun = params.autoRun === "1";

  const paramKey = [
    agentId,
    params.cutoffSeq ?? "",
    params.cutoffTurnIndex ?? "",
    initialProviderHint,
    initialProfileHint,
    initialContextMode ?? "",
    initialMemoryAccess ?? "",
    initialIntent ?? "",
    initialThinkingOptionId,
    initialInstruction,
    isAutoRun ? "1" : "0",
  ].join("|");

  const inspectTurns = useRpc(inspectTurnsRpc);
  const createRefFork = useRpc(createRefForkRpc);
  const clearLastSelection = useRpc(clearLastSelectionRpc);
  const queryClient = useQueryClient();
  const toast = useToast();
  const { lang, t, setLanguage } = useRefForkI18n();
  const settingsState = useSettings(refForkSettings);
  const settings =
    settingsState.status === "ready" ? settingsState.values : DEFAULT_REF_FORK_SETTINGS;

  const inspectQuery = useQuery({
    queryKey: ["paseo-ref-fork", "inspect", agentId],
    queryFn: () => inspectTurns({ agentId }),
    enabled: agentId.length > 0 && !isAutoRun,
    staleTime: 0,
    refetchOnWindowFocus: false,
  });

  const [activeModal, setActiveModal] = useState<ActiveModal>(null);

  const [selectedTurnIndex, setSelectedTurnIndex] = useState<number | null>(
    initialCutoffTurnIndex ?? null,
  );
  const [turnQuery, setTurnQuery] = useState("");
  const [turnOrderNewestFirst, setTurnOrderNewestFirst] = useState(true);
  const [modelQuery, setModelQuery] = useState("");

  const [targetKind, setTargetKind] = useState<TargetKind>("same");
  const [selectedProfileId, setSelectedProfileId] = useState<string>("");
  const [selectedProvider, setSelectedProvider] = useState<string>("");
  const [selectedModel, setSelectedModel] = useState<string>("");
  const [selectedModeId, setSelectedModeId] = useState<string>("");
  const [selectedThinkingOptionId, setSelectedThinkingOptionId] = useState<string>("");

  const [workspaceMode, setWorkspaceMode] = useState<
    "same" | "existing" | "local" | "worktree"
  >(settings.defaultWorkspaceMode);
  const [selectedWorkspaceId, setSelectedWorkspaceId] = useState("");
  const [workspaceQuery, setWorkspaceQuery] = useState("");
  const [localWorkspaceCwd, setLocalWorkspaceCwd] = useState("");
  const [localWorkspaceTitle, setLocalWorkspaceTitle] = useState("");
  const [worktreeSourceCwd, setWorktreeSourceCwd] = useState("");
  const [worktreeBranchName, setWorktreeBranchName] = useState("");
  const [worktreeBaseBranch, setWorktreeBaseBranch] = useState("");
  const [contextMode, setContextMode] = useState<RefForkContextMode>(
    initialContextMode ?? settings.defaultContextMode,
  );
  const [memoryAccessMode, setMemoryAccessMode] = useState<RefForkMemoryAccess>(
    initialMemoryAccess ?? settings.memoryAccessMode,
  );
  const [intent, setIntent] = useState<"continue" | "standby">(
    initialIntent ?? settings.defaultIntent,
  );
  const [instruction, setInstruction] = useState(initialInstruction);
  const [customTitle, setCustomTitle] = useState("");
  const [restoredFromLast, setRestoredFromLast] = useState(false);
  const [fallbackNotice, setFallbackNotice] = useState(false);
  const [initializedKey, setInitializedKey] = useState<string>("");
  const [autoRunFailed, setAutoRunFailed] = useState<string | null>(null);
  const autoRunTriggeredKeyRef = useRef<string>("");

  // Reset transient UI state when route params change on a reused screen instance.
  useEffect(() => {
    setActiveModal(null);
    setSelectedTurnIndex(initialCutoffTurnIndex ?? null);
    setInstruction(initialInstruction);
    setCustomTitle("");
    setTurnQuery("");
    setModelQuery("");
    setWorkspaceQuery("");
    setLocalWorkspaceTitle("");
    setWorktreeBranchName("");
    setWorktreeBaseBranch("");
    setAutoRunFailed(null);
    setRestoredFromLast(false);
    setFallbackNotice(false);
    setInitializedKey("");
  }, [paramKey]);

  // Instant `/rfork --go` execution path: strictly uses explicit flags + Settings defaults (does not touch lastSelection).
  useEffect(() => {
    if (!isAutoRun || !agentId) return;
    if (autoRunTriggeredKeyRef.current === paramKey) return;
    autoRunTriggeredKeyRef.current = paramKey;

    const trimmedDraft = initialInstruction.trim();

    void createRefFork({
      sourceAgentId: agentId,
      ...(initialCutoffTurnIndex !== undefined ? { cutoffTurnIndex: initialCutoffTurnIndex } : {}),
      ...(initialCutoffSeq !== undefined ? { cutoffSeq: initialCutoffSeq } : {}),
      ...(initialProfileHint ? { profileHint: initialProfileHint } : {}),
      ...(initialProviderHint ? { provider: initialProviderHint } : {}),
      ...(initialThinkingOptionId ? { thinkingOptionId: initialThinkingOptionId } : {}),
      ...(initialContextMode ? { contextMode: initialContextMode } : {}),
      ...(initialMemoryAccess ? { memoryAccessMode: initialMemoryAccess } : {}),
      ...(initialIntent ? { intent: initialIntent } : {}),
      ...(trimmedDraft ? { instruction: trimmedDraft } : {}),
    })
      .then((result) => {
        toast.show(
          t(result.standby ? "createdStandbyToast" : "createdToast", {
            cutoff: result.cutoffTurnIndex,
            total: result.totalSourceTurns,
          }),
          { variant: "success" },
        );
        if (navigation?.openAgent) {
          navigation.openAgent({ agentId: result.agentId });
        }
        if (result.standby) {
          prepareStandbyComposer?.(result.agentId, trimmedDraft || undefined);
        }
      })
      .catch((error) => {
        const msg = error instanceof Error ? error.message : String(error);
        setAutoRunFailed(msg);
        toast.error(msg);
      });
  }, [
    isAutoRun,
    agentId,
    paramKey,
    initialCutoffTurnIndex,
    initialCutoffSeq,
    initialProfileHint,
    initialProviderHint,
    initialContextMode,
    initialMemoryAccess,
    initialIntent,
    initialThinkingOptionId,
    initialInstruction,
    createRefFork,
    navigation,
    prepareStandbyComposer,
    toast,
    t,
  ]);

  // Initialize cutoff turn & remembered options once both inspection data and settings settle.
  // Priority: Explicit route params > Daemon lastSelection > Plugin Settings defaults.
  useEffect(() => {
    const data = inspectQuery.data;
    if (!data || settingsState.status === "loading" || initializedKey === paramKey) return;

    const activeSettings =
      settingsState.status === "ready" ? settingsState.values : DEFAULT_REF_FORK_SETTINGS;
    const last = data.lastSelection ?? null;
    let hadFallback = false;

    // 1. Cutoff turn (never restored from lastSelection; always entry-driven).
    if (data.turns.length > 0) {
      if (initialCutoffTurnIndex !== undefined) {
        const clamped = Math.max(1, Math.min(data.turns.length, initialCutoffTurnIndex));
        setSelectedTurnIndex(clamped);
      } else if (initialCutoffSeq !== undefined) {
        const matching = data.turns.filter((turn) => turn.seqStart <= initialCutoffSeq);
        const picked = matching[matching.length - 1] ?? data.turns[data.turns.length - 1]!;
        setSelectedTurnIndex(picked.turnIndex);
      } else {
        setSelectedTurnIndex(data.turns[data.turns.length - 1]!.turnIndex);
      }
    } else {
      setSelectedTurnIndex(null);
    }

    // Prepare fallback provider/profile defaults for quick switching inside the Target modal.
    const defaultFallbackProv =
      data.providers.find((p) => p.provider === data.provider) ?? data.providers[0] ?? null;
    const defaultFallbackModel =
      defaultFallbackProv?.models.find((m) => m.isDefault)?.id ??
      defaultFallbackProv?.models[0]?.id ??
      "";
    const defaultFallbackMode = defaultFallbackProv?.defaultModeId ?? "";
    const defaultFallbackProfileId = data.profiles[0]?.id ?? "";

    // 2. Target agent / model resolution.
    let nextTargetKind: TargetKind = "same";
    let nextProfileId = defaultFallbackProfileId;
    let nextProvider = defaultFallbackProv?.provider ?? "";
    let nextModel = defaultFallbackModel;
    let nextModeId = defaultFallbackMode;

    const hintForProfile = initialProfileHint || initialProviderHint;
    if (hintForProfile) {
      const matchedProfile = data.profiles.find(
        (p) =>
          p.id.toLowerCase() === hintForProfile.toLowerCase() ||
          p.name.toLowerCase() === hintForProfile.toLowerCase(),
      );
      if (matchedProfile) {
        nextTargetKind = "profile";
        nextProfileId = matchedProfile.id;
      } else if (initialProviderHint) {
        const [prov, ...modelRest] = initialProviderHint.split("/");
        const matchedProvider = data.providers.find(
          (p) => p.provider.toLowerCase() === (prov ?? "").toLowerCase(),
        );
        if (matchedProvider) {
          const requestedModel = modelRest.join("/");
          const fallbackModel =
            matchedProvider.models.find((m) => m.isDefault)?.id ??
            matchedProvider.models[0]?.id ??
            "";
          nextTargetKind = "provider";
          nextProvider = matchedProvider.provider;
          nextModel = requestedModel || fallbackModel;
          nextModeId = matchedProvider.defaultModeId ?? "";
        }
      }
    } else if (last) {
      if (last.targetKind === "profile") {
        const matchedProfile = last.profileId
          ? data.profiles.find((p) => p.id === last.profileId)
          : undefined;
        if (matchedProfile) {
          nextTargetKind = "profile";
          nextProfileId = matchedProfile.id;
        } else {
          nextTargetKind = "same";
          hadFallback = true;
        }
      } else if (last.targetKind === "provider") {
        const matchedProvider = last.provider
          ? data.providers.find((p) => p.provider === last.provider)
          : undefined;
        if (matchedProvider) {
          nextTargetKind = "provider";
          nextProvider = matchedProvider.provider;
          const matchedModel = last.model
            ? matchedProvider.models.find((m) => m.id === last.model)
            : undefined;
          if (matchedModel) {
            nextModel = matchedModel.id;
          } else {
            nextModel =
              matchedProvider.models.find((m) => m.isDefault)?.id ??
              matchedProvider.models[0]?.id ??
              "";
            if (last.model) hadFallback = true;
          }
          const matchedMode = last.modeId
            ? matchedProvider.modes.find((m) => m.id === last.modeId)
            : undefined;
          if (matchedMode) {
            nextModeId = matchedMode.id;
          } else {
            nextModeId = matchedProvider.defaultModeId ?? "";
          }
        } else {
          nextTargetKind = "same";
          hadFallback = true;
        }
      } else {
        nextTargetKind = "same";
      }
    }

    setTargetKind(nextTargetKind);
    setSelectedProfileId(nextProfileId);
    setSelectedProvider(nextProvider);
    setSelectedModel(nextModel);
    setSelectedModeId(nextModeId);

    // 2b. Reasoning effort / thinking option resolution.
    let resolvedTargetModel: ProviderModelOption | undefined;
    if (nextTargetKind === "provider") {
      resolvedTargetModel = findModelOption(data.providers, nextProvider, nextModel);
    } else if (nextTargetKind === "profile") {
      const matchedProf = data.profiles.find((p) => p.id === nextProfileId);
      resolvedTargetModel = findModelOption(
        data.providers,
        matchedProf?.provider,
        matchedProf?.model,
      );
    } else {
      resolvedTargetModel = findModelOption(data.providers, data.provider, data.model);
    }
    const resolvedThinkingOptions = getModelThinkingOptions(resolvedTargetModel);

    let nextThinkingOptionId = "";
    if (initialThinkingOptionId) {
      nextThinkingOptionId =
        matchThinkingOptionId(resolvedThinkingOptions, initialThinkingOptionId) ??
        initialThinkingOptionId;
    } else if (nextTargetKind === "provider") {
      const rememberedThinking =
        last?.targetKind === "provider" ? last.thinkingOptionId : null;
      if (rememberedThinking) {
        const matched = matchThinkingOptionId(resolvedThinkingOptions, rememberedThinking);
        if (matched) {
          nextThinkingOptionId = matched;
        } else {
          nextThinkingOptionId = getModelDefaultThinkingId(resolvedTargetModel);
          if (resolvedThinkingOptions.length > 0) {
            hadFallback = true;
          }
        }
      } else {
        nextThinkingOptionId = getModelDefaultThinkingId(resolvedTargetModel);
      }
    } else if (nextTargetKind === "same" && last?.targetKind === "same" && last.thinkingOptionId) {
      const matched = matchThinkingOptionId(resolvedThinkingOptions, last.thinkingOptionId);
      if (matched) {
        nextThinkingOptionId = matched;
      } else {
        hadFallback = true;
      }
    } else if (
      nextTargetKind === "profile" &&
      last?.targetKind === "profile" &&
      last.thinkingOptionId
    ) {
      const matched = matchThinkingOptionId(resolvedThinkingOptions, last.thinkingOptionId);
      if (matched) {
        nextThinkingOptionId = matched;
      } else {
        hadFallback = true;
      }
    }
    setSelectedThinkingOptionId(nextThinkingOptionId);

    // 3. Workspace mode resolution (conservative: only same/worktree remembered, with git-repo fallback).
    let nextWorkspaceMode: "same" | "existing" | "local" | "worktree" =
      last?.workspaceMode ?? activeSettings.defaultWorkspaceMode;
    if (nextWorkspaceMode === "worktree" && !data.isGitRepo && data.candidateGitRepos.length === 0) {
      nextWorkspaceMode = "same";
      if (last?.workspaceMode === "worktree") {
        hadFallback = true;
      }
    }
    setWorkspaceMode(nextWorkspaceMode);

    if (!data.isGitRepo && data.candidateGitRepos.length > 0) {
      setWorktreeSourceCwd(data.candidateGitRepos[0]!);
    } else {
      setWorktreeSourceCwd("");
    }

    const firstOtherWorkspace =
      data.workspaces.find((ws) => !ws.isCurrent) ?? data.workspaces[0] ?? null;
    setSelectedWorkspaceId(firstOtherWorkspace?.id ?? "");
    setLocalWorkspaceCwd(data.candidateLocalDirs[0] ?? "");

    // 4. Context, memory access, and launch intent.
    setContextMode(initialContextMode ?? last?.contextMode ?? activeSettings.defaultContextMode);
    setMemoryAccessMode(
      initialMemoryAccess ?? last?.memoryAccessMode ?? activeSettings.memoryAccessMode,
    );
    setIntent(initialIntent ?? last?.intent ?? activeSettings.defaultIntent);

    setRestoredFromLast(Boolean(last));
    setFallbackNotice(hadFallback);
    setInitializedKey(paramKey);
  }, [
    inspectQuery.data,
    settingsState,
    initializedKey,
    paramKey,
    initialCutoffSeq,
    initialCutoffTurnIndex,
    initialProfileHint,
    initialProviderHint,
    initialContextMode,
    initialMemoryAccess,
    initialIntent,
    initialThinkingOptionId,
  ]);

  const activeProviderObj: ProviderOption | undefined = useMemo(() => {
    return inspectQuery.data?.providers.find((p) => p.provider === selectedProvider);
  }, [inspectQuery.data?.providers, selectedProvider]);

  const activeModelObj: ProviderModelOption | undefined = useMemo(() => {
    return activeProviderObj?.models.find((m) => m.id === selectedModel);
  }, [activeProviderObj, selectedModel]);

  const activeModelThinkingOptions: ProviderThinkingOption[] = useMemo(() => {
    return getModelThinkingOptions(activeModelObj);
  }, [activeModelObj]);

  const activeProfileObj: ProfileOption | undefined = useMemo(() => {
    return inspectQuery.data?.profiles.find((p) => p.id === selectedProfileId);
  }, [inspectQuery.data?.profiles, selectedProfileId]);

  const activeProfileModelObj: ProviderModelOption | undefined = useMemo(() => {
    return findModelOption(
      inspectQuery.data?.providers ?? [],
      activeProfileObj?.provider,
      activeProfileObj?.model,
    );
  }, [inspectQuery.data?.providers, activeProfileObj?.provider, activeProfileObj?.model]);

  const activeProfileThinkingOptions: ProviderThinkingOption[] = useMemo(() => {
    return getModelThinkingOptions(activeProfileModelObj);
  }, [activeProfileModelObj]);

  const sourceModelObj: ProviderModelOption | undefined = useMemo(() => {
    return findModelOption(
      inspectQuery.data?.providers ?? [],
      inspectQuery.data?.provider,
      inspectQuery.data?.model,
    );
  }, [inspectQuery.data?.providers, inspectQuery.data?.provider, inspectQuery.data?.model]);

  const sourceThinkingOptions: ProviderThinkingOption[] = useMemo(() => {
    return getModelThinkingOptions(sourceModelObj);
  }, [sourceModelObj]);

  const activeWorkspaceObj: WorkspaceOption | undefined = useMemo(() => {
    return inspectQuery.data?.workspaces.find((ws) => ws.id === selectedWorkspaceId);
  }, [inspectQuery.data?.workspaces, selectedWorkspaceId]);

  const filteredModels = useMemo(() => {
    const models = activeProviderObj?.models ?? [];
    const q = modelQuery.trim().toLowerCase();
    if (!q) return models;
    return models.filter(
      (m) => m.id.toLowerCase().includes(q) || m.label.toLowerCase().includes(q),
    );
  }, [activeProviderObj?.models, modelQuery]);

  const filteredTurns: TurnSummary[] = useMemo(() => {
    const turns = inspectQuery.data?.turns ?? [];
    const q = turnQuery.trim().toLowerCase();
    const matched = q
      ? turns.filter(
          (turn) =>
            `#${turn.turnIndex}`.includes(q) ||
            turn.userPreview.toLowerCase().includes(q) ||
            turn.assistantPreview.toLowerCase().includes(q) ||
            turn.modifiedFiles.some((f) => f.toLowerCase().includes(q)),
        )
      : turns;
    return turnOrderNewestFirst ? [...matched].reverse() : matched;
  }, [inspectQuery.data?.turns, turnQuery, turnOrderNewestFirst]);

  const filteredWorkspaces: WorkspaceOption[] = useMemo(() => {
    const workspaces = inspectQuery.data?.workspaces ?? [];
    const q = workspaceQuery.trim().toLowerCase();
    if (!q) return workspaces;
    return workspaces.filter(
      (ws) =>
        ws.name.toLowerCase().includes(q) ||
        ws.projectDisplayName.toLowerCase().includes(q) ||
        ws.directory.toLowerCase().includes(q),
    );
  }, [inspectQuery.data?.workspaces, workspaceQuery]);

  const createMutation = useMutation({
    mutationFn: async () => {
      const data = inspectQuery.data;
      if (!data) throw new Error(t("sourceNotLoaded"));

      if (workspaceMode === "existing" && !selectedWorkspaceId.trim()) {
        throw new Error(t("existingWorkspaceRequired"));
      }
      if (workspaceMode === "local" && !localWorkspaceCwd.trim()) {
        throw new Error(t("localWorkspacePathRequired"));
      }

      let providerSpec: string | undefined;
      let profileId: string | undefined;
      let modeId: string | undefined;

      if (targetKind === "profile" && selectedProfileId) {
        profileId = selectedProfileId;
      } else if (targetKind === "provider" && selectedProvider) {
        providerSpec = selectedModel
          ? `${selectedProvider}/${selectedModel}`
          : selectedProvider;
        modeId = selectedModeId || undefined;
      }

      return createRefFork({
        sourceAgentId: data.agentId,
        ...(selectedTurnIndex !== null ? { cutoffTurnIndex: selectedTurnIndex } : {}),
        ...(profileId ? { profileId } : {}),
        ...(providerSpec ? { provider: providerSpec } : {}),
        ...(modeId ? { modeId } : {}),
        ...(selectedThinkingOptionId ? { thinkingOptionId: selectedThinkingOptionId } : {}),
        workspaceMode,
        ...(workspaceMode === "existing" && selectedWorkspaceId.trim()
          ? { targetWorkspaceId: selectedWorkspaceId.trim() }
          : {}),
        ...(workspaceMode === "local" && localWorkspaceCwd.trim()
          ? { localWorkspaceCwd: localWorkspaceCwd.trim() }
          : {}),
        ...(workspaceMode === "local" && localWorkspaceTitle.trim()
          ? { localWorkspaceTitle: localWorkspaceTitle.trim() }
          : {}),
        ...(workspaceMode === "worktree" && worktreeSourceCwd.trim()
          ? { worktreeSourceCwd: worktreeSourceCwd.trim() }
          : {}),
        ...(workspaceMode === "worktree" && worktreeBranchName.trim()
          ? { worktreeBranchName: worktreeBranchName.trim() }
          : {}),
        ...(workspaceMode === "worktree" && worktreeBaseBranch.trim()
          ? { worktreeBaseBranch: worktreeBaseBranch.trim() }
          : {}),
        contextMode,
        memoryAccessMode,
        intent,
        ...(instruction.trim() ? { instruction: instruction.trim() } : {}),
        ...(customTitle.trim() ? { title: customTitle.trim() } : {}),
        rememberSelection: true,
      });
    },
    onSuccess: (result) => {
      queryClient.removeQueries({ queryKey: ["paseo-ref-fork", "inspect"] });
      toast.show(
        t(result.standby ? "createdStandbyToast" : "createdToast", {
          cutoff: result.cutoffTurnIndex,
          total: result.totalSourceTurns,
        }),
        { variant: "success" },
      );
      if (navigation?.openAgent) {
        navigation.openAgent({ agentId: result.agentId });
      }
      if (result.standby) {
        prepareStandbyComposer?.(result.agentId, instruction.trim() || undefined);
      }
    },
    onError: (error) => {
      toast.error(error instanceof Error ? error.message : String(error));
    },
  });

  const resetMutation = useMutation({
    mutationFn: () => clearLastSelection({}),
    onSuccess: () => {
      const data = inspectQuery.data;
      setTargetKind("same");
      setSelectedThinkingOptionId("");
      setWorkspaceMode(settings.defaultWorkspaceMode);
      setContextMode(settings.defaultContextMode);
      setMemoryAccessMode(settings.memoryAccessMode);
      setIntent(settings.defaultIntent);
      setCustomTitle("");
      setWorktreeBranchName("");
      setWorktreeBaseBranch("");
      setLocalWorkspaceTitle("");
      if (data) {
        const defaultProv =
          data.providers.find((p) => p.provider === data.provider) ?? data.providers[0];
        if (defaultProv) {
          setSelectedProvider(defaultProv.provider);
          setSelectedModel(
            defaultProv.models.find((m) => m.isDefault)?.id ?? defaultProv.models[0]?.id ?? "",
          );
          setSelectedModeId(defaultProv.defaultModeId ?? "");
        }
        if (data.profiles[0]) {
          setSelectedProfileId(data.profiles[0].id);
        }
      }
      setRestoredFromLast(false);
      setFallbackNotice(false);
      queryClient.removeQueries({ queryKey: ["paseo-ref-fork", "inspect"] });
      toast.show(t("resetDefaultsToast"), { variant: "info" });
    },
    onError: (error) => {
      toast.error(error instanceof Error ? error.message : String(error));
    },
  });

  const handleQuickLanguageSwitch = (next: "en" | "zh-CN") => {
    void setLanguage(next).then((ok) => {
      if (!ok) {
        toast.error(t("saveSettingsFailed"));
      }
    });
  };

  const colors = theme.colors;
  const compact = layout.compact;
  const pad = compact ? 12 : 20;

  if (!agentId) {
    return (
      <View
        style={{
          flex: 1,
          backgroundColor: colors.surface0,
          padding: pad,
          justifyContent: "center",
          alignItems: "center",
          gap: 10,
        }}
      >
        <Icon name="GitFork" size={28} color={colors.foregroundMuted} />
        <Text style={{ color: colors.foreground, fontSize: 16, fontWeight: "600" }}>
          Reference Fork
        </Text>
        <Text
          style={{
            color: colors.foregroundMuted,
            fontSize: 13,
            textAlign: "center",
            maxWidth: 360,
          }}
        >
          {t("emptyHint")}
        </Text>
      </View>
    );
  }

  if (isAutoRun) {
    return (
      <View
        style={{
          flex: 1,
          backgroundColor: colors.surface0,
          padding: pad,
          justifyContent: "center",
          alignItems: "center",
          gap: 12,
        }}
      >
        {autoRunFailed ? (
          <>
            <Icon name="GitFork" size={26} color={colors.statusDanger} />
            <Text style={{ color: colors.statusDanger, fontSize: 15, fontWeight: "600" }}>
              {t("autoRunFailedTitle")}
            </Text>
            <Text
              style={{
                color: colors.foregroundMuted,
                fontSize: 13,
                textAlign: "center",
                maxWidth: 420,
              }}
            >
              {autoRunFailed}
            </Text>
          </>
        ) : (
          <>
            <Loading />
            <Text style={{ color: colors.foregroundMuted, fontSize: 13 }}>
              {t("autoRunLoading")}
            </Text>
          </>
        )}
      </View>
    );
  }

  if (inspectQuery.isLoading) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.surface0 }}>
        <Loading />
      </View>
    );
  }

  if (inspectQuery.isError || !inspectQuery.data) {
    return (
      <View
        style={{
          flex: 1,
          backgroundColor: colors.surface0,
          padding: pad,
          justifyContent: "center",
          gap: 12,
        }}
      >
        <Text style={{ color: colors.statusDanger, fontSize: 15, fontWeight: "600" }}>
          {t("loadErrorTitle")}
        </Text>
        <Text style={{ color: colors.foregroundMuted, fontSize: 13 }}>
          {inspectQuery.error instanceof Error
            ? inspectQuery.error.message
            : t("loadErrorFallback")}
        </Text>
        <Pressable
          accessibilityRole="button"
          onPress={() => void inspectQuery.refetch()}
          style={{
            alignSelf: "flex-start",
            paddingHorizontal: 14,
            paddingVertical: 10,
            borderRadius: 8,
            backgroundColor: colors.surface2,
            borderWidth: 1,
            borderColor: colors.border,
          }}
        >
          <Text style={{ color: colors.foreground, fontSize: 13, fontWeight: "500" }}>
            {t("retry")}
          </Text>
        </Pressable>
      </View>
    );
  }

  const data = inspectQuery.data;
  const totalTurns = data.turns.length;
  const effectiveTurn = selectedTurnIndex ?? totalTurns;
  const isMidConversationCutoff = totalTurns > 0 && effectiveTurn < totalTurns;
  const sourceProviderDisplay = data.model ? `${data.provider}/${data.model}` : data.provider;
  const sourceCwdShort = pathBasename(data.cwd);

  // Build concise, mobile-friendly summary labels for the 4 configuration rows.
  const turnSummaryValue =
    totalTurns === 0
      ? t("summaryTurnNone")
      : isMidConversationCutoff
        ? t("summaryTurnMid", { turn: effectiveTurn, total: totalTurns })
        : t("summaryTurnLatest", { turn: effectiveTurn, total: totalTurns });

  const sourceThinkingLabel = resolveThinkingLabel(
    sourceThinkingOptions,
    data.thinkingOptionId,
  );
  const activeProfileDefaultThinkingLabel = resolveThinkingLabel(
    activeProfileThinkingOptions,
    activeProfileObj?.thinkingOptionId,
  );

  const targetSummaryValue = (() => {
    if (targetKind === "profile" && activeProfileObj) {
      const effectiveThinking = selectedThinkingOptionId || activeProfileObj.thinkingOptionId || "";
      const thinkingLabel = resolveThinkingLabel(activeProfileThinkingOptions, effectiveThinking);
      const base = t("summaryTargetProfile", { name: activeProfileObj.name });
      return thinkingLabel ? `${base} · ${thinkingLabel}` : base;
    }
    if (targetKind === "provider" && selectedProvider) {
      const modelLabel = activeModelObj?.label || selectedModel;
      const provLabel = activeProviderObj?.label || selectedProvider;
      const thinkingLabel = resolveThinkingLabel(
        activeModelThinkingOptions,
        selectedThinkingOptionId,
      );
      return [provLabel, modelLabel, thinkingLabel].filter(Boolean).join(" · ");
    }
    const effectiveThinking = selectedThinkingOptionId || data.thinkingOptionId || "";
    const thinkingLabel = resolveThinkingLabel(sourceThinkingOptions, effectiveThinking);
    const base = t("summaryTargetSame", { provider: sourceProviderDisplay });
    return thinkingLabel ? `${base} · ${thinkingLabel}` : base;
  })();

  const workspaceSummaryValue = (() => {
    if (workspaceMode === "existing") {
      return activeWorkspaceObj
        ? t("summaryWorkspaceExisting", { name: activeWorkspaceObj.name })
        : t("summaryWorkspaceExistingUnset");
    }
    if (workspaceMode === "local") {
      const trimmed = localWorkspaceCwd.trim();
      return trimmed
        ? t("summaryWorkspaceLocal", { name: pathBasename(trimmed) })
        : t("summaryWorkspaceLocalUnset");
    }
    if (workspaceMode === "worktree") {
      const branch = worktreeBranchName.trim();
      return branch
        ? t("summaryWorkspaceWorktreeBranch", { branch })
        : t("summaryWorkspaceWorktree");
    }
    return t("summaryWorkspaceSame");
  })();

  const contextShortLabel =
    contextMode === "focused"
      ? t("summaryContextFocused")
      : contextMode === "recent"
        ? t("summaryContextRecent")
        : t("summaryContextFull");
  const memoryShortLabel =
    memoryAccessMode === "file-only" ? t("summaryMemoryFileOnly") : t("summaryMemoryTool");
  const behaviorSummaryValue = [
    contextShortLabel,
    memoryShortLabel,
    ...(customTitle.trim() ? [t("summaryCustomTitleTag")] : []),
  ].join(" · ");

  const primaryButtonLabel = createMutation.isPending
    ? t("submitCreatingShort")
    : intent === "standby"
      ? totalTurns > 0
        ? t("submitStandbyButton", { turn: effectiveTurn })
        : t("submitStandbyNoTurn")
      : totalTurns > 0
        ? t("submitSendButton", { turn: effectiveTurn })
        : t("submitSendNoTurn");

  const chipStyle = (active: boolean) => ({
    paddingHorizontal: 13,
    paddingVertical: 9,
    minHeight: 38,
    justifyContent: "center" as const,
    borderRadius: 9,
    borderWidth: 1,
    borderColor: active ? colors.accent : colors.border,
    backgroundColor: active ? colors.accent : colors.surface1,
  });

  const chipTextStyle = (active: boolean) => ({
    color: active ? colors.accentForeground : colors.foreground,
    fontSize: 13,
    fontWeight: active ? ("600" as const) : ("500" as const),
  });

  const cardStyle = {
    backgroundColor: colors.surface1,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    padding: compact ? 12 : 16,
    gap: 10,
  };

  const modalDoneButton = (
    <Pressable
      accessibilityRole="button"
      onPress={() => setActiveModal(null)}
      style={({ pressed }) => ({
        backgroundColor: colors.accent,
        opacity: pressed ? 0.85 : 1,
        borderRadius: 10,
        minHeight: 44,
        paddingVertical: 11,
        paddingHorizontal: 16,
        alignItems: "center",
        justifyContent: "center",
        marginTop: 6,
      })}
    >
      <Text style={{ color: colors.accentForeground, fontSize: 14, fontWeight: "600" }}>
        {t("modalDoneButton")}
      </Text>
    </Pressable>
  );

  const summaryItems: Array<{
    key: Exclude<ActiveModal, null>;
    icon: string;
    label: string;
    value: string;
    accentColor?: string;
    highlightBorder?: boolean;
  }> = [
    {
      key: "turns",
      icon: "History",
      label: t("summaryRowTurn"),
      value: turnSummaryValue,
      accentColor: isMidConversationCutoff ? colors.statusWarning : undefined,
      highlightBorder: isMidConversationCutoff,
    },
    {
      key: "target",
      icon: "Sparkles",
      label: t("summaryRowTarget"),
      value: targetSummaryValue,
    },
    {
      key: "workspace",
      icon: "FolderGit2",
      label: t("summaryRowWorkspace"),
      value: workspaceSummaryValue,
    },
    {
      key: "behavior",
      icon: "SlidersHorizontal",
      label: t("summaryRowBehavior"),
      value: behaviorSummaryValue,
    },
  ];

  return (
    <View style={{ flex: 1, backgroundColor: colors.surface0 }}>
      <ScrollView
        keyboardShouldPersistTaps="handled"
        style={{ flex: 1 }}
        contentContainerStyle={{
          padding: pad,
          gap: 12,
          maxWidth: 780,
          width: "100%",
          alignSelf: "center",
          paddingBottom: 32,
        }}
      >
        {/* 1. Compact Source Header + Quick EN / 中文 Language Switch */}
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: 8,
            paddingHorizontal: 2,
          }}
        >
          <Icon name="GitFork" size={16} color={colors.accent} />
          <View style={{ flex: 1, gap: 1 }}>
            <Text
              style={{ color: colors.foreground, fontSize: 14, fontWeight: "600" }}
              numberOfLines={1}
            >
              {data.title}
            </Text>
            <Text
              style={{ color: colors.foregroundMuted, fontSize: 11 }}
              numberOfLines={1}
            >
              {sourceProviderDisplay} · {sourceCwdShort}
            </Text>
          </View>
          <View
            style={{
              flexDirection: "row",
              borderRadius: 7,
              borderWidth: 1,
              borderColor: colors.border,
              backgroundColor: colors.surface1,
              overflow: "hidden",
            }}
          >
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Switch language to English"
              onPress={() => handleQuickLanguageSwitch("en")}
              style={{
                paddingHorizontal: 9,
                paddingVertical: 6,
                backgroundColor: lang === "en" ? colors.surface2 : "transparent",
              }}
            >
              <Text
                style={{
                  color: lang === "en" ? colors.accent : colors.foregroundMuted,
                  fontSize: 11,
                  fontWeight: lang === "en" ? "600" : "500",
                }}
              >
                EN
              </Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="切换语言为中文"
              onPress={() => handleQuickLanguageSwitch("zh-CN")}
              style={{
                paddingHorizontal: 9,
                paddingVertical: 6,
                borderLeftWidth: 1,
                borderLeftColor: colors.border,
                backgroundColor: lang === "zh-CN" ? colors.surface2 : "transparent",
              }}
            >
              <Text
                style={{
                  color: lang === "zh-CN" ? colors.accent : colors.foregroundMuted,
                  fontSize: 11,
                  fontWeight: lang === "zh-CN" ? "600" : "500",
                }}
              >
                中文
              </Text>
            </Pressable>
          </View>
        </View>

        {/* 2. Primary Action Card (TOP of screen: Instruction input + Intent toggle + Send button) */}
        <View style={cardStyle}>
          <TextInput
            value={instruction}
            onChangeText={setInstruction}
            multiline
            placeholder={
              intent === "standby"
                ? t("instructionPlaceholderStandby")
                : t("instructionPlaceholder")
            }
            placeholderTextColor={colors.foregroundMuted}
            style={{
              color: colors.foreground,
              backgroundColor: colors.surface0,
              borderWidth: 1,
              borderColor: colors.border,
              borderRadius: 10,
              paddingHorizontal: 12,
              paddingVertical: 10,
              minHeight: compact ? 96 : 110,
              fontSize: compact ? 15 : 14,
              textAlignVertical: "top",
            }}
          />

          {customTitle.trim().length > 0 && (
            <Pressable
              accessibilityRole="button"
              onPress={() => setActiveModal("behavior")}
              style={{
                flexDirection: "row",
                alignItems: "center",
                gap: 6,
                alignSelf: "flex-start",
                paddingHorizontal: 8,
                paddingVertical: 4,
                borderRadius: 6,
                backgroundColor: colors.surface2,
              }}
            >
              <Icon name="SlidersHorizontal" size={12} color={colors.foregroundMuted} />
              <Text
                style={{ color: colors.foregroundMuted, fontSize: 12 }}
                numberOfLines={1}
              >
                {t("customTitleBadge", { title: customTitle.trim() })}
              </Text>
            </Pressable>
          )}

          {/* Action Row: Quick Continue/Standby toggle + Primary Submit button right below input */}
          <View style={{ flexDirection: "row", alignItems: "stretch", gap: 8 }}>
            <Pressable
              accessibilityRole="button"
              onPress={() => setIntent((prev) => (prev === "continue" ? "standby" : "continue"))}
              style={({ pressed }) => ({
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "center",
                gap: 6,
                minHeight: 46,
                paddingHorizontal: compact ? 11 : 14,
                borderRadius: 10,
                borderWidth: 1,
                borderColor: intent === "standby" ? colors.accent : colors.border,
                backgroundColor:
                  pressed || intent === "standby" ? colors.surface2 : colors.surface0,
              })}
            >
              <Icon
                name={intent === "standby" ? "Moon" : "Send"}
                size={15}
                color={intent === "standby" ? colors.accent : colors.foreground}
              />
              <Text
                style={{
                  color: intent === "standby" ? colors.accent : colors.foreground,
                  fontSize: 13,
                  fontWeight: "600",
                }}
              >
                {intent === "standby" ? t("intentQuickStandby") : t("intentQuickContinue")}
              </Text>
            </Pressable>

            <Pressable
              accessibilityRole="button"
              disabled={createMutation.isPending}
              onPress={() => createMutation.mutate()}
              style={({ pressed }) => ({
                flex: 1,
                backgroundColor: colors.accent,
                opacity: createMutation.isPending ? 0.65 : pressed ? 0.88 : 1,
                borderRadius: 10,
                minHeight: 46,
                paddingVertical: 11,
                paddingHorizontal: 14,
                flexDirection: "row",
                justifyContent: "center",
                alignItems: "center",
                gap: 7,
              })}
            >
              <Icon name="GitFork" size={16} color={colors.accentForeground} />
              <Text
                style={{ color: colors.accentForeground, fontSize: 14, fontWeight: "600" }}
                numberOfLines={1}
              >
                {primaryButtonLabel}
              </Text>
            </Pressable>
          </View>

          {isMidConversationCutoff && (
            <Pressable
              accessibilityRole="button"
              onPress={() => setActiveModal("turns")}
              style={{
                flexDirection: "row",
                alignItems: "center",
                gap: 6,
                backgroundColor: colors.surface2,
                borderLeftWidth: 3,
                borderLeftColor: colors.statusWarning,
                borderRadius: 6,
                paddingHorizontal: 10,
                paddingVertical: 7,
              }}
            >
              <Text
                style={{
                  color: colors.statusWarning,
                  fontSize: 12,
                  fontWeight: "600",
                  flex: 1,
                }}
                numberOfLines={1}
              >
                {t("midCutoffCompactHint", { turn: effectiveTurn, total: totalTurns })}
              </Text>
              <Icon name="ChevronRight" size={14} color={colors.statusWarning} />
            </Pressable>
          )}
        </View>

        {/* 3. Remembered Configuration Summary (tap any row to open its focused Modal) */}
        <View style={cardStyle}>
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 8,
            }}
          >
            <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flex: 1 }}>
              <Text style={{ color: colors.foreground, fontSize: 13, fontWeight: "600" }}>
                {t("configSummaryHeader")}
              </Text>
              <View
                style={{
                  paddingHorizontal: 7,
                  paddingVertical: 2,
                  borderRadius: 999,
                  backgroundColor: colors.surface2,
                  borderWidth: 1,
                  borderColor: colors.border,
                }}
              >
                <Text
                  style={{
                    color: restoredFromLast ? colors.accent : colors.foregroundMuted,
                    fontSize: 11,
                    fontWeight: "500",
                  }}
                >
                  {restoredFromLast ? t("configSourceLastUsed") : t("configSourceDefaults")}
                </Text>
              </View>
            </View>

            <Pressable
              accessibilityRole="button"
              disabled={resetMutation.isPending}
              onPress={() => resetMutation.mutate()}
              style={({ pressed }) => ({
                flexDirection: "row",
                alignItems: "center",
                gap: 4,
                paddingHorizontal: 9,
                paddingVertical: 5,
                borderRadius: 7,
                backgroundColor: pressed ? colors.surface2 : colors.surface0,
                borderWidth: 1,
                borderColor: colors.border,
                opacity: resetMutation.isPending ? 0.6 : 1,
              })}
            >
              <Icon name="RotateCcw" size={12} color={colors.foregroundMuted} />
              <Text style={{ color: colors.foregroundMuted, fontSize: 12, fontWeight: "500" }}>
                {t("resetDefaultsButton")}
              </Text>
            </Pressable>
          </View>

          {fallbackNotice && (
            <Text style={{ color: colors.foregroundMuted, fontSize: 11 }}>
              {t("fallbackRestoredNotice")}
            </Text>
          )}

          <View
            style={
              compact
                ? { gap: 8 }
                : { flexDirection: "row", flexWrap: "wrap", gap: 8 }
            }
          >
            {summaryItems.map((row) => (
              <Pressable
                key={row.key}
                accessibilityRole="button"
                onPress={() => setActiveModal(row.key)}
                style={({ pressed }) => ({
                  ...(compact ? {} : { width: "48.8%" as const, flexGrow: 1 }),
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 10,
                  minHeight: 46,
                  paddingHorizontal: 11,
                  paddingVertical: 9,
                  borderRadius: 10,
                  backgroundColor: pressed ? colors.surface2 : colors.surface0,
                  borderWidth: 1,
                  borderColor: row.highlightBorder ? colors.statusWarning : colors.border,
                })}
              >
                <Icon
                  name={row.icon}
                  size={16}
                  color={row.accentColor ?? colors.foregroundMuted}
                />
                <View style={{ flex: 1, gap: 1 }}>
                  <Text style={{ color: colors.foregroundMuted, fontSize: 11 }}>
                    {row.label}
                  </Text>
                  <Text
                    style={{
                      color: row.accentColor ?? colors.foreground,
                      fontSize: 13,
                      fontWeight: "600",
                    }}
                    numberOfLines={1}
                  >
                    {row.value}
                  </Text>
                </View>
                <Icon name="ChevronRight" size={15} color={colors.foregroundMuted} />
              </Pressable>
            ))}
          </View>
        </View>
      </ScrollView>

      {/* Modal 1: Turn Cutoff Picker */}
      <Modal
        title={t("modalTurnsTitle")}
        icon={<Icon name="History" size={16} color={colors.accent} />}
        open={activeModal === "turns"}
        onOpenChange={(open) => {
          if (!open) setActiveModal(null);
        }}
      >
        <Modal.Content>
          <View style={{ gap: 10 }}>
            <View
              style={{
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 8,
              }}
            >
              <Text style={{ color: colors.foregroundMuted, fontSize: 12, flex: 1 }}>
                {totalTurns > 0
                  ? t("latestCutoffHint", { turn: effectiveTurn })
                  : t("noTurnsHint")}
              </Text>
              <Pressable
                accessibilityRole="button"
                onPress={() => setTurnOrderNewestFirst((v) => !v)}
                style={{
                  paddingHorizontal: 10,
                  paddingVertical: 6,
                  borderRadius: 7,
                  backgroundColor: colors.surface2,
                  borderWidth: 1,
                  borderColor: colors.border,
                }}
              >
                <Text style={{ color: colors.foreground, fontSize: 12, fontWeight: "500" }}>
                  {turnOrderNewestFirst ? t("orderNewestFirst") : t("orderOldestFirst")}
                </Text>
              </Pressable>
            </View>

            {isMidConversationCutoff && (
              <View
                style={{
                  backgroundColor: colors.surface2,
                  borderLeftWidth: 3,
                  borderLeftColor: colors.statusWarning,
                  borderRadius: 6,
                  padding: 10,
                  gap: 3,
                }}
              >
                <Text style={{ color: colors.statusWarning, fontSize: 12, fontWeight: "600" }}>
                  {t("midCutoffTitle", { turn: effectiveTurn, total: totalTurns })}
                </Text>
                <Text style={{ color: colors.foregroundMuted, fontSize: 12 }}>
                  {t("midCutoffHint", { turn: effectiveTurn })}
                </Text>
              </View>
            )}

            {totalTurns > 4 && (
              <TextInput
                value={turnQuery}
                onChangeText={setTurnQuery}
                placeholder={t("searchTurnsPlaceholder")}
                placeholderTextColor={colors.foregroundMuted}
                style={{
                  color: colors.foreground,
                  backgroundColor: colors.surface0,
                  borderWidth: 1,
                  borderColor: colors.border,
                  borderRadius: 9,
                  paddingHorizontal: 12,
                  paddingVertical: 9,
                  fontSize: 14,
                }}
              />
            )}

            {totalTurns > 0 && (
              <View style={{ gap: 6 }}>
                {filteredTurns.map((turn) => {
                  const selected = effectiveTurn === turn.turnIndex;
                  return (
                    <Pressable
                      key={turn.turnIndex}
                      accessibilityRole="button"
                      onPress={() => {
                        setSelectedTurnIndex(turn.turnIndex);
                        setActiveModal(null);
                      }}
                      style={({ pressed }) => ({
                        padding: 11,
                        borderRadius: 9,
                        backgroundColor:
                          selected || pressed ? colors.surface2 : colors.surface1,
                        borderWidth: 1,
                        borderColor: selected ? colors.accent : colors.border,
                        gap: 4,
                      })}
                    >
                      <View
                        style={{
                          flexDirection: "row",
                          alignItems: "center",
                          justifyContent: "space-between",
                          gap: 8,
                        }}
                      >
                        <Text
                          style={{
                            color: selected ? colors.accent : colors.foreground,
                            fontSize: 13,
                            fontWeight: "600",
                          }}
                        >
                          #{turn.turnIndex}
                          {turn.turnIndex === totalTurns ? t("turnLatestSuffix") : ""}
                        </Text>
                        <Text style={{ color: colors.foregroundMuted, fontSize: 11 }}>
                          {turn.toolCount > 0 ? t("turnToolsCount", { count: turn.toolCount }) : ""}
                          {turn.modifiedFiles.length > 0
                            ? t("turnFilesCount", { count: turn.modifiedFiles.length })
                            : ""}
                          {t("turnCharsCount", { chars: formatChars(turn.charCount) })}
                        </Text>
                      </View>
                      <Text
                        style={{ color: colors.foreground, fontSize: 13 }}
                        numberOfLines={2}
                      >
                        {turn.userPreview}
                      </Text>
                      {turn.modifiedFiles.length > 0 && (
                        <Text
                          style={{ color: colors.foregroundMuted, fontSize: 11 }}
                          numberOfLines={1}
                        >
                          {t("turnFilesLabel", { files: turn.modifiedFiles.join(", ") })}
                        </Text>
                      )}
                    </Pressable>
                  );
                })}
                {filteredTurns.length === 0 && (
                  <Text
                    style={{
                      color: colors.foregroundMuted,
                      fontSize: 13,
                      padding: 16,
                      textAlign: "center",
                    }}
                  >
                    {t("noMatchingTurns")}
                  </Text>
                )}
              </View>
            )}
          </View>
        </Modal.Content>
      </Modal>

      {/* Modal 2: Target Agent / Model Picker */}
      <Modal
        title={t("modalTargetTitle")}
        icon={<Icon name="Sparkles" size={16} color={colors.accent} />}
        open={activeModal === "target"}
        onOpenChange={(open) => {
          if (!open) setActiveModal(null);
        }}
      >
        <Modal.Content>
          <View style={{ gap: 12 }}>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  setTargetKind("same");
                  setSelectedThinkingOptionId("");
                }}
                style={chipStyle(targetKind === "same")}
              >
                <Text style={chipTextStyle(targetKind === "same")}>{t("targetSameModel")}</Text>
              </Pressable>
              {data.profiles.length > 0 && (
                <Pressable
                  accessibilityRole="button"
                  onPress={() => {
                    setTargetKind("profile");
                    setSelectedThinkingOptionId("");
                  }}
                  style={chipStyle(targetKind === "profile")}
                >
                  <Text style={chipTextStyle(targetKind === "profile")}>
                    {t("targetProfileCount", { count: data.profiles.length })}
                  </Text>
                </Pressable>
              )}
              {data.providers.length > 0 && (
                <Pressable
                  accessibilityRole="button"
                  onPress={() => {
                    setTargetKind("provider");
                    const matched = matchThinkingOptionId(
                      activeModelThinkingOptions,
                      selectedThinkingOptionId,
                    );
                    setSelectedThinkingOptionId(
                      matched ?? getModelDefaultThinkingId(activeModelObj),
                    );
                  }}
                  style={chipStyle(targetKind === "provider")}
                >
                  <Text style={chipTextStyle(targetKind === "provider")}>
                    {t("targetCustomProvider")}
                  </Text>
                </Pressable>
              )}
            </View>

            {targetKind === "same" && (
              <View style={{ gap: 12 }}>
                <View
                  style={{
                    padding: 12,
                    borderRadius: 9,
                    backgroundColor: colors.surface1,
                    borderWidth: 1,
                    borderColor: colors.border,
                  }}
                >
                  <Text style={{ color: colors.foregroundMuted, fontSize: 13 }}>
                    {t("targetSameHint", { provider: sourceProviderDisplay })}
                  </Text>
                </View>

                {sourceThinkingOptions.length > 0 && (
                  <View style={{ gap: 8 }}>
                    <Text style={{ color: colors.foregroundMuted, fontSize: 12 }}>
                      {t("thinkingHeader")}
                    </Text>
                    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 7 }}>
                      <Pressable
                        accessibilityRole="button"
                        onPress={() => setSelectedThinkingOptionId("")}
                        style={{
                          paddingHorizontal: 11,
                          paddingVertical: 8,
                          minHeight: 36,
                          justifyContent: "center",
                          borderRadius: 8,
                          borderWidth: 1,
                          borderColor:
                            selectedThinkingOptionId === "" ? colors.accent : colors.border,
                          backgroundColor:
                            selectedThinkingOptionId === "" ? colors.surface2 : colors.surface0,
                        }}
                      >
                        <Text
                          style={{
                            color:
                              selectedThinkingOptionId === ""
                                ? colors.accent
                                : colors.foreground,
                            fontSize: 13,
                            fontWeight: selectedThinkingOptionId === "" ? "600" : "400",
                          }}
                        >
                          {sourceThinkingLabel
                            ? t("thinkingKeepSourceWithValue", { value: sourceThinkingLabel })
                            : t("thinkingKeepSource")}
                        </Text>
                      </Pressable>
                      {sourceThinkingOptions.map((opt) => {
                        const active = selectedThinkingOptionId === opt.id;
                        return (
                          <Pressable
                            key={opt.id}
                            accessibilityRole="button"
                            onPress={() => setSelectedThinkingOptionId(opt.id)}
                            style={{
                              paddingHorizontal: 11,
                              paddingVertical: 8,
                              minHeight: 36,
                              justifyContent: "center",
                              borderRadius: 8,
                              borderWidth: 1,
                              borderColor: active ? colors.accent : colors.border,
                              backgroundColor: active ? colors.surface2 : colors.surface0,
                            }}
                          >
                            <Text
                              style={{
                                color: active ? colors.accent : colors.foreground,
                                fontSize: 13,
                                fontWeight: active ? "600" : "400",
                              }}
                            >
                              {opt.label}
                            </Text>
                          </Pressable>
                        );
                      })}
                    </View>
                  </View>
                )}
              </View>
            )}

            {targetKind === "profile" && (
              <View style={{ gap: 12 }}>
                <View style={{ gap: 8 }}>
                  {data.profiles.map((profile: ProfileOption) => {
                    const active = selectedProfileId === profile.id;
                    const profileMetaParts = [
                      profile.model
                        ? `${profile.provider}/${profile.model}`
                        : profile.provider,
                      ...(profile.thinkingOptionId ? [profile.thinkingOptionId] : []),
                    ];
                    return (
                      <Pressable
                        key={profile.id}
                        accessibilityRole="button"
                        onPress={() => {
                          setSelectedProfileId(profile.id);
                          setSelectedThinkingOptionId("");
                        }}
                        style={({ pressed }) => ({
                          padding: 12,
                          borderRadius: 9,
                          borderWidth: 1,
                          borderColor: active ? colors.accent : colors.border,
                          backgroundColor: active || pressed ? colors.surface2 : colors.surface1,
                          gap: 3,
                        })}
                      >
                        <View
                          style={{
                            flexDirection: "row",
                            justifyContent: "space-between",
                            alignItems: "center",
                            gap: 8,
                          }}
                        >
                          <Text
                            style={{
                              color: active ? colors.accent : colors.foreground,
                              fontSize: 14,
                              fontWeight: "600",
                            }}
                          >
                            {profile.name}
                          </Text>
                          <Text style={{ color: colors.foregroundMuted, fontSize: 12 }}>
                            {profileMetaParts.join(" · ")}
                          </Text>
                        </View>
                        {profile.notes && (
                          <Text
                            style={{ color: colors.foregroundMuted, fontSize: 12 }}
                            numberOfLines={2}
                          >
                            {profile.notes}
                          </Text>
                        )}
                      </Pressable>
                    );
                  })}
                </View>

                {activeProfileObj && activeProfileThinkingOptions.length > 0 && (
                  <View style={{ gap: 8 }}>
                    <Text style={{ color: colors.foregroundMuted, fontSize: 12 }}>
                      {t("thinkingHeader")}
                    </Text>
                    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 7 }}>
                      <Pressable
                        accessibilityRole="button"
                        onPress={() => setSelectedThinkingOptionId("")}
                        style={{
                          paddingHorizontal: 11,
                          paddingVertical: 8,
                          minHeight: 36,
                          justifyContent: "center",
                          borderRadius: 8,
                          borderWidth: 1,
                          borderColor:
                            selectedThinkingOptionId === "" ? colors.accent : colors.border,
                          backgroundColor:
                            selectedThinkingOptionId === "" ? colors.surface2 : colors.surface0,
                        }}
                      >
                        <Text
                          style={{
                            color:
                              selectedThinkingOptionId === ""
                                ? colors.accent
                                : colors.foreground,
                            fontSize: 13,
                            fontWeight: selectedThinkingOptionId === "" ? "600" : "400",
                          }}
                        >
                          {activeProfileDefaultThinkingLabel
                            ? t("thinkingProfileDefaultWithValue", {
                                value: activeProfileDefaultThinkingLabel,
                              })
                            : t("thinkingProfileDefault")}
                        </Text>
                      </Pressable>
                      {activeProfileThinkingOptions.map((opt) => {
                        const active = selectedThinkingOptionId === opt.id;
                        return (
                          <Pressable
                            key={opt.id}
                            accessibilityRole="button"
                            onPress={() => setSelectedThinkingOptionId(opt.id)}
                            style={{
                              paddingHorizontal: 11,
                              paddingVertical: 8,
                              minHeight: 36,
                              justifyContent: "center",
                              borderRadius: 8,
                              borderWidth: 1,
                              borderColor: active ? colors.accent : colors.border,
                              backgroundColor: active ? colors.surface2 : colors.surface0,
                            }}
                          >
                            <Text
                              style={{
                                color: active ? colors.accent : colors.foreground,
                                fontSize: 13,
                                fontWeight: active ? "600" : "400",
                              }}
                            >
                              {opt.label}
                            </Text>
                          </Pressable>
                        );
                      })}
                    </View>
                  </View>
                )}
              </View>
            )}

            {targetKind === "provider" && (
              <View style={{ gap: 12 }}>
                <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                  {data.providers.map((prov) => {
                    const active = selectedProvider === prov.provider;
                    return (
                      <Pressable
                        key={prov.provider}
                        accessibilityRole="button"
                        onPress={() => {
                          setSelectedProvider(prov.provider);
                          setModelQuery("");
                          const defModelObj =
                            prov.models.find((m) => m.isDefault) ?? prov.models[0];
                          setSelectedModel(defModelObj?.id ?? "");
                          setSelectedModeId(prov.defaultModeId ?? "");
                          const nextOpts = getModelThinkingOptions(defModelObj);
                          const preserved = matchThinkingOptionId(
                            nextOpts,
                            selectedThinkingOptionId,
                          );
                          setSelectedThinkingOptionId(
                            preserved ?? getModelDefaultThinkingId(defModelObj),
                          );
                        }}
                        style={chipStyle(active)}
                      >
                        <Text style={chipTextStyle(active)}>{prov.label}</Text>
                      </Pressable>
                    );
                  })}
                </View>

                {activeProviderObj && activeProviderObj.models.length > 0 && (
                  <View style={{ gap: 8 }}>
                    <Text style={{ color: colors.foregroundMuted, fontSize: 12 }}>
                      {t("modelsHeader", { count: activeProviderObj.models.length })}
                    </Text>
                    {activeProviderObj.models.length > 16 && (
                      <TextInput
                        value={modelQuery}
                        onChangeText={setModelQuery}
                        placeholder={t("filterModelsPlaceholder")}
                        placeholderTextColor={colors.foregroundMuted}
                        style={{
                          color: colors.foreground,
                          backgroundColor: colors.surface0,
                          borderWidth: 1,
                          borderColor: colors.border,
                          borderRadius: 9,
                          paddingHorizontal: 12,
                          paddingVertical: 9,
                          fontSize: 14,
                        }}
                      />
                    )}
                    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 7 }}>
                      {filteredModels.map((m) => {
                        const active = selectedModel === m.id;
                        return (
                          <Pressable
                            key={m.id}
                            accessibilityRole="button"
                            onPress={() => {
                              setSelectedModel(m.id);
                              const nextOpts = getModelThinkingOptions(m);
                              const preserved = matchThinkingOptionId(
                                nextOpts,
                                selectedThinkingOptionId,
                              );
                              setSelectedThinkingOptionId(
                                preserved ?? getModelDefaultThinkingId(m),
                              );
                            }}
                            style={{
                              paddingHorizontal: 11,
                              paddingVertical: 8,
                              minHeight: 36,
                              justifyContent: "center",
                              borderRadius: 8,
                              borderWidth: 1,
                              borderColor: active ? colors.accent : colors.border,
                              backgroundColor: active ? colors.surface2 : colors.surface0,
                            }}
                          >
                            <Text
                              style={{
                                color: active ? colors.accent : colors.foreground,
                                fontSize: 13,
                                fontWeight: active ? "600" : "400",
                              }}
                            >
                              {m.label}
                            </Text>
                          </Pressable>
                        );
                      })}
                    </View>
                  </View>
                )}

                {activeModelThinkingOptions.length > 0 && (
                  <View style={{ gap: 8 }}>
                    <Text style={{ color: colors.foregroundMuted, fontSize: 12 }}>
                      {t("thinkingHeader")}
                    </Text>
                    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 7 }}>
                      {activeModelThinkingOptions.map((opt) => {
                        const active = selectedThinkingOptionId === opt.id;
                        return (
                          <Pressable
                            key={opt.id}
                            accessibilityRole="button"
                            onPress={() => setSelectedThinkingOptionId(opt.id)}
                            style={{
                              paddingHorizontal: 11,
                              paddingVertical: 8,
                              minHeight: 36,
                              justifyContent: "center",
                              borderRadius: 8,
                              borderWidth: 1,
                              borderColor: active ? colors.accent : colors.border,
                              backgroundColor: active ? colors.surface2 : colors.surface0,
                            }}
                          >
                            <Text
                              style={{
                                color: active ? colors.accent : colors.foreground,
                                fontSize: 13,
                                fontWeight: active ? "600" : "400",
                              }}
                            >
                              {opt.label}
                            </Text>
                          </Pressable>
                        );
                      })}
                    </View>
                  </View>
                )}

                {activeProviderObj && activeProviderObj.modes.length > 0 && (
                  <View style={{ gap: 8 }}>
                    <Text style={{ color: colors.foregroundMuted, fontSize: 12 }}>
                      {t("modesHeader")}
                    </Text>
                    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 7 }}>
                      {activeProviderObj.modes.map((mode) => {
                        const active = selectedModeId === mode.id;
                        return (
                          <Pressable
                            key={mode.id}
                            accessibilityRole="button"
                            onPress={() => setSelectedModeId(mode.id)}
                            style={{
                              paddingHorizontal: 11,
                              paddingVertical: 8,
                              minHeight: 36,
                              justifyContent: "center",
                              borderRadius: 8,
                              borderWidth: 1,
                              borderColor: active ? colors.accent : colors.border,
                              backgroundColor: active ? colors.surface2 : colors.surface0,
                            }}
                          >
                            <Text
                              style={{
                                color: active ? colors.accent : colors.foreground,
                                fontSize: 13,
                                fontWeight: active ? "600" : "400",
                              }}
                            >
                              {mode.label}
                            </Text>
                          </Pressable>
                        );
                      })}
                    </View>
                  </View>
                )}
              </View>
            )}

            {modalDoneButton}
          </View>
        </Modal.Content>
      </Modal>

      {/* Modal 3: Workspace Picker */}
      <Modal
        title={t("modalWorkspaceTitle")}
        icon={<Icon name="FolderGit2" size={16} color={colors.accent} />}
        open={activeModal === "workspace"}
        onOpenChange={(open) => {
          if (!open) setActiveModal(null);
        }}
      >
        <Modal.Content>
          <View style={{ gap: 12 }}>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
              <Pressable
                accessibilityRole="button"
                onPress={() => setWorkspaceMode("same")}
                style={chipStyle(workspaceMode === "same")}
              >
                <Text style={chipTextStyle(workspaceMode === "same")}>{t("workspaceSame")}</Text>
              </Pressable>
              {data.workspaces.length > 0 && (
                <Pressable
                  accessibilityRole="button"
                  onPress={() => setWorkspaceMode("existing")}
                  style={chipStyle(workspaceMode === "existing")}
                >
                  <Text style={chipTextStyle(workspaceMode === "existing")}>
                    {t("workspaceExisting", { count: data.workspaces.length })}
                  </Text>
                </Pressable>
              )}
              <Pressable
                accessibilityRole="button"
                onPress={() => setWorkspaceMode("local")}
                style={chipStyle(workspaceMode === "local")}
              >
                <Text style={chipTextStyle(workspaceMode === "local")}>{t("workspaceLocal")}</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                onPress={() => setWorkspaceMode("worktree")}
                style={chipStyle(workspaceMode === "worktree")}
              >
                <Text style={chipTextStyle(workspaceMode === "worktree")}>
                  {t("workspaceWorktree")}
                </Text>
              </Pressable>
            </View>

            {workspaceMode === "existing" && (
              <View style={{ gap: 8 }}>
                {data.workspaces.length > 5 && (
                  <TextInput
                    value={workspaceQuery}
                    onChangeText={setWorkspaceQuery}
                    placeholder={t("existingWorkspaceSearchPlaceholder")}
                    placeholderTextColor={colors.foregroundMuted}
                    style={{
                      color: colors.foreground,
                      backgroundColor: colors.surface0,
                      borderWidth: 1,
                      borderColor: colors.border,
                      borderRadius: 9,
                      paddingHorizontal: 12,
                      paddingVertical: 9,
                      fontSize: 14,
                    }}
                  />
                )}
                {data.workspaces.length === 0 ? (
                  <Text style={{ color: colors.foregroundMuted, fontSize: 13 }}>
                    {t("existingWorkspaceEmpty")}
                  </Text>
                ) : (
                  <View style={{ gap: 6 }}>
                    {filteredWorkspaces.map((ws) => {
                      const active = selectedWorkspaceId === ws.id;
                      const showProject =
                        ws.projectDisplayName && ws.projectDisplayName !== ws.name;
                      return (
                        <Pressable
                          key={ws.id}
                          accessibilityRole="button"
                          onPress={() => {
                            setSelectedWorkspaceId(ws.id);
                            setActiveModal(null);
                          }}
                          style={({ pressed }) => ({
                            padding: 11,
                            borderRadius: 9,
                            backgroundColor:
                              active || pressed ? colors.surface2 : colors.surface1,
                            borderWidth: 1,
                            borderColor: active ? colors.accent : colors.border,
                            gap: 3,
                          })}
                        >
                          <View
                            style={{
                              flexDirection: "row",
                              alignItems: "center",
                              justifyContent: "space-between",
                              gap: 8,
                            }}
                          >
                            <Text
                              style={{
                                color: active ? colors.accent : colors.foreground,
                                fontSize: 14,
                                fontWeight: "600",
                                flex: 1,
                              }}
                              numberOfLines={1}
                            >
                              {ws.name}
                            </Text>
                            <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                              {showProject && (
                                <Text style={{ color: colors.foregroundMuted, fontSize: 11 }}>
                                  {ws.projectDisplayName}
                                </Text>
                              )}
                              {ws.workspaceKind === "worktree" && (
                                <Text style={{ color: colors.foregroundMuted, fontSize: 11 }}>
                                  [{t("existingWorkspaceWorktreeBadge")}]
                                </Text>
                              )}
                              {ws.isCurrent && (
                                <Text style={{ color: colors.accent, fontSize: 11 }}>
                                  ({t("existingWorkspaceCurrentBadge")})
                                </Text>
                              )}
                            </View>
                          </View>
                          <Text
                            style={{ color: colors.foregroundMuted, fontSize: 12 }}
                            numberOfLines={1}
                          >
                            {ws.directory}
                          </Text>
                        </Pressable>
                      );
                    })}
                    {filteredWorkspaces.length === 0 && (
                      <Text
                        style={{
                          color: colors.foregroundMuted,
                          fontSize: 13,
                          padding: 14,
                          textAlign: "center",
                        }}
                      >
                        {t("existingWorkspaceNoMatch")}
                      </Text>
                    )}
                  </View>
                )}
              </View>
            )}

            {workspaceMode === "local" && (
              <View style={{ gap: 10 }}>
                <Text style={{ color: colors.foregroundMuted, fontSize: 12 }}>
                  {t("localWorkspaceHint")}
                </Text>
                {data.candidateLocalDirs.length > 0 && (
                  <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 7 }}>
                    {data.candidateLocalDirs.map((dirPath) => {
                      const active = localWorkspaceCwd.trim() === dirPath;
                      const shortLabel = pathBasename(dirPath);
                      return (
                        <Pressable
                          key={dirPath}
                          accessibilityRole="button"
                          onPress={() => setLocalWorkspaceCwd(dirPath)}
                          style={{
                            paddingHorizontal: 11,
                            paddingVertical: 8,
                            minHeight: 36,
                            justifyContent: "center",
                            borderRadius: 8,
                            borderWidth: 1,
                            borderColor: active ? colors.accent : colors.border,
                            backgroundColor: active ? colors.surface2 : colors.surface0,
                          }}
                        >
                          <Text
                            style={{
                              color: active ? colors.accent : colors.foreground,
                              fontSize: 13,
                              fontWeight: active ? "600" : "500",
                            }}
                          >
                            {shortLabel}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                )}
                <TextInput
                  value={localWorkspaceCwd}
                  onChangeText={setLocalWorkspaceCwd}
                  placeholder={t("localWorkspacePathPlaceholder")}
                  placeholderTextColor={colors.foregroundMuted}
                  style={{
                    color: colors.foreground,
                    backgroundColor: colors.surface0,
                    borderWidth: 1,
                    borderColor: colors.border,
                    borderRadius: 9,
                    paddingHorizontal: 12,
                    paddingVertical: 10,
                    fontSize: 14,
                  }}
                />
                <TextInput
                  value={localWorkspaceTitle}
                  onChangeText={setLocalWorkspaceTitle}
                  placeholder={t("localWorkspaceTitlePlaceholder")}
                  placeholderTextColor={colors.foregroundMuted}
                  style={{
                    color: colors.foreground,
                    backgroundColor: colors.surface0,
                    borderWidth: 1,
                    borderColor: colors.border,
                    borderRadius: 9,
                    paddingHorizontal: 12,
                    paddingVertical: 10,
                    fontSize: 14,
                  }}
                />
              </View>
            )}

            {workspaceMode === "worktree" && (
              <View style={{ gap: 10 }}>
                {!data.isGitRepo && (
                  <View
                    style={{
                      backgroundColor: colors.surface2,
                      borderLeftWidth: 3,
                      borderLeftColor: colors.statusWarning,
                      borderRadius: 6,
                      padding: 10,
                      gap: 8,
                    }}
                  >
                    <Text style={{ color: colors.statusWarning, fontSize: 12, fontWeight: "600" }}>
                      {t("worktreeNotGitTitle")}
                    </Text>
                    <Text style={{ color: colors.foregroundMuted, fontSize: 12 }}>
                      {data.candidateGitRepos.length > 0
                        ? t("worktreeNotGitWithCandidates", { cwd: data.cwd })
                        : t("worktreeNotGitNoCandidates", { cwd: data.cwd })}
                    </Text>
                    {data.candidateGitRepos.length > 0 && (
                      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 7 }}>
                        {data.candidateGitRepos.map((repoPath) => {
                          const active = worktreeSourceCwd.trim() === repoPath;
                          const shortLabel = pathBasename(repoPath);
                          return (
                            <Pressable
                              key={repoPath}
                              accessibilityRole="button"
                              onPress={() => setWorktreeSourceCwd(repoPath)}
                              style={{
                                paddingHorizontal: 11,
                                paddingVertical: 8,
                                minHeight: 36,
                                justifyContent: "center",
                                borderRadius: 8,
                                borderWidth: 1,
                                borderColor: active ? colors.accent : colors.border,
                                backgroundColor: active ? colors.surface1 : colors.surface0,
                              }}
                            >
                              <Text
                                style={{
                                  color: active ? colors.accent : colors.foreground,
                                  fontSize: 13,
                                  fontWeight: active ? "600" : "500",
                                }}
                              >
                                {shortLabel}
                              </Text>
                            </Pressable>
                          );
                        })}
                      </View>
                    )}
                    <TextInput
                      value={worktreeSourceCwd}
                      onChangeText={setWorktreeSourceCwd}
                      placeholder={t("worktreeRepoPathPlaceholder")}
                      placeholderTextColor={colors.foregroundMuted}
                      style={{
                        color: colors.foreground,
                        backgroundColor: colors.surface0,
                        borderWidth: 1,
                        borderColor: colors.border,
                        borderRadius: 9,
                        paddingHorizontal: 12,
                        paddingVertical: 9,
                        fontSize: 13,
                      }}
                    />
                  </View>
                )}
                <TextInput
                  value={worktreeBranchName}
                  onChangeText={setWorktreeBranchName}
                  placeholder={t("worktreeBranchPlaceholder")}
                  placeholderTextColor={colors.foregroundMuted}
                  style={{
                    color: colors.foreground,
                    backgroundColor: colors.surface0,
                    borderWidth: 1,
                    borderColor: colors.border,
                    borderRadius: 9,
                    paddingHorizontal: 12,
                    paddingVertical: 10,
                    fontSize: 14,
                  }}
                />
                <TextInput
                  value={worktreeBaseBranch}
                  onChangeText={setWorktreeBaseBranch}
                  placeholder={t("worktreeBasePlaceholder")}
                  placeholderTextColor={colors.foregroundMuted}
                  style={{
                    color: colors.foreground,
                    backgroundColor: colors.surface0,
                    borderWidth: 1,
                    borderColor: colors.border,
                    borderRadius: 9,
                    paddingHorizontal: 12,
                    paddingVertical: 10,
                    fontSize: 14,
                  }}
                />
              </View>
            )}

            {workspaceMode !== "existing" && modalDoneButton}
          </View>
        </Modal.Content>
      </Modal>

      {/* Modal 4: Handoff Behavior & Advanced Options */}
      <Modal
        title={t("modalBehaviorTitle")}
        icon={<Icon name="SlidersHorizontal" size={16} color={colors.accent} />}
        open={activeModal === "behavior"}
        onOpenChange={(open) => {
          if (!open) setActiveModal(null);
        }}
      >
        <Modal.Content>
          <View style={{ gap: 14 }}>
            <View style={{ gap: 8 }}>
              <Text style={{ color: colors.foreground, fontSize: 13, fontWeight: "600" }}>
                {t("contextModeLabel")}
              </Text>
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => setContextMode("focused")}
                  style={chipStyle(contextMode === "focused")}
                >
                  <Text style={chipTextStyle(contextMode === "focused")}>
                    {t("contextModeFocused")}
                  </Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => setContextMode("recent")}
                  style={chipStyle(contextMode === "recent")}
                >
                  <Text style={chipTextStyle(contextMode === "recent")}>
                    {t("contextModeRecent")}
                  </Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => setContextMode("full")}
                  style={chipStyle(contextMode === "full")}
                >
                  <Text style={chipTextStyle(contextMode === "full")}>
                    {t("contextModeFull")}
                  </Text>
                </Pressable>
              </View>
              <Text style={{ color: colors.foregroundMuted, fontSize: 12 }}>
                {contextMode === "focused"
                  ? t("contextModeFocusedHint")
                  : contextMode === "recent"
                    ? t("contextModeRecentHint")
                    : t("contextModeFullHint")}
              </Text>
            </View>

            <View style={{ gap: 8 }}>
              <Text style={{ color: colors.foreground, fontSize: 13, fontWeight: "600" }}>
                {t("memoryAccessLabel")}
              </Text>
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => setMemoryAccessMode("tool")}
                  style={chipStyle(memoryAccessMode === "tool")}
                >
                  <Text style={chipTextStyle(memoryAccessMode === "tool")}>
                    {t("memoryAccessTool")}
                  </Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => setMemoryAccessMode("file-only")}
                  style={chipStyle(memoryAccessMode === "file-only")}
                >
                  <Text style={chipTextStyle(memoryAccessMode === "file-only")}>
                    {t("memoryAccessFileOnly")}
                  </Text>
                </Pressable>
              </View>
              <Text style={{ color: colors.foregroundMuted, fontSize: 12 }}>
                {memoryAccessMode === "file-only"
                  ? t("memoryAccessFileOnlyHint")
                  : t("memoryAccessToolHint")}
              </Text>
            </View>

            <View style={{ gap: 8 }}>
              <Text style={{ color: colors.foreground, fontSize: 13, fontWeight: "600" }}>
                {t("intentLabel")}
              </Text>
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => setIntent("continue")}
                  style={chipStyle(intent === "continue")}
                >
                  <Text style={chipTextStyle(intent === "continue")}>{t("intentContinue")}</Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => setIntent("standby")}
                  style={chipStyle(intent === "standby")}
                >
                  <Text style={chipTextStyle(intent === "standby")}>{t("intentStandby")}</Text>
                </Pressable>
              </View>
              <Text style={{ color: colors.foregroundMuted, fontSize: 12 }}>
                {intent === "standby" ? t("intentStandbyHint") : t("intentContinueHint")}
              </Text>
            </View>

            <View style={{ gap: 8 }}>
              <Text style={{ color: colors.foreground, fontSize: 13, fontWeight: "600" }}>
                {t("customTitleSectionLabel")}
              </Text>
              <TextInput
                value={customTitle}
                onChangeText={setCustomTitle}
                placeholder={t("customTitlePlaceholder")}
                placeholderTextColor={colors.foregroundMuted}
                style={{
                  color: colors.foreground,
                  backgroundColor: colors.surface0,
                  borderWidth: 1,
                  borderColor: colors.border,
                  borderRadius: 9,
                  paddingHorizontal: 12,
                  paddingVertical: 10,
                  fontSize: 14,
                }}
              />
            </View>

            {modalDoneButton}
          </View>
        </Modal.Content>
      </Modal>
    </View>
  );
}
