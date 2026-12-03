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
import { useRefForkI18n } from "./i18n";

export function RefForkSettingsScreen({ theme, layout }: PluginSurfaceProps) {
  const state = useSettings(refForkSettings);
  const { t } = useRefForkI18n();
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
          {t("settingsLoadError", { error: state.error })}
        </Text>
      </View>
    );
  }

  const values = state.values;
  const revision = state.revision;

  const update = (patch: Partial<RefForkSettings>) => {
    void state.save({ ...values, ...patch }, revision).then((ok) => {
      if (!ok) {
        toast.error(t("saveSettingsFailed"));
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
      <SettingsSection title={t("settingsSectionLanguage")}>
        <SettingsCard>
          <SettingsSelect
            label={t("settingsLanguageLabel")}
            hint={t("settingsLanguageHint")}
            value={values.language}
            disabled={state.saving}
            options={[
              { label: t("settingsLanguageAuto"), value: "auto" },
              { label: t("settingsLanguageEn"), value: "en" },
              { label: t("settingsLanguageZh"), value: "zh-CN" },
            ]}
            onValueChange={(language) => update({ language })}
          />
        </SettingsCard>
      </SettingsSection>

      <SettingsSection title={t("settingsSectionTrigger")}>
        <SettingsCard>
          <SettingsSwitch
            label={t("settingsShowTurnBarLabel")}
            hint={t("settingsShowTurnBarHint")}
            value={values.showPerTurnBar}
            disabled={state.saving}
            onValueChange={(showPerTurnBar) => update({ showPerTurnBar })}
          />
          <SettingsSelect
            label={t("settingsCopyRefModeLabel")}
            hint={t("settingsCopyRefModeHint")}
            value={values.copyRefMode}
            disabled={state.saving}
            options={[
              { label: t("settingsCopyRefFullTurn"), value: "full-turn" },
              { label: t("settingsCopyRefCompact"), value: "compact" },
            ]}
            onValueChange={(copyRefMode) => update({ copyRefMode })}
          />
        </SettingsCard>
      </SettingsSection>

      <SettingsSection title={t("settingsSectionBehavior")}>
        <SettingsCard>
          <SettingsSelect
            label={t("settingsWorkspaceLabel")}
            hint={t("settingsWorkspaceHint")}
            value={values.defaultWorkspaceMode}
            disabled={state.saving}
            options={[
              { label: t("settingsWorkspaceSame"), value: "same" },
              { label: t("settingsWorkspaceWorktree"), value: "worktree" },
            ]}
            onValueChange={(defaultWorkspaceMode) => update({ defaultWorkspaceMode })}
          />
          <SettingsSelect
            label={t("settingsIntentLabel")}
            hint={t("settingsIntentHint")}
            value={values.defaultIntent}
            disabled={state.saving}
            options={[
              { label: t("settingsIntentContinue"), value: "continue" },
              { label: t("settingsIntentStandby"), value: "standby" },
            ]}
            onValueChange={(defaultIntent) => update({ defaultIntent })}
          />
        </SettingsCard>
      </SettingsSection>

      <SettingsSection title={t("settingsSectionContext")}>
        <SettingsCard>
          <SettingsSelect
            label={t("settingsMemoryAccessLabel")}
            hint={t("settingsMemoryAccessHint")}
            value={values.memoryAccessMode}
            disabled={state.saving}
            options={[
              { label: t("settingsMemoryAccessTool"), value: "tool" },
              { label: t("settingsMemoryAccessFileOnly"), value: "file-only" },
            ]}
            onValueChange={(memoryAccessMode) => update({ memoryAccessMode })}
          />
          <SettingsSelect
            label={t("settingsContextModeLabel")}
            hint={t("settingsContextModeHint")}
            value={values.defaultContextMode}
            disabled={state.saving}
            options={[
              { label: t("settingsContextFocused"), value: "focused" },
              { label: t("settingsContextRecent"), value: "recent" },
              { label: t("settingsContextFull"), value: "full" },
            ]}
            onValueChange={(defaultContextMode) => update({ defaultContextMode })}
          />
          <SettingsSelect
            label={t("settingsTailBudgetLabel")}
            hint={t("settingsTailBudgetHint")}
            value={String(values.tailCharBudget)}
            disabled={state.saving}
            options={[
              { label: t("settingsBudget4k"), value: "4000" },
              { label: t("settingsBudget8k"), value: "8000" },
              { label: t("settingsBudget16k"), value: "16000" },
              { label: t("settingsBudget36k"), value: "36000" },
            ]}
            onValueChange={(val) => update({ tailCharBudget: Number.parseInt(val, 10) })}
          />
          <SettingsSwitch
            label={t("settingsExportTranscriptLabel")}
            hint={t("settingsExportTranscriptHint")}
            value={values.exportTranscriptFile}
            disabled={state.saving}
            onValueChange={(exportTranscriptFile) => update({ exportTranscriptFile })}
          />
        </SettingsCard>
      </SettingsSection>
    </ScrollView>
  );
}
