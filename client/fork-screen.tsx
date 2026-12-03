import {
  type PluginScreenProps,
  useRpc,
  useSettings,
} from "@getpaseo/plugin/client";
import {
  Icon,
  Loading,
  ScrollView,
  TextInput,
  useToast,
} from "@getpaseo/plugin/client/ui";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState } from "react";
import { Pressable, Text, View } from "react-native";
import {
  createRefForkRpc,
  inspectTurnsRpc,
  type ProfileOption,
  type ProviderOption,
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
    initialInstruction,
    isAutoRun ? "1" : "0",
  ].join("|");

  const inspectTurns = useRpc(inspectTurnsRpc);
  const createRefFork = useRpc(createRefForkRpc);
  const toast = useToast();
  const { lang, t, setLanguage } = useRefForkI18n();
  const settingsState = useSettings(refForkSettings);
  const settings =
    settingsState.status === "ready" ? settingsState.values : DEFAULT_REF_FORK_SETTINGS;

  const inspectQuery = useQuery({
    queryKey: ["paseo-ref-fork", "inspect", agentId],
    queryFn: () => inspectTurns({ agentId }),
    enabled: agentId.length > 0 && !isAutoRun,
  });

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
  const [initializedKey, setInitializedKey] = useState<string>("");
  const [autoRunFailed, setAutoRunFailed] = useState<string | null>(null);
  const autoRunTriggeredKeyRef = useRef<string>("");

  // Reset per-navigation form inputs when route params change on a reused screen instance.
  useEffect(() => {
    setSelectedTurnIndex(initialCutoffTurnIndex ?? null);
    setInstruction(initialInstruction);
    setCustomTitle("");
    setTurnQuery("");
    setModelQuery("");
    setAutoRunFailed(null);
    setContextMode(initialContextMode ?? settings.defaultContextMode);
    setMemoryAccessMode(initialMemoryAccess ?? settings.memoryAccessMode);
    setWorkspaceMode(settings.defaultWorkspaceMode);
    setSelectedWorkspaceId("");
    setWorkspaceQuery("");
    setLocalWorkspaceCwd("");
    setLocalWorkspaceTitle("");
    setWorktreeSourceCwd("");
    setWorktreeBranchName("");
    setWorktreeBaseBranch("");
    setIntent(initialIntent ?? settings.defaultIntent);
    setTargetKind("same");
    setSelectedProfileId("");
    setSelectedProvider("");
    setSelectedModel("");
    setSelectedModeId("");
    setInitializedKey("");
  }, [paramKey]);

  // Sync defaults once settings arrive before user edits.
  useEffect(() => {
    if (settingsState.status === "ready" && initializedKey !== paramKey) {
      setWorkspaceMode(settingsState.values.defaultWorkspaceMode);
      if (!initialIntent) {
        setIntent(settingsState.values.defaultIntent);
      }
      if (!initialContextMode) {
        setContextMode(settingsState.values.defaultContextMode);
      }
      if (!initialMemoryAccess) {
        setMemoryAccessMode(settingsState.values.memoryAccessMode);
      }
    }
  }, [settingsState, initializedKey, paramKey, initialContextMode, initialMemoryAccess, initialIntent]);

  // Instant `/rfork --go` execution path: respects server settings defaults, @profile, and navigates to the new agent.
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
    initialInstruction,
    createRefFork,
    navigation,
    prepareStandbyComposer,
    toast,
    t,
  ]);

  // Initialize turn cutoff & target selection once inspection payload loads.
  useEffect(() => {
    const data = inspectQuery.data;
    if (!data || initializedKey === paramKey) return;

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
    }

    let resolvedProvider = "";
    const hintForProfile = initialProfileHint || initialProviderHint;

    if (hintForProfile) {
      const matchedProfile = data.profiles.find(
        (p) =>
          p.id.toLowerCase() === hintForProfile.toLowerCase() ||
          p.name.toLowerCase() === hintForProfile.toLowerCase(),
      );
      if (matchedProfile) {
        setTargetKind("profile");
        setSelectedProfileId(matchedProfile.id);
      } else if (initialProviderHint) {
        const [prov, ...modelRest] = initialProviderHint.split("/");
        const matchedProvider = data.providers.find(
          (p) => p.provider.toLowerCase() === (prov ?? "").toLowerCase(),
        );
        if (matchedProvider) {
          resolvedProvider = matchedProvider.provider;
          const requestedModel = modelRest.join("/");
          const fallbackModel =
            matchedProvider.models.find((m) => m.isDefault)?.id ??
            matchedProvider.models[0]?.id ??
            "";
          setTargetKind("provider");
          setSelectedProvider(matchedProvider.provider);
          setSelectedModel(requestedModel || fallbackModel);
          setSelectedModeId(matchedProvider.defaultModeId ?? "");
        }
      }
    } else if (data.profiles.length > 0) {
      setSelectedProfileId(data.profiles[0]!.id);
    }

    if (data.providers.length > 0 && !resolvedProvider) {
      const fallbackProv =
        data.providers.find((p) => p.provider === data.provider) ?? data.providers[0]!;
      setSelectedProvider(fallbackProv.provider);
      const defaultModel =
        fallbackProv.models.find((m) => m.isDefault)?.id ?? fallbackProv.models[0]?.id ?? "";
      setSelectedModel(defaultModel);
      setSelectedModeId(fallbackProv.defaultModeId ?? "");
    }

    if (!data.isGitRepo && data.candidateGitRepos.length > 0) {
      setWorktreeSourceCwd(data.candidateGitRepos[0]!);
    } else {
      setWorktreeSourceCwd("");
    }

    const firstOtherWorkspace =
      data.workspaces.find((ws) => !ws.isCurrent) ?? data.workspaces[0] ?? null;
    setSelectedWorkspaceId(firstOtherWorkspace?.id ?? "");
    setLocalWorkspaceCwd(data.candidateLocalDirs[0] ?? "");

    setInitializedKey(paramKey);
  }, [
    inspectQuery.data,
    initializedKey,
    paramKey,
    initialCutoffSeq,
    initialCutoffTurnIndex,
    initialProfileHint,
    initialProviderHint,
  ]);

  const activeProviderObj: ProviderOption | undefined = useMemo(() => {
    return inspectQuery.data?.providers.find((p) => p.provider === selectedProvider);
  }, [inspectQuery.data?.providers, selectedProvider]);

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
      });
    },
    onSuccess: (result) => {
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

  const handleQuickLanguageSwitch = (next: "en" | "zh-CN") => {
    void setLanguage(next).then((ok) => {
      if (!ok) {
        toast.error(t("saveSettingsFailed"));
      }
    });
  };

  const colors = theme.colors;
  const pad = layout.compact ? 14 : 22;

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
            paddingVertical: 8,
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

  const chipStyle = (active: boolean) => ({
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 8,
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
    padding: layout.compact ? 12 : 16,
    gap: 10,
  };

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: colors.surface0 }}
      contentContainerStyle={{
        padding: pad,
        gap: 16,
        maxWidth: 820,
        width: "100%",
        alignSelf: "center",
        paddingBottom: 40,
      }}
    >
      {/* Source Header + Quick EN / 中文 Language Switch */}
      <View style={cardStyle}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <Icon name="GitFork" size={18} color={colors.accent} />
          <Text
            style={{ color: colors.foreground, fontSize: 16, fontWeight: "600", flex: 1 }}
            numberOfLines={1}
          >
            {data.title}
          </Text>
          <View
            style={{
              flexDirection: "row",
              borderRadius: 7,
              borderWidth: 1,
              borderColor: colors.border,
              backgroundColor: colors.surface0,
              overflow: "hidden",
            }}
          >
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Switch language to English"
              onPress={() => handleQuickLanguageSwitch("en")}
              style={{
                paddingHorizontal: 8,
                paddingVertical: 4,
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
                paddingHorizontal: 8,
                paddingVertical: 4,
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
        <Text style={{ color: colors.foregroundMuted, fontSize: 12 }}>
          {t("sourceModelMeta", { provider: sourceProviderDisplay, total: totalTurns })}
        </Text>
        <Text style={{ color: colors.foregroundMuted, fontSize: 12 }} numberOfLines={1}>
          {t("sourceCwdMeta", { cwd: data.cwd })}
        </Text>
      </View>

      {/* Section 1: Turn Cutoff Picker */}
      <View style={cardStyle}>
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 8,
          }}
        >
          <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
            <Icon name="History" size={16} color={colors.foreground} />
            <Text style={{ color: colors.foreground, fontSize: 14, fontWeight: "600" }}>
              {t("sectionTurnsTitle")}
            </Text>
          </View>
          <Pressable
            accessibilityRole="button"
            onPress={() => setTurnOrderNewestFirst((v) => !v)}
            style={{
              paddingHorizontal: 8,
              paddingVertical: 4,
              borderRadius: 6,
              backgroundColor: colors.surface2,
            }}
          >
            <Text style={{ color: colors.foregroundMuted, fontSize: 11 }}>
              {turnOrderNewestFirst ? t("orderNewestFirst") : t("orderOldestFirst")}
            </Text>
          </Pressable>
        </View>

        {isMidConversationCutoff ? (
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
        ) : (
          <Text style={{ color: colors.foregroundMuted, fontSize: 12 }}>
            {totalTurns > 0 ? t("latestCutoffHint", { turn: effectiveTurn }) : t("noTurnsHint")}
          </Text>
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
              borderRadius: 8,
              paddingHorizontal: 10,
              paddingVertical: 7,
              fontSize: 13,
            }}
          />
        )}

        {totalTurns > 0 && (
          <View style={{ maxHeight: 240 }}>
            <ScrollView
              nestedScrollEnabled
              style={{ borderRadius: 8, borderWidth: 1, borderColor: colors.border }}
              contentContainerStyle={{ padding: 4, gap: 4 }}
            >
              {filteredTurns.map((turn) => {
                const selected = effectiveTurn === turn.turnIndex;
                return (
                  <Pressable
                    key={turn.turnIndex}
                    accessibilityRole="button"
                    onPress={() => setSelectedTurnIndex(turn.turnIndex)}
                    style={{
                      padding: 9,
                      borderRadius: 7,
                      backgroundColor: selected ? colors.surface2 : colors.surface0,
                      borderWidth: 1,
                      borderColor: selected ? colors.accent : "transparent",
                      gap: 3,
                    }}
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
                          fontSize: 12,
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
                      style={{ color: colors.foreground, fontSize: 12 }}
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
                    fontSize: 12,
                    padding: 12,
                    textAlign: "center",
                  }}
                >
                  {t("noMatchingTurns")}
                </Text>
              )}
            </ScrollView>
          </View>
        )}
      </View>

      {/* Section 2: Target Agent / Model Picker */}
      <View style={cardStyle}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
          <Icon name="Sparkles" size={16} color={colors.foreground} />
          <Text style={{ color: colors.foreground, fontSize: 14, fontWeight: "600" }}>
            {t("sectionTargetTitle")}
          </Text>
        </View>

        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
          <Pressable
            accessibilityRole="button"
            onPress={() => setTargetKind("same")}
            style={chipStyle(targetKind === "same")}
          >
            <Text style={chipTextStyle(targetKind === "same")}>{t("targetSameModel")}</Text>
          </Pressable>
          {data.profiles.length > 0 && (
            <Pressable
              accessibilityRole="button"
              onPress={() => setTargetKind("profile")}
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
              onPress={() => setTargetKind("provider")}
              style={chipStyle(targetKind === "provider")}
            >
              <Text style={chipTextStyle(targetKind === "provider")}>
                {t("targetCustomProvider")}
              </Text>
            </Pressable>
          )}
        </View>

        {targetKind === "same" && (
          <Text style={{ color: colors.foregroundMuted, fontSize: 12 }}>
            {t("targetSameHint", { provider: sourceProviderDisplay })}
          </Text>
        )}

        {targetKind === "profile" && (
          <View style={{ gap: 6 }}>
            {data.profiles.map((profile: ProfileOption) => {
              const active = selectedProfileId === profile.id;
              return (
                <Pressable
                  key={profile.id}
                  accessibilityRole="button"
                  onPress={() => setSelectedProfileId(profile.id)}
                  style={{
                    padding: 10,
                    borderRadius: 8,
                    borderWidth: 1,
                    borderColor: active ? colors.accent : colors.border,
                    backgroundColor: active ? colors.surface2 : colors.surface0,
                    gap: 2,
                  }}
                >
                  <View
                    style={{
                      flexDirection: "row",
                      justifyContent: "space-between",
                      alignItems: "center",
                    }}
                  >
                    <Text style={{ color: colors.foreground, fontSize: 13, fontWeight: "600" }}>
                      {profile.name}
                    </Text>
                    <Text style={{ color: colors.foregroundMuted, fontSize: 11 }}>
                      {profile.model ? `${profile.provider}/${profile.model}` : profile.provider}
                    </Text>
                  </View>
                  {profile.notes && (
                    <Text
                      style={{ color: colors.foregroundMuted, fontSize: 11 }}
                      numberOfLines={2}
                    >
                      {profile.notes}
                    </Text>
                  )}
                </Pressable>
              );
            })}
          </View>
        )}

        {targetKind === "provider" && (
          <View style={{ gap: 10 }}>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
              {data.providers.map((prov) => {
                const active = selectedProvider === prov.provider;
                return (
                  <Pressable
                    key={prov.provider}
                    accessibilityRole="button"
                    onPress={() => {
                      setSelectedProvider(prov.provider);
                      setModelQuery("");
                      const defModel =
                        prov.models.find((m) => m.isDefault)?.id ?? prov.models[0]?.id ?? "";
                      setSelectedModel(defModel);
                      setSelectedModeId(prov.defaultModeId ?? "");
                    }}
                    style={chipStyle(active)}
                  >
                    <Text style={chipTextStyle(active)}>{prov.label}</Text>
                  </Pressable>
                );
              })}
            </View>

            {activeProviderObj && activeProviderObj.models.length > 0 && (
              <View style={{ gap: 6 }}>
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
                      borderRadius: 8,
                      paddingHorizontal: 10,
                      paddingVertical: 6,
                      fontSize: 12,
                    }}
                  />
                )}
                <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
                  {filteredModels.map((m) => {
                    const active = selectedModel === m.id;
                    return (
                      <Pressable
                        key={m.id}
                        accessibilityRole="button"
                        onPress={() => setSelectedModel(m.id)}
                        style={{
                          paddingHorizontal: 10,
                          paddingVertical: 5,
                          borderRadius: 6,
                          borderWidth: 1,
                          borderColor: active ? colors.accent : colors.border,
                          backgroundColor: active ? colors.surface2 : colors.surface0,
                        }}
                      >
                        <Text
                          style={{
                            color: active ? colors.accent : colors.foreground,
                            fontSize: 12,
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

            {activeProviderObj && activeProviderObj.modes.length > 0 && (
              <View style={{ gap: 6 }}>
                <Text style={{ color: colors.foregroundMuted, fontSize: 12 }}>
                  {t("modesHeader")}
                </Text>
                <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
                  {activeProviderObj.modes.map((mode) => {
                    const active = selectedModeId === mode.id;
                    return (
                      <Pressable
                        key={mode.id}
                        accessibilityRole="button"
                        onPress={() => setSelectedModeId(mode.id)}
                        style={{
                          paddingHorizontal: 10,
                          paddingVertical: 5,
                          borderRadius: 6,
                          borderWidth: 1,
                          borderColor: active ? colors.accent : colors.border,
                          backgroundColor: active ? colors.surface2 : colors.surface0,
                        }}
                      >
                        <Text
                          style={{
                            color: active ? colors.accent : colors.foreground,
                            fontSize: 12,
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
      </View>

      {/* Section 3: Workspace & Intent */}
      <View style={cardStyle}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
          <Icon name="FolderGit2" size={16} color={colors.foreground} />
          <Text style={{ color: colors.foreground, fontSize: 14, fontWeight: "600" }}>
            {t("sectionWorkspaceTitle")}
          </Text>
        </View>

        <View style={{ gap: 6 }}>
          <Text style={{ color: colors.foregroundMuted, fontSize: 12 }}>
            {t("workspaceLocationLabel")}
          </Text>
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
        </View>

        {workspaceMode === "existing" && (
          <View style={{ gap: 8, paddingTop: 4 }}>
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
                  borderRadius: 8,
                  paddingHorizontal: 10,
                  paddingVertical: 7,
                  fontSize: 12,
                }}
              />
            )}
            {data.workspaces.length === 0 ? (
              <Text style={{ color: colors.foregroundMuted, fontSize: 12 }}>
                {t("existingWorkspaceEmpty")}
              </Text>
            ) : (
              <View style={{ maxHeight: 220 }}>
                <ScrollView
                  nestedScrollEnabled
                  style={{ borderRadius: 8, borderWidth: 1, borderColor: colors.border }}
                  contentContainerStyle={{ padding: 4, gap: 4 }}
                >
                  {filteredWorkspaces.map((ws) => {
                    const active = selectedWorkspaceId === ws.id;
                    const showProject =
                      ws.projectDisplayName && ws.projectDisplayName !== ws.name;
                    return (
                      <Pressable
                        key={ws.id}
                        accessibilityRole="button"
                        onPress={() => setSelectedWorkspaceId(ws.id)}
                        style={{
                          padding: 9,
                          borderRadius: 7,
                          backgroundColor: active ? colors.surface2 : colors.surface0,
                          borderWidth: 1,
                          borderColor: active ? colors.accent : "transparent",
                          gap: 3,
                        }}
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
                              fontSize: 13,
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
                          style={{ color: colors.foregroundMuted, fontSize: 11 }}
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
                        fontSize: 12,
                        padding: 12,
                        textAlign: "center",
                      }}
                    >
                      {t("existingWorkspaceNoMatch")}
                    </Text>
                  )}
                </ScrollView>
              </View>
            )}
          </View>
        )}

        {workspaceMode === "local" && (
          <View style={{ gap: 8, paddingTop: 4 }}>
            <Text style={{ color: colors.foregroundMuted, fontSize: 12 }}>
              {t("localWorkspaceHint")}
            </Text>
            {data.candidateLocalDirs.length > 0 && (
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
                {data.candidateLocalDirs.map((dirPath) => {
                  const active = localWorkspaceCwd.trim() === dirPath;
                  const shortLabel = dirPath.split("/").filter(Boolean).pop() ?? dirPath;
                  return (
                    <Pressable
                      key={dirPath}
                      accessibilityRole="button"
                      onPress={() => setLocalWorkspaceCwd(dirPath)}
                      style={{
                        paddingHorizontal: 10,
                        paddingVertical: 5,
                        borderRadius: 6,
                        borderWidth: 1,
                        borderColor: active ? colors.accent : colors.border,
                        backgroundColor: active ? colors.surface2 : colors.surface0,
                      }}
                    >
                      <Text
                        style={{
                          color: active ? colors.accent : colors.foreground,
                          fontSize: 12,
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
                borderRadius: 8,
                paddingHorizontal: 10,
                paddingVertical: 8,
                fontSize: 13,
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
                borderRadius: 8,
                paddingHorizontal: 10,
                paddingVertical: 8,
                fontSize: 13,
              }}
            />
          </View>
        )}

        {workspaceMode === "worktree" && (
          <View style={{ gap: 8, paddingTop: 4 }}>
            {!data.isGitRepo && (
              <View
                style={{
                  backgroundColor: colors.surface2,
                  borderLeftWidth: 3,
                  borderLeftColor: colors.statusWarning,
                  borderRadius: 6,
                  padding: 10,
                  gap: 6,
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
                  <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6, paddingTop: 2 }}>
                    {data.candidateGitRepos.map((repoPath) => {
                      const active = worktreeSourceCwd.trim() === repoPath;
                      const shortLabel = repoPath.split("/").filter(Boolean).pop() ?? repoPath;
                      return (
                        <Pressable
                          key={repoPath}
                          accessibilityRole="button"
                          onPress={() => setWorktreeSourceCwd(repoPath)}
                          style={{
                            paddingHorizontal: 10,
                            paddingVertical: 5,
                            borderRadius: 6,
                            borderWidth: 1,
                            borderColor: active ? colors.accent : colors.border,
                            backgroundColor: active ? colors.surface1 : colors.surface0,
                          }}
                        >
                          <Text
                            style={{
                              color: active ? colors.accent : colors.foreground,
                              fontSize: 12,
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
                    borderRadius: 8,
                    paddingHorizontal: 10,
                    paddingVertical: 7,
                    fontSize: 12,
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
                borderRadius: 8,
                paddingHorizontal: 10,
                paddingVertical: 8,
                fontSize: 13,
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
                borderRadius: 8,
                paddingHorizontal: 10,
                paddingVertical: 8,
                fontSize: 13,
              }}
            />
          </View>
        )}

        <View style={{ gap: 6, paddingTop: 4 }}>
          <Text style={{ color: colors.foregroundMuted, fontSize: 12 }}>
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
              <Text style={chipTextStyle(contextMode === "full")}>{t("contextModeFull")}</Text>
            </Pressable>
          </View>
          <Text style={{ color: colors.foregroundMuted, fontSize: 11 }}>
            {contextMode === "focused"
              ? t("contextModeFocusedHint")
              : contextMode === "recent"
                ? t("contextModeRecentHint")
                : t("contextModeFullHint")}
          </Text>
        </View>

        <View style={{ gap: 6, paddingTop: 4 }}>
          <Text style={{ color: colors.foregroundMuted, fontSize: 12 }}>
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
          <Text style={{ color: colors.foregroundMuted, fontSize: 11 }}>
            {memoryAccessMode === "file-only"
              ? t("memoryAccessFileOnlyHint")
              : t("memoryAccessToolHint")}
          </Text>
        </View>

        <View style={{ gap: 6, paddingTop: 4 }}>
          <Text style={{ color: colors.foregroundMuted, fontSize: 12 }}>{t("intentLabel")}</Text>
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
          <Text style={{ color: colors.foregroundMuted, fontSize: 11 }}>
            {intent === "standby" ? t("intentStandbyHint") : t("intentContinueHint")}
          </Text>
        </View>
      </View>

      {/* Section 4: Optional Instruction & Title */}
      <View style={cardStyle}>
        <Text style={{ color: colors.foreground, fontSize: 14, fontWeight: "600" }}>
          {t("sectionInstructionTitle")}
        </Text>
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
            borderRadius: 8,
            paddingHorizontal: 10,
            paddingVertical: 10,
            minHeight: 84,
            fontSize: 13,
            textAlignVertical: "top",
          }}
        />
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
            borderRadius: 8,
            paddingHorizontal: 10,
            paddingVertical: 8,
            fontSize: 13,
          }}
        />
      </View>

      {/* Submit */}
      <Pressable
        accessibilityRole="button"
        disabled={createMutation.isPending}
        onPress={() => createMutation.mutate()}
        style={{
          backgroundColor: colors.accent,
          opacity: createMutation.isPending ? 0.65 : 1,
          borderRadius: 10,
          paddingVertical: 13,
          paddingHorizontal: 18,
          flexDirection: "row",
          justifyContent: "center",
          alignItems: "center",
          gap: 8,
        }}
      >
        <Icon name="GitFork" size={16} color={colors.accentForeground} />
        <Text style={{ color: colors.accentForeground, fontSize: 14, fontWeight: "600" }}>
          {createMutation.isPending
            ? t("submitCreating")
            : t("submitButton", { turn: effectiveTurn })}
        </Text>
      </Pressable>
    </ScrollView>
  );
}
