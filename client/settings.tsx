import { type PluginSurfaceProps, useSettings } from "@getpaseo/plugin/client";
import {
  Loading,
  ScrollView,
  SettingsCard,
  SettingsSection,
  SettingsSelect,
  SettingsSwitch,
  useToast,
} from "@getpaseo/plugin/client/ui";
import { Text, View } from "react-native";
import { type RefForkSettings, refForkSettings } from "../shared/settings";

export function RefForkSettingsScreen({ theme, layout }: PluginSurfaceProps) {
  const state = useSettings(refForkSettings);
  const toast = useToast();
  const colors = theme.colors;

  if (state.status === "loading") {
    return (
      <View style={{ flex: 1, backgroundColor: colors.surface0 }}>
        <Loading />
      </View>
    );
  }

  if (state.status !== "ready") {
    return (
      <View style={{ flex: 1, backgroundColor: colors.surface0, padding: 20 }}>
        <Text style={{ color: colors.statusDanger, fontSize: 13 }}>
          设置读取失败：{state.error}
        </Text>
      </View>
    );
  }

  const values = state.values;
  const revision = state.revision;

  const update = (patch: Partial<RefForkSettings>) => {
    void state.save({ ...values, ...patch }, revision).then((ok) => {
      if (!ok) {
        toast.error("保存设置失败，请重试");
      }
    });
  };

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: colors.surface0 }}
      contentContainerStyle={{
        padding: layout.compact ? 14 : 24,
        gap: 20,
        maxWidth: 720,
        width: "100%",
        alignSelf: "center",
      }}
    >
      <SettingsSection title="触发与时间线交互">
        <SettingsCard>
          <SettingsSwitch
            label="每轮末尾显示 Ref Fork 触发条"
            hint="每当一轮对话完成时，在末尾附带一个低调的 Ref Fork 按钮，便于从任意一轮直接分叉。"
            value={values.showPerTurnBar}
            disabled={state.saving}
            onValueChange={(showPerTurnBar) => update({ showPerTurnBar })}
          />
        </SettingsCard>
      </SettingsSection>

      <SettingsSection title="分叉默认行为">
        <SettingsCard>
          <SettingsSelect
            label="默认工作区模式"
            hint="同 Workspace 开新 Tab 适合接力；新建 Git Worktree 适合并行探索改代码。"
            value={values.defaultWorkspaceMode}
            disabled={state.saving}
            options={[
              { label: "当前 Workspace 新开 Tab", value: "same" },
              { label: "新建 Git Worktree", value: "worktree" },
            ]}
            onValueChange={(defaultWorkspaceMode) => update({ defaultWorkspaceMode })}
          />
          <SettingsSelect
            label="默认新会话意图"
            hint="选择新 Agent 启动后是自动接续未完成任务，还是先汇报状态并等待指令。"
            value={values.defaultIntent}
            disabled={state.saving}
            options={[
              { label: "继续执行任务（Orca 默认）", value: "continue" },
              { label: "仅载入上下文待命", value: "standby" },
            ]}
            onValueChange={(defaultIntent) => update({ defaultIntent })}
          />
        </SettingsCard>
      </SettingsSection>

      <SettingsSection title="上下文与外部记忆模式">
        <SettingsCard>
          <SettingsSelect
            label="默认上下文模式（对齐 Orca）"
            hint="Focused 模式仅注入短状态提示，不贴大段聊天记录，由新 Agent 按需调用外部记忆工具回查。"
            value={values.defaultContextMode}
            disabled={state.saving}
            options={[
              { label: "纯引用 · 短状态提示（Orca Focused，推荐）", value: "focused" },
              { label: "附带最新 1 轮全文（Recent）", value: "recent" },
              { label: "要求先通读外部记忆（Orca Full）", value: "full" },
            ]}
            onValueChange={(defaultContextMode) => update({ defaultContextMode })}
          />
          <SettingsSelect
            label="最新轮次内联预算（仅 Recent 模式）"
            hint="仅在 Recent 模式下生效，超出预算时优先保留尾部内容。"
            value={String(values.tailCharBudget)}
            disabled={state.saving}
            options={[
              { label: "4,000 字符（紧凑）", value: "4000" },
              { label: "8,000 字符（推荐）", value: "8000" },
              { label: "16,000 字符", value: "16000" },
              { label: "36,000 字符（Orca 上限）", value: "36000" },
            ]}
            onValueChange={(val) => update({ tailCharBudget: Number.parseInt(val, 10) })}
          />
          <SettingsSwitch
            label="同时导出只读 Markdown 转录副本"
            hint="在快照目录额外保存 parent-transcript.md，供不支持插件工具的 Provider 兜底按需读取。"
            value={values.exportTranscriptFile}
            disabled={state.saving}
            onValueChange={(exportTranscriptFile) => update({ exportTranscriptFile })}
          />
        </SettingsCard>
      </SettingsSection>
    </ScrollView>
  );
}
