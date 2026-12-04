import { defineTranslations, useSettings, useTranslation } from "@getpaseo/plugin/client";
import { useCallback, useMemo } from "react";
import {
  DEFAULT_REF_FORK_SETTINGS,
  type RefForkLanguage,
  refForkSettings,
} from "../shared/settings";

export const EN_MESSAGES = {
  // Plugin registrations
  pluginTitle: "Reference Fork",
  slashDescription: "Reference Fork current session (lazy external memory + cross-model)",

  // Empty / loading / error states
  emptyHint:
    "Trigger Reference Fork from any agent session via /rfork, Command Center (⌘K / Ctrl+K), or the inline Ref Fork button at the end of a turn.",
  autoRunFailedTitle: "Quick Reference Fork failed",
  autoRunLoading: "Creating external-memory snapshot and launching Reference Fork session…",
  loadErrorTitle: "Unable to read source session history",
  loadErrorFallback: "Make sure the agent still exists and the daemon is online.",
  retry: "Retry",
  sourceNotLoaded: "Source session data not loaded.",

  // Toasts
  createdToast: "Created Reference Fork (indexed {{cutoff}}/{{total}} turns)",
  createdStandbyToast:
    "Created standby Reference Fork (mounted {{cutoff}}/{{total}} turns — no message sent)",
  copiedParentId: "Copied parent Agent ID",
  copyFailed: "Failed to copy",
  saveSettingsFailed: "Failed to save settings. Please try again.",

  // Source header
  sourceModelMeta: "Source: {{provider}} · {{total}} turns",
  sourceCwdMeta: "Working directory: {{cwd}}",

  // Mobile-first primary action & summary
  instructionLabel: "Fork instruction",
  intentQuickContinue: "Send now",
  intentQuickStandby: "Standby",
  submitCreatingShort: "Creating…",
  submitSendButton: "Fork & Send #{{turn}}",
  submitSendNoTurn: "Create & Send",
  submitStandbyButton: "Standby Fork #{{turn}}",
  submitStandbyNoTurn: "Create Standby Fork",
  customTitleBadge: "Title: {{title}}",
  midCutoffCompactHint: "Cutoff at Turn #{{turn}}/{{total}} · tap to change",
  configSummaryHeader: "Configuration",
  configSourceLastUsed: "Last used",
  configSourceDefaults: "Defaults",
  resetDefaultsButton: "Reset",
  resetDefaultsToast: "Reset configuration to plugin defaults",
  fallbackRestoredNotice: "Some previous choices were unavailable here and fell back to defaults.",
  summaryRowTurn: "Cutoff turn",
  summaryRowTarget: "Target model",
  summaryRowWorkspace: "Workspace",
  summaryRowBehavior: "Handoff & more",
  summaryTurnLatest: "#{{turn}}/{{total}} · Latest",
  summaryTurnMid: "#{{turn}}/{{total}} · Mid-turn",
  summaryTurnNone: "No turns yet",
  summaryTargetSame: "Same ({{provider}})",
  summaryTargetProfile: "Profile · {{name}}",
  summaryWorkspaceSame: "Current workspace",
  summaryWorkspaceExisting: "Existing · {{name}}",
  summaryWorkspaceExistingUnset: "Existing workspace",
  summaryWorkspaceLocal: "Local · {{name}}",
  summaryWorkspaceLocalUnset: "New local workspace",
  summaryWorkspaceWorktree: "Git worktree",
  summaryWorkspaceWorktreeBranch: "Worktree · {{branch}}",
  summaryContextFocused: "Focused",
  summaryContextRecent: "Recent",
  summaryContextFull: "Full",
  summaryMemoryTool: "Single tool",
  summaryMemoryFileOnly: "File-only",
  summaryCustomTitleTag: "Custom title",
  modalTurnsTitle: "Select cutoff turn",
  modalTargetTitle: "Target agent / model",
  modalWorkspaceTitle: "Workspace location",
  modalBehaviorTitle: "Handoff & advanced options",
  modalDoneButton: "Done",
  customTitleSectionLabel: "Custom session title (optional)",

  // Section 1: Turn cutoff picker
  sectionTurnsTitle: "1. Select fork turn (cutoff)",
  orderNewestFirst: "Newest first",
  orderOldestFirst: "Oldest 1→N",
  midCutoffTitle: "Mid-conversation cutoff selected: Turn #{{turn}} / {{total}}",
  midCutoffHint:
    "Turns after #{{turn}} are excluded from external memory, but files on disk still reflect the current workspace state. The handoff prompt instructs the new agent to check git status / git diff first.",
  latestCutoffHint:
    "Selected: latest Turn #{{turn}} (all Turns 1–{{turn}} indexed as read-only external memory)",
  noTurnsHint: "No completed turns yet; only workspace context will be handed off.",
  searchTurnsPlaceholder: "Search turns by keyword or edited file…",
  turnLatestSuffix: " (latest)",
  turnToolsCount: "{{count}} tools · ",
  turnFilesCount: "{{count}} files · ",
  turnCharsCount: "~{{chars}} chars",
  turnFilesLabel: "Files: {{files}}",
  noMatchingTurns: "No matching turns",

  // Section 2: Target agent / model picker
  sectionTargetTitle: "2. Target agent / model",
  targetSameModel: "Keep current model",
  targetProfileCount: "Profile ({{count}})",
  targetCustomProvider: "Custom Provider / Model",
  targetSameHint: "Launch a fresh session using {{provider}}.",
  modelsHeader: "Models ({{count}})",
  filterModelsPlaceholder: "Filter model name or ID…",
  thinkingHeader: "Reasoning effort",
  thinkingKeepSource: "Keep source",
  thinkingKeepSourceWithValue: "Keep source ({{value}})",
  thinkingProfileDefault: "Profile default",
  thinkingProfileDefaultWithValue: "Profile default ({{value}})",
  modesHeader: "Permissions / Mode",

  // Section 3: Workspace & context mode
  sectionWorkspaceTitle: "3. Workspace & handoff behavior",
  workspaceLocationLabel: "Workspace",
  workspaceSame: "New tab in current Workspace",
  workspaceExisting: "Existing Workspace ({{count}})",
  workspaceLocal: "New Local Workspace (any folder)",
  workspaceWorktree: "New Git Worktree (isolated code)",
  existingWorkspaceSearchPlaceholder: "Filter workspaces by name, project, or path…",
  existingWorkspaceEmpty: "No other active workspaces available.",
  existingWorkspaceNoMatch: "No matching workspaces",
  existingWorkspaceCurrentBadge: "current",
  existingWorkspaceWorktreeBadge: "worktree",
  existingWorkspaceRequired: "Please select a target workspace first.",
  localWorkspaceHint:
    "Creates a new local directory Workspace (Git is not required) and starts the forked session there. Pick a suggested folder or enter any local path:",
  localWorkspacePathPlaceholder: "Directory path (e.g. /path/to/folder or ~/projects/app)",
  localWorkspaceTitlePlaceholder: "Workspace title (optional, defaults to session title)",
  localWorkspacePathRequired: "Please enter a local directory path first.",
  worktreeBranchPlaceholder: "New branch name (blank auto-generates rfork/…)",
  worktreeBasePlaceholder: "Base branch/ref (optional, e.g. main or origin/main)",
  worktreeNotGitTitle: "Current directory is not a Git repository",
  worktreeNotGitWithCandidates:
    "{{cwd}} is not a Git repo. Pick one of the detected Git repositories below or enter a repo path:",
  worktreeNotGitNoCandidates:
    "{{cwd}} is not a Git repo. Enter a Git repository path below, or switch back to New tab in current Workspace.",
  worktreeRepoPathPlaceholder: "Git repository absolute path (e.g. /path/to/repo)",
  contextModeLabel: "Context handoff mode",
  contextModeFocused: "Reference only (Focused)",
  contextModeRecent: "Include latest turn (Recent)",
  contextModeFull: "Review full memory first (Full)",
  contextModeFocusedHint:
    "Pure reference only: sends parent metadata, memory pointer, and your instruction without inlining any cutoff-turn excerpt.",
  contextModeRecentHint:
    "Default: inlines the cutoff turn alongside external memory so follow-up instructions work immediately without extra lookups.",
  contextModeFullHint:
    "Pure reference prompt that instructs the new agent to inspect parent history on demand before acting.",
  memoryAccessLabel: "External memory access",
  memoryAccessTool: "Single tool (parent_memory)",
  memoryAccessFileOnly: "File-only (0 injected tools)",
  memoryAccessToolHint:
    "Injects 1 compact tool (~230 tokens) only into forked sessions; useful inside strict workspace sandboxes that block reading ~/.paseo.",
  memoryAccessFileOnlyHint:
    "Default: injects 0 tools (0 tool-schema tokens); exports index.md with turn line ranges + parent-transcript.md for native file reading.",
  intentLabel: "After launching the new session",
  intentContinue: "Send immediately (Default)",
  intentStandby: "Silent standby (No initial message)",
  intentContinueHint:
    "Immediately starts Turn #1 with the handoff reference and your fork instruction.",
  intentStandbyHint:
    "Zero initial tokens: mounts parent context into the system prompt and opens an idle tab ready for your first message.",

  // Section 4: Instruction & title
  sectionInstructionTitle: "4. Fork instruction (optional)",
  instructionPlaceholder:
    "e.g. Try a simpler approach; or leave blank to let the new agent summarize status and continue.",
  instructionPlaceholderStandby:
    "Optional: pre-fill text into the new session's composer without sending automatically.",
  customTitlePlaceholder: "Custom session title (optional)",
  submitCreating: "Generating snapshot and starting new session…",
  submitButton: "Create Reference Fork from Turn #{{turn}}",

  // Timeline rows
  turnBarAccessibilityLabel: "Create Reference Fork from this turn",
  turnBarLabel: "Ref Fork",
  copyRefAccessibilityLabel: "Copy this turn with snapshot reference",
  copyRefLabel: "Copy Ref",
  copyRefCopying: "Copying…",
  copyRefCopied: "Copied",
  copyRefSuccessToast: "Copied Turn #{{turn}}/{{total}} with snapshot reference",
  copyRefErrorToast: "Failed to copy reference: {{error}}",
  lineageSummaryBase: "From {{provider}} · External memory mounted: Turns 1–{{cutoff}}",
  lineageSummaryPartial: " (cut off from {{total}} turns)",
  lineageSummaryAncestors: " · {{count}} generations",
  lineageSummaryFileOnly: " · File-only (0 tools)",
  lineageSummaryStandby: " · Silent standby (ready for your message)",
  previewParentOutline: "Preview parent outline",
  copyParentId: "Copy parent ID",
  previewModalTitle: "Parent Outline · {{title}}",
  previewLoadError: "Unable to read snapshot: {{error}}",
  unknownError: "Unknown error",
  previewModalIntro:
    "Indexed {{count}} turns (from {{provider}}). The agent can query parent_memory (list/search/read) on demand.",
  previewModalIntroFileOnly:
    "Indexed {{count}} turns (from {{provider}}). File-only mode (0 injected tools): the agent reads index.md line ranges and parent-transcript.md natively.",
  previewTurnMeta: "{{tools}} tools · ~{{chars}} chars",
  previewModifiedFiles: "Modified files: {{files}}",

  // Settings screen
  settingsLoadError: "Failed to load settings: {{error}}",
  settingsSectionLanguage: "Language",
  settingsLanguageLabel: "Interface language",
  settingsLanguageHint: "Follow Paseo's app language automatically, or pin to English or Simplified Chinese.",
  settingsLanguageAuto: "Auto (Follow Paseo)",
  settingsLanguageEn: "English",
  settingsLanguageZh: "简体中文",
  settingsSectionTrigger: "Triggers & timeline",
  settingsShowTurnBarLabel: "Show Copy Ref & Ref Fork buttons after each turn",
  settingsShowTurnBarHint:
    "Appends a subtle action bar at the end of every completed turn for one-click Copy Ref and Reference Fork.",
  settingsCopyRefModeLabel: "Copy Ref content format",
  settingsCopyRefModeHint:
    "Choose whether Copy Ref copies the full cleaned turn or a compact summary alongside the agent ID and snapshot path.",
  settingsCopyRefFullTurn: "Full cleaned turn + snapshot reference (Default)",
  settingsCopyRefCompact: "Compact summary + snapshot reference",
  settingsSectionBehavior: "Default fork behavior",
  settingsWorkspaceLabel: "Default workspace mode",
  settingsWorkspaceHint:
    "Opening a new tab in the same workspace is great for handoffs; a new Git Worktree isolates parallel code edits.",
  settingsWorkspaceSame: "New tab in current Workspace",
  settingsWorkspaceWorktree: "New Git Worktree",
  settingsIntentLabel: "Default session intent",
  settingsIntentHint:
    "Choose whether to send an initial handoff turn immediately or open an idle standby session with context mounted in the system prompt.",
  settingsIntentContinue: "Send immediately (Default)",
  settingsIntentStandby: "Silent standby (No initial message)",
  settingsSectionContext: "Context & external memory",
  settingsMemoryAccessLabel: "External memory access mode",
  settingsMemoryAccessHint:
    "File-only (default) injects zero tools and lets the agent read index.md line ranges + parent-transcript.md natively. Single tool injects one compact parent_memory tool for strict workspace sandboxes.",
  settingsMemoryAccessTool: "Single compact tool · parent_memory (sandbox fallback)",
  settingsMemoryAccessFileOnly: "File-only · zero injected tools (recommended, default)",
  settingsContextModeLabel: "Default context mode",
  settingsContextModeHint:
    "Recent (default) inlines the cutoff turn so short follow-ups work right away. Focused sends pure reference metadata and pointers with zero cutoff-turn excerpt.",
  settingsContextFocused: "Pure reference only (Focused)",
  settingsContextRecent: "Include cutoff turn verbatim (Recent, recommended)",
  settingsContextFull: "Instruct full memory review first (Full)",
  settingsTailBudgetLabel: "Latest turn inline budget (Recent mode only)",
  settingsTailBudgetHint:
    "Only applies in Recent mode; keeps the tail when content exceeds the budget.",
  settingsBudget4k: "4,000 chars (compact)",
  settingsBudget8k: "8,000 chars (recommended)",
  settingsBudget16k: "16,000 chars",
  settingsBudget36k: "36,000 chars (max)",
  settingsExportTranscriptLabel: "Also export Markdown index & transcript",
  settingsExportTranscriptHint:
    "Writes index.md (turn line ranges) and parent-transcript.md alongside snapshot.json. Always enabled in File-only mode.",
} as const;

export type RefForkMessageKey = keyof typeof EN_MESSAGES;

export const ZH_CN_MESSAGES: Record<RefForkMessageKey, string> = {
  // Plugin registrations
  pluginTitle: "引用分叉 (Reference Fork)",
  slashDescription: "从当前会话创建引用分叉（按需外挂记忆 + 跨模型切换）",

  // Empty / loading / error states
  emptyHint:
    "请在任意 Agent 会话中通过 /rfork、命令面板 (⌘K / Ctrl+K) 或每轮末尾的 Ref Fork 按钮触发。",
  autoRunFailedTitle: "快速创建 Reference Fork 失败",
  autoRunLoading: "正在生成外部记忆快照并启动 Reference Fork 会话…",
  loadErrorTitle: "无法读取源会话历史",
  loadErrorFallback: "请确认该 Agent 仍然存在且 Daemon 在线。",
  retry: "重试",
  sourceNotLoaded: "源会话数据尚未加载。",

  // Toasts
  createdToast: "已创建 Reference Fork（索引 {{cutoff}}/{{total}} 轮）",
  createdStandbyToast: "已创建静默待命 Reference Fork（已挂载 {{cutoff}}/{{total}} 轮记忆，未发送首条消息）",
  copiedParentId: "已复制父会话 Agent ID",
  copyFailed: "复制失败",
  saveSettingsFailed: "保存设置失败，请重试",

  // Source header
  sourceModelMeta: "来源模型：{{provider}} · 共 {{total}} 轮",
  sourceCwdMeta: "工作目录：{{cwd}}",

  // Mobile-first primary action & summary
  instructionLabel: "分叉指令",
  intentQuickContinue: "立即发送",
  intentQuickStandby: "静默待命",
  submitCreatingShort: "创建中…",
  submitSendButton: "分叉并发送 #{{turn}}",
  submitSendNoTurn: "创建并发送",
  submitStandbyButton: "待命创建 #{{turn}}",
  submitStandbyNoTurn: "待命创建",
  customTitleBadge: "标题：{{title}}",
  midCutoffCompactHint: "已截断至第 #{{turn}}/{{total}} 轮 · 点击调整",
  configSummaryHeader: "当前配置",
  configSourceLastUsed: "沿用上次",
  configSourceDefaults: "默认配置",
  resetDefaultsButton: "重置默认",
  resetDefaultsToast: "已重置为插件默认配置",
  fallbackRestoredNotice: "上次部分选项在当前环境不可用，已自动回退为安全默认项。",
  summaryRowTurn: "截断轮次",
  summaryRowTarget: "目标模型",
  summaryRowWorkspace: "工作区",
  summaryRowBehavior: "交接与高级",
  summaryTurnLatest: "#{{turn}}/{{total}} · 最新",
  summaryTurnMid: "#{{turn}}/{{total}} · 中间截断",
  summaryTurnNone: "暂无轮次",
  summaryTargetSame: "沿用当前 ({{provider}})",
  summaryTargetProfile: "Profile · {{name}}",
  summaryWorkspaceSame: "当前 Workspace",
  summaryWorkspaceExisting: "已有 · {{name}}",
  summaryWorkspaceExistingUnset: "已有 Workspace",
  summaryWorkspaceLocal: "本地 · {{name}}",
  summaryWorkspaceLocalUnset: "新建本地工作区",
  summaryWorkspaceWorktree: "新建 Git Worktree",
  summaryWorkspaceWorktreeBranch: "Worktree · {{branch}}",
  summaryContextFocused: "纯引用",
  summaryContextRecent: "含最新1轮",
  summaryContextFull: "先通读记忆",
  summaryMemoryTool: "单工具",
  summaryMemoryFileOnly: "纯文件",
  summaryCustomTitleTag: "自定义标题",
  modalTurnsTitle: "选择截断轮次",
  modalTargetTitle: "选择目标 Agent / 模型",
  modalWorkspaceTitle: "选择工作区位置",
  modalBehaviorTitle: "交接行为与高级选项",
  modalDoneButton: "完成",
  customTitleSectionLabel: "自定义新会话标题（可选）",

  // Section 1: Turn cutoff picker
  sectionTurnsTitle: "1. 选择分叉轮次（截断点）",
  orderNewestFirst: "最新在前",
  orderOldestFirst: "正序 1→N",
  midCutoffTitle: "已选择中间轮次截断：第 #{{turn}} / {{total}} 轮",
  midCutoffHint:
    "第 #{{turn}} 轮之后的对话会被隔离出外部记忆；但工作区文件仍反映当前磁盘状态，交接 Prompt 会自动提醒新 Agent 先核对 git status / git diff。",
  latestCutoffHint:
    "当前选中：最新第 #{{turn}} 轮（索引全部 1–{{turn}} 轮为只读外部记忆）",
  noTurnsHint: "当前会话尚无已完成轮次，将仅传递工作区上下文。",
  searchTurnsPlaceholder: "搜索轮次关键词或修改的文件名…",
  turnLatestSuffix: " (最新)",
  turnToolsCount: "{{count}} 工具 · ",
  turnFilesCount: "改 {{count}} 文件 · ",
  turnCharsCount: "~{{chars}} 字符",
  turnFilesLabel: "文件：{{files}}",
  noMatchingTurns: "没有匹配的轮次",

  // Section 2: Target agent / model picker
  sectionTargetTitle: "2. 选择目标 Agent / 模型",
  targetSameModel: "沿用当前模型",
  targetProfileCount: "Profile ({{count}})",
  targetCustomProvider: "自定义 Provider / 模型",
  targetSameHint: "将使用 {{provider}} 启动全新会话。",
  modelsHeader: "模型（{{count}}）",
  filterModelsPlaceholder: "过滤模型名称或 ID…",
  thinkingHeader: "推理强度",
  thinkingKeepSource: "沿用原会话",
  thinkingKeepSourceWithValue: "沿用原会话 ({{value}})",
  thinkingProfileDefault: "沿用 Profile",
  thinkingProfileDefaultWithValue: "沿用 Profile ({{value}})",
  modesHeader: "权限 / 模式",

  // Section 3: Workspace & context mode
  sectionWorkspaceTitle: "3. 工作区隔离与交接行为",
  workspaceLocationLabel: "工作区位置",
  workspaceSame: "当前 Workspace 开新 Tab",
  workspaceExisting: "已有 Workspace ({{count}})",
  workspaceLocal: "新建本地工作区（任意目录）",
  workspaceWorktree: "新建 Git Worktree（隔离代码）",
  existingWorkspaceSearchPlaceholder: "按名称、项目或路径搜索工作区…",
  existingWorkspaceEmpty: "当前主机暂无其他可用工作区。",
  existingWorkspaceNoMatch: "没有匹配的工作区",
  existingWorkspaceCurrentBadge: "当前",
  existingWorkspaceWorktreeBadge: "worktree",
  existingWorkspaceRequired: "请先选择一个目标工作区。",
  localWorkspaceHint:
    "基于任意本机目录新建普通本地工作区（不要求 Git 仓库）并在其中启动分叉会话。可点击下方候选目录或手动输入路径：",
  localWorkspacePathPlaceholder: "目录路径（例如 /home/user/projects/app 或 ~/projects/app）",
  localWorkspaceTitlePlaceholder: "工作区名称（可选，默认使用新会话标题）",
  localWorkspacePathRequired: "请先输入目标目录路径。",
  worktreeBranchPlaceholder: "新分支名（留空自动生成 rfork/…）",
  worktreeBasePlaceholder: "Base 分支/Ref（可选，如 main 或 origin/main）",
  worktreeNotGitTitle: "当前工作目录不是 Git 仓库",
  worktreeNotGitWithCandidates:
    "{{cwd}} 不是 Git 仓库。请选择下方自动识别到的 Git 仓库，或手动输入仓库路径：",
  worktreeNotGitNoCandidates:
    "{{cwd}} 不是 Git 仓库。请手动输入一个 Git 仓库绝对路径，或切回「当前 Workspace 开新 Tab」。",
  worktreeRepoPathPlaceholder: "Git 仓库绝对路径（例如 /home/user/projects/my-repo）",
  contextModeLabel: "上下文传递模式",
  contextModeFocused: "纯引用（Focused）",
  contextModeRecent: "附带最新 1 轮全文（Recent）",
  contextModeFull: "先通读外部记忆（Full）",
  contextModeFocusedHint:
    "真正纯引用：仅传递父会话元信息、按需记忆指针与本次指令，不附带截断当轮对话内容。",
  contextModeRecentHint:
    "默认推荐：在外挂记忆之外附带截断当轮全文，短指令接续时新 Agent 一步到位无需额外回查。",
  contextModeFullHint:
    "纯引用提示词，不内联当轮内容，但要求新 Agent 在动手前先按需查阅父会话历史。",
  memoryAccessLabel: "外挂记忆访问方式",
  memoryAccessTool: "单工具（parent_memory）",
  memoryAccessFileOnly: "纯文件（0 工具注入）",
  memoryAccessToolHint:
    "仅为分叉会话注入 1 个精简工具（约 230 tokens），适合禁止读取 ~/.paseo 目录的严格工作区沙箱。",
  memoryAccessFileOnlyHint:
    "默认推荐：不注入任何工具（0 工具定义 token）；自动生成带行号索引的 index.md + parent-transcript.md 供原生文件工具直读。",
  intentLabel: "新会话启动后",
  intentContinue: "立即发送并继续（默认）",
  intentStandby: "静默待命（不自动发送）",
  intentContinueHint: "创建后立即发出交接提示词与分叉指令，开始第 1 轮对话。",
  intentStandbyHint:
    "零首轮消耗：通过系统提示词挂载父会话背景与外挂记忆工具，保持空闲等待你亲自输入第一句话。",

  // Section 4: Instruction & title
  sectionInstructionTitle: "4. 本次分叉指令（可选）",
  instructionPlaceholder:
    "例如：换一个更简单的实现方案；或者留空让新 Agent 自动汇报进度并接续。",
  instructionPlaceholderStandby:
    "可选：仅预填到新会话的输入框中，不会自动发送（留空则直接聚焦输入框等你输入）。",
  customTitlePlaceholder: "自定义新会话标题（可选）",
  submitCreating: "正在生成外部记忆快照并启动新会话…",
  submitButton: "从第 #{{turn}} 轮创建 Reference Fork",

  // Timeline rows
  turnBarAccessibilityLabel: "从此轮创建 Reference Fork",
  turnBarLabel: "Ref Fork",
  copyRefAccessibilityLabel: "复制本轮对话并附带快照引用",
  copyRefLabel: "复制引用",
  copyRefCopying: "复制中…",
  copyRefCopied: "已复制",
  copyRefSuccessToast: "已复制第 #{{turn}}/{{total}} 轮对话与快照引用",
  copyRefErrorToast: "复制引用失败：{{error}}",
  lineageSummaryBase: "来源 {{provider}} · 已挂载外部记忆 第 1–{{cutoff}} 轮",
  lineageSummaryPartial: "（截断于原会话共 {{total}} 轮）",
  lineageSummaryAncestors: " · {{count}} 代血缘",
  lineageSummaryFileOnly: " · 纯文件零工具",
  lineageSummaryStandby: " · 静默待命中（可直接输入）",
  previewParentOutline: "预览父会话目录",
  copyParentId: "复制父 ID",
  previewModalTitle: "父会话目录 · {{title}}",
  previewLoadError: "无法读取快照：{{error}}",
  unknownError: "未知错误",
  previewModalIntro:
    "共索引 {{count}} 轮（来源：{{provider}}）。当前 Agent 可按需调用 parent_memory（list / search / read）回查。",
  previewModalIntroFileOnly:
    "共索引 {{count}} 轮（来源：{{provider}}）。纯文件模式（0 工具注入）：Agent 可直接通过 index.md 行号索引读取 parent-transcript.md。",
  previewTurnMeta: "{{tools}} 工具 · ~{{chars}} 字符",
  previewModifiedFiles: "修改文件：{{files}}",

  // Settings screen
  settingsLoadError: "设置读取失败：{{error}}",
  settingsSectionLanguage: "界面语言",
  settingsLanguageLabel: "显示语言",
  settingsLanguageHint: "默认自动跟随 Paseo 客户端语言，也可手动切换为 English 或简体中文。",
  settingsLanguageAuto: "自动（跟随 Paseo）",
  settingsLanguageEn: "English",
  settingsLanguageZh: "简体中文",
  settingsSectionTrigger: "触发与时间线交互",
  settingsShowTurnBarLabel: "每轮末尾显示「复制引用」与「Ref Fork」按钮",
  settingsShowTurnBarHint:
    "每当一轮对话完成时，在末尾附带低调的操作条，支持一键复制本轮引用快照或从此轮发起分叉。",
  settingsCopyRefModeLabel: "复制引用内容格式",
  settingsCopyRefModeHint:
    "选择点击「复制引用」时附带本轮清洗后的完整对话，还是精简摘要（均附带 Agent ID 与只读快照路径）。",
  settingsCopyRefFullTurn: "本轮完整正文 + 快照引用（默认）",
  settingsCopyRefCompact: "精简摘要 + 快照引用",
  settingsSectionBehavior: "分叉默认行为",
  settingsWorkspaceLabel: "默认工作区模式",
  settingsWorkspaceHint:
    "同 Workspace 开新 Tab 适合接力；新建 Git Worktree 适合并行探索改代码。",
  settingsWorkspaceSame: "当前 Workspace 新开 Tab",
  settingsWorkspaceWorktree: "新建 Git Worktree",
  settingsIntentLabel: "默认新会话意图",
  settingsIntentHint:
    "选择创建后立即发起首轮交接对话，还是通过系统上下文静默挂载记忆并保持待命（不消耗首轮 token）。",
  settingsIntentContinue: "立即发送并继续（默认）",
  settingsIntentStandby: "静默待命（不自动发送）",
  settingsSectionContext: "上下文与外部记忆模式",
  settingsMemoryAccessLabel: "外挂记忆访问方式",
  settingsMemoryAccessHint:
    "纯文件模式（默认）不注入任何工具，直接通过 index.md 行号索引 + parent-transcript.md 读取；单工具模式仅在严格目录沙箱无法直读 ~/.paseo 时作为兜底。",
  settingsMemoryAccessTool: "单个精简工具 · parent_memory（沙箱兜底）",
  settingsMemoryAccessFileOnly: "纯文件 · 零工具注入（默认，推荐）",
  settingsContextModeLabel: "默认上下文模式",
  settingsContextModeHint:
    "Recent（默认）附带截断当轮原文，适合直接用短指令接续；Focused 为真正纯引用，不附带当轮内容，由新 Agent 按需回查。",
  settingsContextFocused: "纯引用 · 不附带当轮（Focused）",
  settingsContextRecent: "附带截断当轮原文（Recent，默认推荐）",
  settingsContextFull: "纯引用 · 要求先通读外部记忆（Full）",
  settingsTailBudgetLabel: "最新轮次内联预算（仅 Recent 模式）",
  settingsTailBudgetHint:
    "仅在 Recent 模式下生效，超出预算时优先保留尾部内容。",
  settingsBudget4k: "4,000 字符（紧凑）",
  settingsBudget8k: "8,000 字符（推荐）",
  settingsBudget16k: "16,000 字符",
  settingsBudget36k: "36,000 字符（上限）",
  settingsExportTranscriptLabel: "同时导出 Markdown 行号索引与转录副本",
  settingsExportTranscriptHint:
    "在快照目录额外保存 index.md（含每轮行号范围）与 parent-transcript.md；纯文件模式下始终自动开启。",
};

export const refForkMessages = defineTranslations({
  resources: {
    en: EN_MESSAGES,
    "zh-CN": ZH_CN_MESSAGES,
  },
});

export type ResolvedLocale = "en" | "zh-CN";

function resolveLocale(setting: RefForkLanguage, appLocale: string): ResolvedLocale {
  if (setting === "en") return "en";
  if (setting === "zh-CN") return "zh-CN";
  return appLocale.toLowerCase().startsWith("zh") ? "zh-CN" : "en";
}

function interpolate(
  template: string,
  vars?: Record<string, string | number>,
): string {
  if (!vars) return template;
  return template.replace(/\{\{(\w+)\}\}/g, (_, key: string) =>
    vars[key] !== undefined ? String(vars[key]) : `{{${key}}}`,
  );
}

export function useRefForkI18n() {
  const { locale: appLocale } = useTranslation(refForkMessages);
  const settingsState = useSettings(refForkSettings);
  const settingLanguage: RefForkLanguage =
    settingsState.status === "ready"
      ? settingsState.values.language
      : DEFAULT_REF_FORK_SETTINGS.language;

  const lang = useMemo(
    () => resolveLocale(settingLanguage, appLocale),
    [settingLanguage, appLocale],
  );

  const dict = lang === "zh-CN" ? ZH_CN_MESSAGES : EN_MESSAGES;

  const t = useCallback(
    (key: RefForkMessageKey, vars?: Record<string, string | number>) =>
      interpolate(dict[key], vars),
    [dict],
  );

  const setLanguage = useCallback(
    async (next: RefForkLanguage): Promise<boolean> => {
      if (settingsState.status !== "ready") return false;
      return settingsState.save({ ...settingsState.values, language: next }, settingsState.revision);
    },
    [settingsState],
  );

  return { lang, settingLanguage, appLocale, t, setLanguage };
}
