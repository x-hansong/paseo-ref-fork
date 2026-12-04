import type { PluginClientContext } from "@getpaseo/plugin/client";
import {
  LINEAGE_CARD_KIND,
  LINEAGE_CARD_VERSION,
  TURN_BAR_KIND,
  TURN_BAR_VERSION,
  lineageCardDataSchema,
  turnBarDataSchema,
} from "./shared/contracts";
import { createRefForkScreen } from "./client/fork-screen";
import { refForkMessages } from "./client/i18n";
import { RefForkSettingsScreen } from "./client/settings";
import {
  ForkLineageCardRow,
  createTurnForkBarRenderer,
} from "./client/timeline-rows";

function parseSlashArgs(raw: string): {
  instant: boolean;
  contextMode: "focused" | "recent" | "full" | "";
  memoryAccessMode: "tool" | "file-only" | "";
  intent: "continue" | "standby" | "";
  thinkingOptionId: string;
  providerHint: string;
  profileHint: string;
  instruction: string;
} {
  let rest = raw.trim();
  let instant = false;
  let contextMode: "focused" | "recent" | "full" | "" = "";
  let memoryAccessMode: "tool" | "file-only" | "" = "";
  let intent: "continue" | "standby" | "" = "";
  let thinkingOptionId = "";

  // Consume leading flags in any order: --go, --standby, --focused, --recent, --full, --file-only, --tool, --thinking=<id>.
  while (rest.startsWith("--")) {
    const spaceIdx = rest.indexOf(" ");
    const rawFlag = spaceIdx === -1 ? rest : rest.slice(0, spaceIdx);
    const flag = rawFlag.toLowerCase();
    const after = spaceIdx === -1 ? "" : rest.slice(spaceIdx + 1).trim();
    if (flag === "--go") {
      instant = true;
      rest = after;
    } else if (flag === "--standby") {
      intent = "standby";
      rest = after;
    } else if (flag === "--focused") {
      contextMode = "focused";
      rest = after;
    } else if (flag === "--recent") {
      contextMode = "recent";
      rest = after;
    } else if (flag === "--full") {
      contextMode = "full";
      rest = after;
    } else if (flag === "--file-only") {
      memoryAccessMode = "file-only";
      rest = after;
    } else if (flag === "--tool") {
      memoryAccessMode = "tool";
      rest = after;
    } else if (flag.startsWith("--thinking=")) {
      const value = rawFlag.slice("--thinking=".length).trim();
      if (value) thinkingOptionId = value;
      rest = after;
    } else if (flag === "--thinking") {
      if (!after) {
        rest = "";
        break;
      }
      const nextSpace = after.indexOf(" ");
      const value = (nextSpace === -1 ? after : after.slice(0, nextSpace)).trim();
      if (value) thinkingOptionId = value;
      rest = nextSpace === -1 ? "" : after.slice(nextSpace + 1).trim();
    } else {
      break;
    }
  }

  if (!rest) {
    return {
      instant,
      contextMode,
      memoryAccessMode,
      intent,
      thinkingOptionId,
      providerHint: "",
      profileHint: "",
      instruction: "",
    };
  }

  const spaceIdx = rest.indexOf(" ");
  const firstToken = spaceIdx === -1 ? rest : rest.slice(0, spaceIdx);
  const trailing = spaceIdx === -1 ? "" : rest.slice(spaceIdx + 1).trim();

  if (firstToken.startsWith("@") && firstToken.length > 1) {
    return {
      instant,
      contextMode,
      memoryAccessMode,
      intent,
      thinkingOptionId,
      providerHint: "",
      profileHint: firstToken.slice(1),
      instruction: trailing,
    };
  }

  if (firstToken.includes("/")) {
    return {
      instant,
      contextMode,
      memoryAccessMode,
      intent,
      thinkingOptionId,
      providerHint: firstToken,
      profileHint: "",
      instruction: trailing,
    };
  }

  return {
    instant,
    contextMode,
    memoryAccessMode,
    intent,
    thinkingOptionId,
    providerHint: "",
    profileHint: "",
    instruction: rest,
  };
}

export default function contribute(client: PluginClientContext) {
  const cleanups: Array<() => void> = [];
  const pendingTimers = new Set<ReturnType<typeof setTimeout>>();

  const prepareStandbyComposer = (agentId: string, draftText?: string) => {
    let attempts = 0;
    const maxAttempts = 15;

    const tryAttach = () => {
      const target = client.composers({ agentId })[0];
      if (target) {
        if (draftText) {
          target.setPrompt(draftText);
        }
        void target.focus().catch(() => {});
        return;
      }
      attempts += 1;
      if (attempts >= maxAttempts) return;
      const timer = setTimeout(() => {
        pendingTimers.delete(timer);
        tryAttach();
      }, 120);
      pendingTimers.add(timer);
    };

    const initialTimer = setTimeout(() => {
      pendingTimers.delete(initialTimer);
      tryAttach();
    }, 80);
    pendingTimers.add(initialTimer);
  };

  cleanups.push(
    client.addScreen({
      id: "ref-fork",
      title: refForkMessages.message("pluginTitle"),
      Component: createRefForkScreen(prepareStandbyComposer),
    }),
  );

  cleanups.push(
    client.addSettingsScreen({
      id: "ref-fork-settings",
      title: refForkMessages.message("pluginTitle"),
      icon: "GitFork",
      Component: RefForkSettingsScreen,
    }),
  );

  cleanups.push(
    client.addTimelineRenderer({
      kind: TURN_BAR_KIND,
      version: TURN_BAR_VERSION,
      schema: turnBarDataSchema,
      Component: createTurnForkBarRenderer((input) => client.openScreen(input)),
    }),
  );

  cleanups.push(
    client.addTimelineRenderer({
      kind: LINEAGE_CARD_KIND,
      version: LINEAGE_CARD_VERSION,
      schema: lineageCardDataSchema,
      Component: ForkLineageCardRow,
    }),
  );

  cleanups.push(
    client.addCommandCenterItem({
      id: "ref-fork-agent",
      title: refForkMessages.message("pluginTitle"),
      icon: "GitFork",
      keywords: ["fork", "rfork", "handoff", "branch", "分叉", "转交"],
      context: "agent",
      onSelect({ agent, workspace, openScreen }) {
        openScreen({
          screenId: "ref-fork",
          params: {
            agentId: agent.id,
            workspaceId: workspace.id,
          },
        });
      },
    }),
  );

  cleanups.push(
    client.addSlashCommand({
      name: "rfork",
      description: refForkMessages.message("slashDescription"),
      argumentHint:
        "[--go] [--standby] [--file-only|--tool] [--focused|--recent|--full] [--thinking=<id>] [provider/model | @profile] [instruction]",
      context: "agent",
      onSubmit({ args, agent, workspace, openScreen }) {
        const parsed = parseSlashArgs(args);
        openScreen({
          screenId: "ref-fork",
          params: {
            agentId: agent.id,
            workspaceId: workspace.id,
            ...(parsed.instant ? { autoRun: "1" } : {}),
            ...(parsed.contextMode ? { contextMode: parsed.contextMode } : {}),
            ...(parsed.memoryAccessMode ? { memoryAccessMode: parsed.memoryAccessMode } : {}),
            ...(parsed.intent ? { intent: parsed.intent } : {}),
            ...(parsed.thinkingOptionId ? { thinkingOptionId: parsed.thinkingOptionId } : {}),
            ...(parsed.providerHint ? { providerHint: parsed.providerHint } : {}),
            ...(parsed.profileHint ? { profileHint: parsed.profileHint } : {}),
            ...(parsed.instruction ? { instruction: parsed.instruction } : {}),
          },
        });
      },
    }),
  );

  return () => {
    for (const timer of pendingTimers) {
      clearTimeout(timer);
    }
    pendingTimers.clear();
    for (const remove of cleanups) {
      remove();
    }
  };
}
