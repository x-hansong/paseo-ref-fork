import type {
  PluginHookContext,
  PluginHookEvents,
  PluginSettings,
} from "@getpaseo/plugin/server";
import {
  TURN_BAR_KIND,
  TURN_BAR_VERSION,
  turnBarDataSchema,
} from "../shared/contracts";
import {
  DEFAULT_REF_FORK_SETTINGS,
  type refForkSettingsSchema,
} from "../shared/settings";

type SettingsHandle = PluginSettings<typeof refForkSettingsSchema>;

/**
 * Appends a lightweight Reference Fork trigger row at the end of each completed turn,
 * allowing the user to trigger a cutoff Reference Fork directly from any turn in the timeline.
 *
 * Uses a per-agent turn-start sequence guard so a delayed write never lands inside the next turn.
 */
export class PerTurnForkBarPublisher {
  private readonly settings: SettingsHandle;
  private enabled: boolean = DEFAULT_REF_FORK_SETTINGS.showPerTurnBar;
  private ready: Promise<void> = Promise.resolve();
  private stopSettings: (() => void) | null = null;
  private stopped = false;
  private notified = false;
  private readonly turnStarts = new Map<string, number>();
  private counter = 0;

  constructor(settings: SettingsHandle) {
    this.settings = settings;
  }

  start(): void {
    this.ready = this.settings
      .read()
      .then((state) => {
        if (!this.stopped && !this.notified && state.status === "ready") {
          this.enabled = state.values.showPerTurnBar;
        }
      })
      .catch(() => undefined);

    try {
      this.stopSettings = this.settings.subscribe((state) => {
        this.notified = true;
        if (state.status === "ready") {
          this.enabled = state.values.showPerTurnBar;
        }
      });
    } catch {
      this.stopSettings = null;
    }
  }

  dispose(): void {
    this.stopped = true;
    this.stopSettings?.();
    this.stopSettings = null;
    this.turnStarts.clear();
  }

  onTurnBefore(event: PluginHookEvents["agent.turn.before"]): void {
    this.turnStarts.set(event.agent.id, ++this.counter);
  }

  onAgentArchived(agentId: string): void {
    this.turnStarts.delete(agentId);
  }

  async onTurnAfter(
    event: PluginHookEvents["agent.turn.after"],
    context: PluginHookContext,
  ): Promise<void> {
    if (event.agent.background) return;
    if (event.outcome.kind === "canceled") return;

    const agentId = event.agent.id;
    const startToken = this.turnStarts.get(agentId);

    await this.ready;
    if (this.stopped || !this.enabled) return;
    if (this.turnStarts.get(agentId) !== startToken) return;

    const handle = context.paseo.agents.ref(agentId);
    let cutoffSeq = 0;
    try {
      const tail = await handle.timeline.refetch({
        direction: "tail",
        limit: 5,
        projection: "projected",
      });
      if (tail.entries.length === 0) return;

      // Avoid duplicating if the last entry is already our turn bar.
      const lastEntry = tail.entries[tail.entries.length - 1]!;
      if (
        lastEntry.item.type === "plugin" &&
        lastEntry.item.kind === TURN_BAR_KIND
      ) {
        return;
      }

      cutoffSeq = lastEntry.seqEnd;
    } catch {
      return;
    }

    // Re-check that no newer turn started while we fetched the tail.
    if (this.stopped || this.turnStarts.get(agentId) !== startToken) return;

    const createdAt = new Date().toISOString();
    const data = turnBarDataSchema.parse({
      turnId: event.turnId,
      cutoffSeq,
      createdAt,
    });

    const rowId = event.turnId
      ? `rfork-turn-${event.turnId}`
      : `rfork-seq-${cutoffSeq}`;

    try {
      await handle.timeline.append({
        type: "plugin",
        id: rowId,
        kind: TURN_BAR_KIND,
        version: TURN_BAR_VERSION,
        data,
      });
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      if (!/unknown agent|not found|unsupported/i.test(msg)) {
        console.error("[paseo-ref-fork] failed to append turn bar:", msg);
      }
    }
  }
}
