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
} from "../shared/contracts";
import {
  DEFAULT_REF_FORK_SETTINGS,
  type RefForkContextMode,
  refForkSettings,
} from "../shared/settings";

type TargetKind = "same" | "profile" | "provider";

function parseContextMode(value: string | undefined): RefForkContextMode | undefined {
  if (value === "focused" || value === "recent" || value === "full") return value;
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

export function RefForkScreen({ theme, layout, params, navigation }: PluginScreenProps) {
  const agentId = params.agentId?.trim() ?? "";
  const initialCutoffSeq = parseNonNegativeInt(params.cutoffSeq);
  const initialCutoffTurnIndex = parsePositiveInt(params.cutoffTurnIndex);
  const initialInstruction = params.instruction ?? "";
  const initialProviderHint = params.providerHint?.trim() ?? "";
  const initialProfileHint = params.profileHint?.trim() ?? "";
  const initialContextMode = parseContextMode(params.contextMode);
  const isAutoRun = params.autoRun === "1";

  const paramKey = [
    agentId,
    params.cutoffSeq ?? "",
    params.cutoffTurnIndex ?? "",
    initialProviderHint,
    initialProfileHint,
    initialContextMode ?? "",
    initialInstruction,
    isAutoRun ? "1" : "0",
  ].join("|");

  const inspectTurns = useRpc(inspectTurnsRpc);
  const createRefFork = useRpc(createRefForkRpc);
  const toast = useToast();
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

  const [workspaceMode, setWorkspaceMode] = useState<"same" | "worktree">(
    settings.defaultWorkspaceMode,
  );
  const [worktreeBranchName, setWorktreeBranchName] = useState("");
  const [worktreeBaseBranch, setWorktreeBaseBranch] = useState("");
  const [contextMode, setContextMode] = useState<RefForkContextMode>(
    initialContextMode ?? settings.defaultContextMode,
  );
  const [intent, setIntent] = useState<"continue" | "standby">(settings.defaultIntent);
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
    setWorkspaceMode(settings.defaultWorkspaceMode);
    setIntent(settings.defaultIntent);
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
      setIntent(settingsState.values.defaultIntent);
      if (!initialContextMode) {
        setContextMode(settingsState.values.defaultContextMode);
      }
    }
  }, [settingsState, initializedKey, paramKey, initialContextMode]);

  // Instant `/rfork --go` execution path: respects server settings defaults, @profile, and navigates to the new agent.
  useEffect(() => {
    if (!isAutoRun || !agentId) return;
    if (autoRunTriggeredKeyRef.current === paramKey) return;
    autoRunTriggeredKeyRef.current = paramKey;

    void createRefFork({
      sourceAgentId: agentId,
      ...(initialCutoffTurnIndex !== undefined ? { cutoffTurnIndex: initialCutoffTurnIndex } : {}),
      ...(initialCutoffSeq !== undefined ? { cutoffSeq: initialCutoffSeq } : {}),
      ...(initialProfileHint ? { profileHint: initialProfileHint } : {}),
      ...(initialProviderHint ? { provider: initialProviderHint } : {}),
      ...(initialContextMode ? { contextMode: initialContextMode } : {}),
      ...(initialInstruction.trim() ? { instruction: initialInstruction.trim() } : {}),
    })
      .then((result) => {
        toast.show(
          `已创建 Reference Fork（索引 ${result.cutoffTurnIndex}/${result.totalSourceTurns} 轮）`,
          { variant: "success" },
        );
        if (navigation?.openAgent) {
          navigation.openAgent({ agentId: result.agentId });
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
    initialInstruction,
    createRefFork,
    navigation,
    toast,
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
        const matching = data.turns.filter((t) => t.seqStart <= initialCutoffSeq);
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
          (t) =>
            `#${t.turnIndex}`.includes(q) ||
            t.userPreview.toLowerCase().includes(q) ||
            t.assistantPreview.toLowerCase().includes(q) ||
            t.modifiedFiles.some((f) => f.toLowerCase().includes(q)),
        )
      : turns;
    return turnOrderNewestFirst ? [...matched].reverse() : matched;
  }, [inspectQuery.data?.turns, turnQuery, turnOrderNewestFirst]);

  const createMutation = useMutation({
    mutationFn: async () => {
      const data = inspectQuery.data;
      if (!data) throw new Error("Source session data not loaded.");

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
        ...(workspaceMode === "worktree" && worktreeBranchName.trim()
          ? { worktreeBranchName: worktreeBranchName.trim() }
          : {}),
        ...(workspaceMode === "worktree" && worktreeBaseBranch.trim()
          ? { worktreeBaseBranch: worktreeBaseBranch.trim() }
          : {}),
        contextMode,
        intent,
        ...(instruction.trim() ? { instruction: instruction.trim() } : {}),
        ...(customTitle.trim() ? { title: customTitle.trim() } : {}),
      });
    },
    onSuccess: (result) => {
      toast.show(
        `已创建 Reference Fork（索引 ${result.cutoffTurnIndex}/${result.totalSourceTurns} 轮）`,
        { variant: "success" },
      );
      if (navigation?.openAgent) {
        navigation.openAgent({ agentId: result.agentId });
      }
    },
    onError: (error) => {
      toast.error(error instanceof Error ? error.message : String(error));
    },
  });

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
          请在任意 Agent 会话中通过 /rfork、命令面板 (⌘K / Ctrl+K) 或每轮末尾的 Ref Fork 按钮触发。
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
              快速创建 Reference Fork 失败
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
              正在生成外部记忆快照并启动 Reference Fork 会话…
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
          无法读取源会话历史
        </Text>
        <Text style={{ color: colors.foregroundMuted, fontSize: 13 }}>
          {inspectQuery.error instanceof Error
            ? inspectQuery.error.message
            : "请确认该 Agent 仍然存在且 Daemon 在线。"}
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
          <Text style={{ color: colors.foreground, fontSize: 13, fontWeight: "500" }}>重试</Text>
        </Pressable>
      </View>
    );
  }

  const data = inspectQuery.data;
  const totalTurns = data.turns.length;
  const effectiveTurn = selectedTurnIndex ?? totalTurns;
  const isMidConversationCutoff = totalTurns > 0 && effectiveTurn < totalTurns;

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
      {/* Source Header */}
      <View style={cardStyle}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <Icon name="GitFork" size={18} color={colors.accent} />
          <Text
            style={{ color: colors.foreground, fontSize: 16, fontWeight: "600", flex: 1 }}
            numberOfLines={1}
          >
            {data.title}
          </Text>
        </View>
        <Text style={{ color: colors.foregroundMuted, fontSize: 12 }}>
          来源模型：{data.model ? `${data.provider}/${data.model}` : data.provider} · 共{" "}
          {totalTurns} 轮
        </Text>
        <Text style={{ color: colors.foregroundMuted, fontSize: 12 }} numberOfLines={1}>
          工作目录：{data.cwd}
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
              1. 选择分叉轮次（截断点）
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
              {turnOrderNewestFirst ? "最新在前" : "正序 1→N"}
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
              已选择中间轮次截断：第 #{effectiveTurn} / {totalTurns} 轮
            </Text>
            <Text style={{ color: colors.foregroundMuted, fontSize: 12 }}>
              第 #{effectiveTurn} 轮之后的对话会被隔离出外部记忆；但工作区文件仍反映当前磁盘状态，交接
              Prompt 会自动提醒新 Agent 先核对 git status / git diff。
            </Text>
          </View>
        ) : (
          <Text style={{ color: colors.foregroundMuted, fontSize: 12 }}>
            {totalTurns > 0
              ? `当前选中：最新第 #${effectiveTurn} 轮（索引全部 1–${effectiveTurn} 轮为只读外部记忆）`
              : "当前会话尚无已完成轮次，将仅传递工作区上下文。"}
          </Text>
        )}

        {totalTurns > 4 && (
          <TextInput
            value={turnQuery}
            onChangeText={setTurnQuery}
            placeholder="搜索轮次关键词或修改的文件名…"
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
                        {turn.turnIndex === totalTurns ? " (最新)" : ""}
                      </Text>
                      <Text style={{ color: colors.foregroundMuted, fontSize: 11 }}>
                        {turn.toolCount > 0 ? `${turn.toolCount} 工具 · ` : ""}
                        {turn.modifiedFiles.length > 0
                          ? `改 ${turn.modifiedFiles.length} 文件 · `
                          : ""}
                        ~{formatChars(turn.charCount)} 字符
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
                        文件：{turn.modifiedFiles.join(", ")}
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
                  没有匹配的轮次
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
            2. 选择目标 Agent / 模型
          </Text>
        </View>

        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
          <Pressable
            accessibilityRole="button"
            onPress={() => setTargetKind("same")}
            style={chipStyle(targetKind === "same")}
          >
            <Text style={chipTextStyle(targetKind === "same")}>沿用当前模型</Text>
          </Pressable>
          {data.profiles.length > 0 && (
            <Pressable
              accessibilityRole="button"
              onPress={() => setTargetKind("profile")}
              style={chipStyle(targetKind === "profile")}
            >
              <Text style={chipTextStyle(targetKind === "profile")}>
                Profile ({data.profiles.length})
              </Text>
            </Pressable>
          )}
          {data.providers.length > 0 && (
            <Pressable
              accessibilityRole="button"
              onPress={() => setTargetKind("provider")}
              style={chipStyle(targetKind === "provider")}
            >
              <Text style={chipTextStyle(targetKind === "provider")}>自定义 Provider / 模型</Text>
            </Pressable>
          )}
        </View>

        {targetKind === "same" && (
          <Text style={{ color: colors.foregroundMuted, fontSize: 12 }}>
            将使用 {data.model ? `${data.provider}/${data.model}` : data.provider} 启动全新会话。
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
                  模型（{activeProviderObj.models.length}）
                </Text>
                {activeProviderObj.models.length > 16 && (
                  <TextInput
                    value={modelQuery}
                    onChangeText={setModelQuery}
                    placeholder="过滤模型名称或 ID…"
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
                <Text style={{ color: colors.foregroundMuted, fontSize: 12 }}>权限 / 模式</Text>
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
            3. 工作区隔离与交接行为
          </Text>
        </View>

        <View style={{ gap: 6 }}>
          <Text style={{ color: colors.foregroundMuted, fontSize: 12 }}>工作区位置</Text>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
            <Pressable
              accessibilityRole="button"
              onPress={() => setWorkspaceMode("same")}
              style={chipStyle(workspaceMode === "same")}
            >
              <Text style={chipTextStyle(workspaceMode === "same")}>
                当前 Workspace 开新 Tab
              </Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              onPress={() => setWorkspaceMode("worktree")}
              style={chipStyle(workspaceMode === "worktree")}
            >
              <Text style={chipTextStyle(workspaceMode === "worktree")}>
                新建 Git Worktree（隔离代码）
              </Text>
            </Pressable>
          </View>
        </View>

        {workspaceMode === "worktree" && (
          <View style={{ gap: 8, paddingTop: 4 }}>
            <TextInput
              value={worktreeBranchName}
              onChangeText={setWorktreeBranchName}
              placeholder="新分支名（留空自动生成 rfork/...）"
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
              placeholder="Base 分支/Ref（可选，如 main 或 origin/main）"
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
          <Text style={{ color: colors.foregroundMuted, fontSize: 12 }}>上下文传递模式（对齐 Orca）</Text>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
            <Pressable
              accessibilityRole="button"
              onPress={() => setContextMode("focused")}
              style={chipStyle(contextMode === "focused")}
            >
              <Text style={chipTextStyle(contextMode === "focused")}>
                纯引用（Orca Focused）
              </Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              onPress={() => setContextMode("recent")}
              style={chipStyle(contextMode === "recent")}
            >
              <Text style={chipTextStyle(contextMode === "recent")}>
                附带最新 1 轮全文
              </Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              onPress={() => setContextMode("full")}
              style={chipStyle(contextMode === "full")}
            >
              <Text style={chipTextStyle(contextMode === "full")}>
                先通读外部记忆（Orca Full）
              </Text>
            </Pressable>
          </View>
          <Text style={{ color: colors.foregroundMuted, fontSize: 11 }}>
            {contextMode === "focused"
              ? "最轻量：仅注入短状态提示与外部记忆工具引用，绝不贴整段长历史。"
              : contextMode === "recent"
                ? "在外部记忆工具之外，额外把截断点这 1 轮全文内联到首条 Prompt。"
                : "不贴大段历史，但要求新 Agent 在动手前先用外部记忆工具通读父会话。"}
          </Text>
        </View>

        <View style={{ gap: 6, paddingTop: 4 }}>
          <Text style={{ color: colors.foregroundMuted, fontSize: 12 }}>新会话启动后</Text>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
            <Pressable
              accessibilityRole="button"
              onPress={() => setIntent("continue")}
              style={chipStyle(intent === "continue")}
            >
              <Text style={chipTextStyle(intent === "continue")}>继续执行任务（Orca 默认）</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              onPress={() => setIntent("standby")}
              style={chipStyle(intent === "standby")}
            >
              <Text style={chipTextStyle(intent === "standby")}>仅载入上下文待命</Text>
            </Pressable>
          </View>
        </View>
      </View>

      {/* Section 4: Optional Instruction & Title */}
      <View style={cardStyle}>
        <Text style={{ color: colors.foreground, fontSize: 14, fontWeight: "600" }}>
          4. 本次分叉指令（可选）
        </Text>
        <TextInput
          value={instruction}
          onChangeText={setInstruction}
          multiline
          placeholder="例如：换一个更简单的实现方案；或者留空让新 Agent 自动汇报进度并接续。"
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
          placeholder="自定义新会话标题（可选）"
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
            ? "正在生成外部记忆快照并启动新会话…"
            : `从第 #${effectiveTurn} 轮创建 Reference Fork`}
        </Text>
      </Pressable>
    </ScrollView>
  );
}
