# Reference Fork (`paseo-ref-fork`)

A [Paseo](https://paseo.sh) plugin that forks any turn of an existing conversation into a fresh, independent agent session with **lazy read-only external memory** instead of dumping the entire parent transcript into the new context window.

Works across different model providers, Paseo agent profiles, and workspace modes (`same` workspace, another `existing` workspace, a new `local` directory workspace, or a new Git `worktree`), including multi-generation forks.

## Screenshots

### Forked Session Timeline (Lineage Card, Lazy External Memory & Per-Turn Ref Fork Bar)

![Reference Fork Timeline](assets/screenshot-timeline.png)

### Turn Cutoff Picker & Language Toggle

![Reference Fork Turn Picker](assets/screenshot-fork-turns.png)

### Cross-Model Switching, Context Modes & Silent Standby

![Reference Fork Options](assets/screenshot-fork-options.png)

## Features

- **Mobile-first Reference Fork screen & remembered choices**: Places the instruction box, quick `Send now / Standby` toggle, and primary submit button right at the top of the screen, with a compact configuration summary below that opens focused modals for cutoff turn, target model/profile, workspace, and handoff behavior. Your last submitted UI choices are saved daemon-side in `<PASEO_HOME>/plugin-data/paseo-ref-fork/last-selection.json` (with safe fallbacks and a one-tap **Reset** button) without modifying host plugin settings.
- **Fork from any completed turn**: Trigger from the inline per-turn Ref Fork bar, `/rfork`, or the Command Center.
- **One-click `Copy Ref` per turn**: Click **Copy Ref** next to **Ref Fork** at the end of any turn to snapshot that session up to the clicked turn and copy a clean Markdown reference (turn content + Paseo Agent ID + read-only snapshot path) ready to paste into another session.
- **Lazy context handoff (`recent` by default)**:
  - `recent` (default): Inlines the cutoff turn verbatim within a configurable character budget (stripping any nested prior Reference Fork boilerplate on multi-generation forks) alongside lazy external memory.
  - `focused`: Pure reference only — sends parent session metadata, memory pointer, and your fork instruction with zero cutoff-turn excerpt.
  - `full`: Pure reference prompt instructing the new agent to inspect parent history on demand before continuing.
- **Low-overhead read-only parent memory (two modes)**: Scoped only to Reference Forked agents via `agent.open.before` (zero overhead on regular sessions):
  - **File-only zero-tool mode (`file-only`, default)**: Injects **0 tools**; exports `index.md` (with exact `Lstart-Lend` line ranges per turn) alongside `parent-transcript.md` so the agent reads history via its native file/search tools.
  - **Single compact tool (`tool`)**: Injects one unified `parent_memory` tool (`action: "list" | "search" | "read"`) for strict workspace sandboxes that cannot read `~/.paseo`, omitting `ancestorIndex` for single-generation forks.
- **Silent standby mode (zero initial tokens)**: Optionally mount the handoff context directly into the new session's system prompt via `agent.open.before` without sending an initial turn — open the idle tab, review the lineage card, and type your own first message when ready (or pre-fill draft text into the composer).
- **Cross-provider, profile, reasoning effort & cross-workspace switching**: Switch provider, model, reasoning effort (`thinkingOptionId`), session mode, or Paseo agent profile when forking (including overriding reasoning effort on the current model or a profile), and target either the current workspace, another existing workspace on the host, a newly created local directory workspace (any folder, no Git required), or a new Git worktree.
- **Read-only Markdown index & transcript**: Writes `index.md` (turn line-range index) and `parent-transcript.md` alongside `snapshot.json` under `<PASEO_HOME>/plugin-data/paseo-ref-fork/snapshots/`.
- **Top-of-timeline lineage card**: Clearly displays the source session, cutoff turn, lineage depth, and external-memory status in the new session.

## Requirements

- Paseo `>= 0.18.2`
- Plugins enabled on the target Paseo daemon (`pluginsEnabled: true`)

## Installation

Install directly from GitHub on your Paseo daemon:

```bash
paseo plugin add git:x-hansong/paseo-ref-fork
```

Verify that the plugin is running:

```bash
paseo plugin ls
```

## Usage

### Slash command (`/rfork`)

Run `/rfork` inside any active agent composer:

```text
/rfork [--go] [--standby] [--file-only|--tool] [--focused|--recent|--full] [--thinking=<id>] [provider/model | @profile] [instruction]
```

Examples:

- `/rfork` — Open the Reference Fork screen with the Turn Picker.
- `/rfork --go Fix the failing unit test` — Immediately fork from the latest turn with your instruction.
- `/rfork --go --standby` — Create an idle standby session with parent memory mounted (zero initial turn).
- `/rfork --go --file-only` — Fork in zero-tool file-only mode (`index.md` + `parent-transcript.md`).
- `/rfork --go codex/gpt-5.4 Review the recent refactor` — Immediately fork into another provider/model.
- `/rfork --go --thinking=high codex/gpt-5.4 Review the recent refactor` — Fork with an explicit reasoning effort level.
- `/rfork --go @reviewer Audit the diff since main` — Fork using a configured Paseo profile.
- `/rfork --recent Continue from the last step` — Open with `recent` context mode preselected.

### Inline per-turn bar & Command Center

- Click **Ref Fork** on the inline bar at the end of any completed turn to fork from that exact turn.
- Open the Command Center (`Cmd+K` / `Ctrl+K`) inside an agent and run **Reference Fork**.

### Settings

Configure defaults under **Settings > Plugins > Reference Fork**:

- UI language (`Auto` following Paseo, `English`, or `简体中文`), also switchable directly on the Reference Fork screen
- Show per-turn Ref Fork trigger bar
- Default workspace mode (`same` or `worktree`)
- Default launch intent (`continue` or `standby`)
- External memory access mode (`file-only` zero injected tools by default, or `tool` single compact tool)
- Default context mode (`recent` by default, `focused`, or `full`) and `recent` character budget
- Export `index.md` & `parent-transcript.md`

## Development

```bash
npm install
npm run typecheck
paseo plugin install /absolute/path/to/paseo-ref-fork
paseo plugin reload paseo-ref-fork
paseo plugin logs paseo-ref-fork
```

## Privacy & Data Flow

- Snapshots are stored locally under `<PASEO_HOME>/plugin-data/paseo-ref-fork/snapshots/`, and your last UI fork selection is stored under `<PASEO_HOME>/plugin-data/paseo-ref-fork/last-selection.json`.
- The plugin makes no external network requests itself.
- When a forked agent runs, the handoff prompt and any parent-turn excerpts retrieved via `parent_memory` (or read from exported snapshot files in `file-only` mode) are sent to the target agent's configured model provider.

## License

MIT
