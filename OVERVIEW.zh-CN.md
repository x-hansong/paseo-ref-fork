# 引用分叉

引用分叉可以从现有 Paseo 会话的任意已完成轮次创建一个全新的独立 Agent 会话，无需将整段父会话聊天记录粘贴进新上下文窗口，并支持跨模型提供商、跨 Profile 与不同工作区模式。

## 工作原理

触发引用分叉时，插件会截取源会话截至目标轮次的时间线，写入本地只读快照，并以以下配置启动新 Agent：

- 按所选上下文模式构造精简的初始交接提示词：
  - `recent`（默认）：在字符预算内附带截断当轮的对话原文（多代分叉时自动剥离上一代交接模板外壳），同时提供按需外挂记忆。
  - `focused`：真正纯引用——仅包含源会话元信息、按需记忆指针与新的分叉指令，不附带截断当轮对话摘录。
  - `full`：采用纯引用提示词，引导新 Agent 在继续前先按需查阅父会话历史。
- 支持多种目标工作区位置：在当前工作区新开标签页（`same`）、分叉到本机其他已有工作区（`existing`）、基于任意本地目录新建工作区（`local`，不要求 Git 仓库），或新建隔离代码的 Git `worktree`。
- 在涉及代码或本地文件时提醒新 Agent 以当前工作区文件和 `git status` 为准（跨工作区时自动区分标注目标目录与源会话目录）；未填自定义标题但输入了分叉指令时，自动以指令摘要生成更具辨识度的会话标题。
- 支持两种只读外挂记忆访问模式（仅通过 `agent.open.before` 作用于引用分叉会话，普通会话零开销）：
  - `file-only`（默认，纯文件零工具）：不注入任何工具，自动生成带精确行号范围的 `index.md` 与 `parent-transcript.md`，供 Agent 使用原生文件与搜索工具按需直读。
  - `tool`（单工具兜底）：仅挂载 1 个精简的 `parent_memory` 工具（支持 `list` / `search` / `read`），适用于严格工作区沙箱环境，单代分叉自动省略 `ancestorIndex` 字段以压缩工具定义 token。
- 可选在 `snapshot.json` 同目录导出 `index.md` 与清洗后的 `parent-transcript.md`（纯文件模式下始终自动生成）。
- 在新会话时间线顶部展示血缘信息卡片，标明来源会话、截断轮次和外挂记忆状态。
- 支持静默待命模式（Standby）：不自动发送首轮消息，而是通过 `agent.open.before` 将交接背景写入系统提示词，让新会话以零首轮消耗保持空闲，等你亲自输入第一条消息。
- 面向手机端优化的分叉界面与上次配置记忆：打开分叉页即在最顶部展示指令输入框、立即发送/静默待命快捷切换与主提交按钮；下方以紧凑的配置摘要行呈现当前截断轮次、目标模型（含推理强度）、工作区与交接行为，点击任意项即可通过独立弹层修改。每次从界面成功发起分叉后，插件会将所选目标模型/Profile、推理强度、相对工作区模式（`same` 或 `worktree`）、上下文模式、记忆访问方式与启动意图保存在 `<PASEO_HOME>/plugin-data/paseo-ref-fork/last-selection.json` 中，下次自动沿用（失效时自动安全回退），并支持一键重置回插件默认值。

你可以通过每轮末尾的内联 Ref Fork 触发条、`/rfork` 斜杠命令（支持 `--go`、`--standby`、`--file-only`、`--tool`、`--focused`、`--recent`、`--full`、`--thinking=<id>`、`provider/model` 或 `@profile` 参数），或 Command Center 发起引用分叉。也可以直接点击每轮末尾 `Ref Fork` 旁的「复制引用（Copy Ref）」，自动生成截至该轮的只读快照并一键复制本轮内容、Paseo Agent ID 及快照路径，方便直接粘贴到其他会话中引用。

## 配置说明

需要 Paseo 0.18.2 或更高版本，并在目标 Daemon 上开启插件开关。无需额外外部账号、API 密钥或第三方命令行工具。

可在 Settings > Plugins > Reference Fork 中配置以下主机级选项：

- 界面语言（自动跟随 Paseo 语言、English 或简体中文）。
- 是否在每轮完成后的时间线末尾显示内联 Ref Fork 触发条。
- 默认工作区模式（复用当前工作区 `same` 或新建 `worktree`）。
- 默认启动意图（立即继续执行 `continue` 或待命 `standby`）。
- 默认外挂记忆访问方式（`file-only` 纯文件零工具注入为默认，或 `tool` 单个精简工具）。
- 默认上下文模式（`recent` 为默认、`focused` 或 `full`）以及 `recent` 模式的字符预算。
- 是否在 `snapshot.json` 同目录额外生成 `index.md` 与 `parent-transcript.md` 只读文件（纯文件模式下自动开启）。

## 能力、数据访问与限制

- 读取本地 Daemon 上源 Agent 的 Paseo 时间线、活跃工作区列表、已配置的 Agent Profile 以及 Provider/模型目录。
- 在 `<PASEO_HOME>/plugin-data/paseo-ref-fork/snapshots/` 目录下保存只读轮次快照，并在 `<PASEO_HOME>/plugin-data/paseo-ref-fork/last-selection.json` 记录最近一次界面分叉选择。
- 插件本身不发起外部网络请求；但在新会话运行时，交接提示词以及新 Agent 通过外挂记忆工具读取的父会话片段会发送给目标 Agent 所配置的模型提供商。
- 从历史中间轮次分叉时，仅将父会话外挂记忆截断到所选轮次，不会回滚磁盘上的工作区文件；交接提示词会提醒新 Agent 以当前工作区与 git 状态为准。
