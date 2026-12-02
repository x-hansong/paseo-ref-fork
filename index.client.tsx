import type { PluginClientContext } from "@getpaseo/plugin/client";
import {
  LINEAGE_CARD_KIND,
  LINEAGE_CARD_VERSION,
  TURN_BAR_KIND,
  TURN_BAR_VERSION,
  lineageCardDataSchema,
  turnBarDataSchema,
} from "./shared/contracts";
import { RefForkScreen } from "./client/fork-screen";
import { RefForkSettingsScreen } from "./client/settings";
import {
  ForkLineageCardRow,
  createTurnForkBarRenderer,
} from "./client/timeline-rows";

function parseSlashArgs(raw: string): {
  instant: boolean;
  contextMode: "focused" | "recent" | "full" | "";
  providerHint: string;
  profileHint: string;
  instruction: string;
} {
  let rest = raw.trim();
  let instant = false;
  let contextMode: "focused" | "recent" | "full" | "" = "";

  // Consume leading flags in any order: --go, --focused, --recent, --full.
  while (rest.startsWith("--")) {
    const spaceIdx = rest.indexOf(" ");
    const flag = (spaceIdx === -1 ? rest : rest.slice(0, spaceIdx)).toLowerCase();
    const after = spaceIdx === -1 ? "" : rest.slice(spaceIdx + 1).trim();
    if (flag === "--go") {
      instant = true;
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
    } else {
      break;
    }
  }

  if (!rest) {
    return { instant, contextMode, providerHint: "", profileHint: "", instruction: "" };
  }

  const spaceIdx = rest.indexOf(" ");
  const firstToken = spaceIdx === -1 ? rest : rest.slice(0, spaceIdx);
  const trailing = spaceIdx === -1 ? "" : rest.slice(spaceIdx + 1).trim();

  if (firstToken.startsWith("@") && firstToken.length > 1) {
    return {
      instant,
      contextMode,
      providerHint: "",
      profileHint: firstToken.slice(1),
      instruction: trailing,
    };
  }

  if (firstToken.includes("/")) {
    return {
      instant,
      contextMode,
      providerHint: firstToken,
      profileHint: "",
      instruction: trailing,
    };
  }

  return { instant, contextMode, providerHint: "", profileHint: "", instruction: rest };
}

export default function contribute(client: PluginClientContext) {
  const cleanups: Array<() => void> = [];

  cleanups.push(
    client.addScreen({
      id: "ref-fork",
      title: "Reference Fork",
      Component: RefForkScreen,
    }),
  );

  cleanups.push(
    client.addSettingsScreen({
      id: "ref-fork-settings",
      title: "Reference Fork",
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
      title: "Reference Fork",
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
      description: "Reference Fork current session (Orca-style lazy external memory + cross-model)",
      argumentHint: "[--go] [--focused|--recent|--full] [provider/model | @profile] [instruction]",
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
            ...(parsed.providerHint ? { providerHint: parsed.providerHint } : {}),
            ...(parsed.profileHint ? { profileHint: parsed.profileHint } : {}),
            ...(parsed.instruction ? { instruction: parsed.instruction } : {}),
          },
        });
      },
    }),
  );

  return () => {
    for (const remove of cleanups) {
      remove();
    }
  };
}
