import {
  type PluginOpenScreenInput,
  type PluginTimelineItemProps,
  useRpc,
} from "@getpaseo/plugin/client";
import {
  Icon,
  Loading,
  Modal,
  copyText,
  useToast,
} from "@getpaseo/plugin/client/ui";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Pressable, Text, View } from "react-native";
import {
  readSnapshotPreviewRpc,
  type LineageCardData,
  type TurnBarData,
} from "../shared/contracts";

export function createTurnForkBarRenderer(openScreen: (input: PluginOpenScreenInput) => void) {
  return function TurnForkBarRow({
    agentId,
    item,
    theme,
  }: PluginTimelineItemProps<TurnBarData>) {
    const colors = theme.colors;
    const { cutoffSeq, turnId } = item.data;

    return (
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          gap: 8,
          paddingVertical: 2,
          marginTop: 2,
        }}
      >
        <View style={{ flex: 1, height: 1, backgroundColor: colors.border, opacity: 0.45 }} />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="从此轮创建 Reference Fork"
          onPress={() =>
            openScreen({
              screenId: "ref-fork",
              params: {
                agentId,
                cutoffSeq: String(cutoffSeq),
                ...(turnId ? { cutoffTurnId: turnId } : {}),
              },
            })
          }
          style={({ pressed }) => ({
            flexDirection: "row",
            alignItems: "center",
            gap: 4,
            paddingHorizontal: 8,
            paddingVertical: 3,
            borderRadius: 999,
            borderWidth: 1,
            borderColor: colors.border,
            backgroundColor: pressed ? colors.surface2 : colors.surface1,
            opacity: pressed ? 0.85 : 0.88,
          })}
        >
          <Icon name="GitFork" size={12} color={colors.foregroundMuted} />
          <Text style={{ color: colors.foregroundMuted, fontSize: 11, fontWeight: "500" }}>
            Ref Fork
          </Text>
        </Pressable>
      </View>
    );
  };
}

export function ForkLineageCardRow({
  item,
  theme,
  layout,
}: PluginTimelineItemProps<LineageCardData>) {
  const [previewOpen, setPreviewOpen] = useState(false);
  const readPreview = useRpc(readSnapshotPreviewRpc);
  const toast = useToast();

  const previewQuery = useQuery({
    queryKey: ["paseo-ref-fork", "snapshot-preview", item.data.forkId],
    queryFn: () => readPreview({ forkId: item.data.forkId }),
    enabled: previewOpen,
  });

  const colors = theme.colors;
  const {
    sourceAgentId,
    sourceTitle,
    sourceProvider,
    cutoffTurnIndex,
    totalSourceTurns,
    ancestorCount,
  } = item.data;

  const isPartial = cutoffTurnIndex > 0 && cutoffTurnIndex < totalSourceTurns;

  return (
    <View
      style={{
        backgroundColor: colors.surface1,
        borderWidth: 1,
        borderColor: colors.border,
        borderRadius: 10,
        padding: layout.compact ? 10 : 12,
        gap: 6,
      }}
    >
      <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
        <Icon name="GitFork" size={14} color={colors.accent} />
        <Text
          style={{ color: colors.foreground, fontSize: 13, fontWeight: "600", flex: 1 }}
          numberOfLines={1}
        >
          Reference Fork · {sourceTitle}
        </Text>
      </View>

      <Text style={{ color: colors.foregroundMuted, fontSize: 12 }}>
        来源 {sourceProvider} · 已挂载外部记忆 第 1–{cutoffTurnIndex} 轮
        {isPartial ? `（截断于原会话共 ${totalSourceTurns} 轮）` : ""}
        {ancestorCount > 1 ? ` · ${ancestorCount} 代血缘` : ""}
      </Text>

      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, paddingTop: 2 }}>
        <Pressable
          accessibilityRole="button"
          onPress={() => setPreviewOpen(true)}
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: 4,
            paddingHorizontal: 10,
            paddingVertical: 5,
            borderRadius: 6,
            backgroundColor: colors.surface2,
            borderWidth: 1,
            borderColor: colors.border,
          }}
        >
          <Icon name="History" size={12} color={colors.foreground} />
          <Text style={{ color: colors.foreground, fontSize: 12, fontWeight: "500" }}>
            预览父会话目录
          </Text>
        </Pressable>

        <Pressable
          accessibilityRole="button"
          onPress={() => {
            void copyText(sourceAgentId)
              .then(() => toast.show("已复制父会话 Agent ID", { variant: "info" }))
              .catch(() => toast.error("复制失败"));
          }}
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: 4,
            paddingHorizontal: 10,
            paddingVertical: 5,
            borderRadius: 6,
            backgroundColor: colors.surface0,
            borderWidth: 1,
            borderColor: colors.border,
          }}
        >
          <Icon name="Copy" size={12} color={colors.foregroundMuted} />
          <Text style={{ color: colors.foregroundMuted, fontSize: 12 }}>复制父 ID</Text>
        </Pressable>
      </View>

      <Modal
        title={`父会话目录 · ${sourceTitle}`}
        icon={<Icon name="History" size={16} color={colors.accent} />}
        open={previewOpen}
        onOpenChange={setPreviewOpen}
      >
        <Modal.Content>
          {previewQuery.isLoading ? (
            <Loading />
          ) : previewQuery.isError || !previewQuery.data ? (
            <Text style={{ color: colors.statusDanger, fontSize: 13 }}>
              无法读取快照：{previewQuery.error instanceof Error ? previewQuery.error.message : "未知错误"}
            </Text>
          ) : (
            <View style={{ gap: 8 }}>
              <Text style={{ color: colors.foregroundMuted, fontSize: 12 }}>
                共索引 {previewQuery.data.turns.length} 轮（来源：{previewQuery.data.sourceProvider}）。当前
                Agent 可按需调用 list_parent_turns / search_parent_session / read_parent_session 回查。
              </Text>
              {previewQuery.data.turns.map((turn) => (
                <View
                  key={turn.turnIndex}
                  style={{
                    padding: 10,
                    borderRadius: 8,
                    backgroundColor: colors.surface1,
                    borderWidth: 1,
                    borderColor: colors.border,
                    gap: 4,
                  }}
                >
                  <View
                    style={{
                      flexDirection: "row",
                      justifyContent: "space-between",
                      alignItems: "center",
                    }}
                  >
                    <Text style={{ color: colors.accent, fontSize: 12, fontWeight: "600" }}>
                      Turn #{turn.turnIndex}
                    </Text>
                    <Text style={{ color: colors.foregroundMuted, fontSize: 11 }}>
                      {turn.toolCount} 工具 · ~{turn.charCount} 字符
                    </Text>
                  </View>
                  <Text style={{ color: colors.foreground, fontSize: 12 }} numberOfLines={3}>
                    {turn.userPreview}
                  </Text>
                  {turn.modifiedFiles.length > 0 && (
                    <Text style={{ color: colors.foregroundMuted, fontSize: 11 }} numberOfLines={2}>
                      修改文件：{turn.modifiedFiles.join(", ")}
                    </Text>
                  )}
                </View>
              ))}
            </View>
          )}
        </Modal.Content>
      </Modal>
    </View>
  );
}
