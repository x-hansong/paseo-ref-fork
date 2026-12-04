# Reference Fork

Reference Fork creates a fresh, independent Paseo agent session from any completed turn of an existing conversation without pasting the full parent transcript into the new context window. It works across different model providers, profiles, and workspace modes.

## How it works

When you start a Reference Fork, the plugin captures the source session's timeline up to the selected turn, saves a read-only local snapshot, and launches a new agent with:

- A compact handoff prompt tailored to the chosen context mode:
  - `recent` (default): inlines the cutoff turn verbatim within the configured character budget (stripping prior Reference Fork wrapper boilerplate on multi-generation forks) alongside lazy external memory.
  - `focused`: pure reference only — includes parent session metadata, memory pointer, and your fork instruction without any cutoff-turn excerpt.
  - `full`: pure reference prompt that instructs the new agent to inspect parent history on demand before continuing.
- Flexible target workspace placement: open a new tab in the current workspace (`same`), fork into another existing active workspace (`existing`), create a new local directory workspace for any folder (`local`, Git not required), or branch off a new Git `worktree`.
- Workspace-as-source-of-truth instructions when working on code or local files (and clearly distinguishing target vs. source directories on cross-workspace forks), plus automatic session titles derived from your fork instruction when no custom title is entered.
- Two read-only external-memory access modes (attached only to Reference Forked agents via `agent.open.before`):
  - `file-only` (default): injects zero tools and exports `index.md` (with exact turn line ranges) alongside `parent-transcript.md` so the agent reads prior turns using its native file and search tools.
  - `tool`: attaches one compact `parent_memory` tool (`action: list | search | read`) for strict workspace sandboxes, omitting `ancestorIndex` for single-generation forks to keep tool-definition token overhead minimal.
- Optional cleaned Markdown index (`index.md`) and transcript (`parent-transcript.md`) files alongside `snapshot.json` (always written in `file-only` mode).
- A lineage card at the top of the new agent's timeline linking back to the source session and cutoff turn.
- Optional silent standby mode: skips sending an initial turn and instead injects the handoff reference via `agent.open.before`, leaving the new session idle with zero initial token usage until you send your first message.
- Mobile-first fork screen with remembered selections: puts the instruction input, quick send/standby toggle, and primary action button at the top of the screen, followed by compact summary rows that open focused modals for cutoff turn, target model/profile/reasoning effort, workspace, and handoff options. Successful UI submissions save the chosen model/profile, reasoning effort, relative workspace mode (`same` or `worktree`), context mode, memory access mode, and intent in `<PASEO_HOME>/plugin-data/paseo-ref-fork/last-selection.json`, with automatic fallback when an option is no longer available and a one-tap reset to plugin defaults.

You can trigger a Reference Fork from any completed turn using the inline per-turn Ref Fork row, through the `/rfork` slash command (with optional `--go`, `--standby`, `--file-only`, `--tool`, `--focused`, `--recent`, `--full`, `--thinking=<id>`, `provider/model`, or `@profile` arguments), or from the Command Center. You can also click **Copy Ref** next to **Ref Fork** on any completed turn to write a read-only snapshot through that turn and copy a formatted reference (turn content, Paseo Agent ID, and snapshot file paths) to paste into another session.

## Setup

Requires Paseo 0.18.2 or later with plugins enabled on the target daemon. No external accounts, API keys, or external CLI tools are required.

Configurable host settings under Settings > Plugins > Reference Fork include:

- Interface language (follow Paseo's app language, English, or Simplified Chinese).
- Whether to append an inline Ref Fork trigger row after each completed turn.
- Default workspace mode (`same` workspace or new `worktree`).
- Default launch intent (`continue` immediately or `standby` ready).
- Default external-memory access mode (`file-only` zero injected tools by default, or `tool` single compact tool).
- Default context mode (`recent` by default, `focused`, or `full`) and character budget for `recent` mode.
- Whether to export fallback `index.md` and `parent-transcript.md` files alongside `snapshot.json` (always enabled in `file-only` mode).

## Capabilities, data access, and limits

- Reads the source agent's Paseo timeline, active workspaces, daemon agent profiles, and provider catalog on the local daemon.
- Writes read-only snapshots under `<PASEO_HOME>/plugin-data/paseo-ref-fork/snapshots/` and remembers the last UI fork selection in `<PASEO_HOME>/plugin-data/paseo-ref-fork/last-selection.json`.
- Does not make direct external network requests. However, the handoff prompt and any parent-turn excerpts returned by the external-memory tools are sent to the target agent's configured model provider when the new session runs.
- Mid-conversation forks truncate parent conversation memory to the selected turn without reverting files on disk; the handoff prompt directs the new agent to treat workspace files and git state as authoritative.
