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
import { useMutation, useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { Pressable, Text, View } from "react-native";
import {
  copyTurnRefRpc,
  readSnapshotPreviewRpc,
  type LineageCardData,
  type TurnBarData,
} from "../shared/contracts";
import { useRefForkI18n } from "./i18n";

export function createTurnForkBarRenderer(openScreen: (input: PluginOpenScreenInput) => void) {
  return function TurnForkBarRow({
    agentId,
    item,
    theme,
  }: PluginTimelineItemProps<TurnBarData>) {
    const { lang, t } = useRefForkI18n();
    const copyTurnRef = useRpc(copyTurnRefRpc);
    const toast = useToast();
    const [copied, setCopied] = useState(false);
    const copiedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

    useEffect(() => {
      return () => {
        if (copiedTimerRef.current) {
          clearTimeout(copiedTimerRef.current);
        }
      };
    }, []);

    const copyMutation = useMutation({
      mutationFn: async () => {
        const res = await copyTurnRef({
          agentId,
          cutoffSeq: item.data.cutoffSeq,
          ...(item.data.turnIndex !== undefined ? { cutoffTurnIndex: item.data.turnIndex } : {}),
          locale: lang,
        });
        await copyText(res.text);
        return res;
      },
      onSuccess: (res) => {
        setCopied(true);
        if (copiedTimerRef.current) {
          clearTimeout(copiedTimerRef.current);
        }
        copiedTimerRef.current = setTimeout(() => {
          setCopied(false);
        }, 1800);
        toast.show(
          t("copyRefSuccessToast", {
            turn: res.turnIndex,
            total: res.totalTurns,
          }),
          { variant: "success" },
        );
      },
      onError: (err) => {
        toast.error(
          t("copyRefErrorToast", {
            error: err instanceof Error ? err.message : t("unknownError"),
          }),
        );
      },
    });

    const colors = theme.colors;
    const { cutoffSeq, turnId } = item.data;

    return (
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          gap: 6,
          paddingVertical: 2,
          marginTop: 2,
        }}
      >
        <View style={{ flex: 1, height: 1, backgroundColor: colors.border, opacity: 0.45 }} />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t("copyRefAccessibilityLabel")}
          disabled={copyMutation.isPending}
          onPress={() => copyMutation.mutate()}
          style={({ pressed }) => ({
            flexDirection: "row",
            alignItems: "center",
            gap: 4,
            paddingHorizontal: 8,
            paddingVertical: 3,
            borderRadius: 999,
            borderWidth: 1,
            borderColor: copied ? colors.accent : colors.border,
            backgroundColor: pressed ? colors.surface2 : colors.surface1,
            opacity: copyMutation.isPending ? 0.6 : pressed ? 0.85 : 0.88,
          })}
        >
          <Icon
            name={copied ? "Check" : "Copy"}
            size={12}
            color={copied ? colors.accent : colors.foregroundMuted}
          />
          <Text
            style={{
              color: copied ? colors.accent : colors.foregroundMuted,
              fontSize: 11,
              fontWeight: "500",
            }}
          >
            {copyMutation.isPending
              ? t("copyRefCopying")
              : copied
                ? t("copyRefCopied")
                : t("copyRefLabel")}
          </Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t("turnBarAccessibilityLabel")}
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
            {t("turnBarLabel")}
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
  const { t } = useRefForkI18n();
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
    memoryAccessMode,
    standby,
  } = item.data;

  const isPartial = cutoffTurnIndex > 0 && cutoffTurnIndex < totalSourceTurns;
  const isFileOnly = memoryAccessMode === "file-only";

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
        {t("lineageSummaryBase", { provider: sourceProvider, cutoff: cutoffTurnIndex })}
        {isPartial ? t("lineageSummaryPartial", { total: totalSourceTurns }) : ""}
        {ancestorCount > 1 ? t("lineageSummaryAncestors", { count: ancestorCount }) : ""}
        {isFileOnly ? t("lineageSummaryFileOnly") : ""}
        {standby ? t("lineageSummaryStandby") : ""}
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
            {t("previewParentOutline")}
          </Text>
        </Pressable>

        <Pressable
          accessibilityRole="button"
          onPress={() => {
            void copyText(sourceAgentId)
              .then(() => toast.show(t("copiedParentId"), { variant: "info" }))
              .catch(() => toast.error(t("copyFailed")));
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
          <Text style={{ color: colors.foregroundMuted, fontSize: 12 }}>{t("copyParentId")}</Text>
        </Pressable>
      </View>

      <Modal
        title={t("previewModalTitle", { title: sourceTitle })}
        icon={<Icon name="History" size={16} color={colors.accent} />}
        open={previewOpen}
        onOpenChange={setPreviewOpen}
      >
        <Modal.Content>
          {previewQuery.isLoading ? (
            <Loading />
          ) : previewQuery.isError || !previewQuery.data ? (
            <Text style={{ color: colors.statusDanger, fontSize: 13 }}>
              {t("previewLoadError", {
                error:
                  previewQuery.error instanceof Error
                    ? previewQuery.error.message
                    : t("unknownError"),
              })}
            </Text>
          ) : (
            <View style={{ gap: 8 }}>
              <Text style={{ color: colors.foregroundMuted, fontSize: 12 }}>
                {t(isFileOnly ? "previewModalIntroFileOnly" : "previewModalIntro", {
                  count: previewQuery.data.turns.length,
                  provider: previewQuery.data.sourceProvider,
                })}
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
                      {t("previewTurnMeta", { tools: turn.toolCount, chars: turn.charCount })}
                    </Text>
                  </View>
                  <Text style={{ color: colors.foreground, fontSize: 12 }} numberOfLines={3}>
                    {turn.userPreview}
                  </Text>
                  {turn.modifiedFiles.length > 0 && (
                    <Text style={{ color: colors.foregroundMuted, fontSize: 11 }} numberOfLines={2}>
                      {t("previewModifiedFiles", { files: turn.modifiedFiles.join(", ") })}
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
