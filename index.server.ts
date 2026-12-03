import type { PluginServerContext } from "@getpaseo/plugin/server";
import {
  REF_FORK_LABEL_KEY,
  clearLastSelectionRpc,
  copyTurnRefRpc,
  createRefForkRpc,
  inspectTurnsRpc,
  readSnapshotPreviewRpc,
} from "./shared/contracts";
import { refForkSettings } from "./shared/settings";
import {
  handleClearLastSelection,
  handleCopyTurnRef,
  handleCreateRefFork,
  handleInspectTurns,
  handleReadSnapshotPreview,
} from "./server/fork";
import { buildSystemPromptReminder } from "./server/prompt";
import { loadStandbyContext } from "./server/storage";
import { getParentMemoryTools, parseLineage } from "./server/tools";
import { PerTurnForkBarPublisher } from "./server/turn-bar";

export default function contribute(server: PluginServerContext) {
  const settings = server.registerSettings(refForkSettings);

  // 1. Register RPC handlers for inspecting parent turns, creating a Reference Fork, and previewing snapshots.
  server.handle(inspectTurnsRpc, (input, context) => handleInspectTurns(input, context));
  server.handle(createRefForkRpc, (input, context) =>
    handleCreateRefFork(input, context, settings),
  );
  server.handle(readSnapshotPreviewRpc, (input) => handleReadSnapshotPreview(input));
  server.handle(copyTurnRefRpc, (input, context) =>
    handleCopyTurnRef(input, context, settings),
  );
  server.handle(clearLastSelectionRpc, (input) => handleClearLastSelection(input));

  // 2. Dynamically attach external-memory tool (or zero tools in file-only mode) & compact reminder ONLY to Reference Forked agents.
  const removeOpenHook = server.addHook("agent.open.before", async ({ request }) => {
    if (request.purpose === "history" || request.background) return;

    const lineage = parseLineage(request.metadata);
    const hasLabel = request.labels[REF_FORK_LABEL_KEY] === "true";
    if (!lineage && !hasLabel) return;

    const ancestorCount = lineage?.ancestors.length ?? 1;
    const primaryAncestor = lineage?.ancestors[0];
    const memoryAccessMode = lineage?.memoryAccessMode ?? "tool";

    const standbyContext = lineage?.standbyContextPath
      ? await loadStandbyContext(lineage.standbyContextPath)
      : null;
    const systemInjection =
      standbyContext ??
      buildSystemPromptReminder({
        ancestorCount,
        memoryAccessMode,
        indexPath: primaryAncestor?.indexPath ?? null,
        transcriptPath: primaryAncestor?.transcriptPath ?? null,
      });

    const injectedTools =
      memoryAccessMode === "file-only" ? [] : getParentMemoryTools(ancestorCount);

    return {
      ...request,
      appendSystemPrompt: [...(request.appendSystemPrompt ?? []), systemInjection],
      ...(injectedTools.length > 0 ? { tools: [...request.tools, ...injectedTools] } : {}),
    };
  });

  // 3. Optionally append a subtle per-turn Ref Fork trigger row after each completed turn.
  const turnBarPublisher = new PerTurnForkBarPublisher(settings);
  turnBarPublisher.start();

  const removeTurnBefore = server.addHook("agent.turn.before", async (event) => {
    turnBarPublisher.onTurnBefore(event);
  });
  const removeTurnAfter = server.addHook("agent.turn.after", async (event, context) => {
    await turnBarPublisher.onTurnAfter(event, context);
  });
  const removeArchiveAfter = server.addHook("agent.archive.after", async (event) => {
    turnBarPublisher.onAgentArchived(event.agent.id);
  });

  return () => {
    turnBarPublisher.dispose();
    removeOpenHook();
    removeTurnBefore();
    removeTurnAfter();
    removeArchiveAfter();
  };
}
