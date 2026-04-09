import { EventEmitter } from "node:events";

import { RunnerError } from "./errors.js";
import { createRunEvent } from "./events.js";
import { normalizeMarketDataEvent, resolveIngestAdapter } from "./market-data.js";
import { RunStore } from "./run-store.js";
import { StrategySupervisor } from "./supervisor.js";

export class RunnerService {
  constructor(options = {}) {
    const { defaults = {} } = options;
    this.runStore = new RunStore();
    this.eventBus = new EventEmitter();
    this.ingestAdapter = resolveIngestAdapter(options);
    this.marketSubscription = this.ingestAdapter.subscribe((message) => {
      this.forwardMarketData(message);
    });
    this.supervisor = new StrategySupervisor({
      defaults,
      onEvent: (runId, event) => {
        this.eventBus.emit(runId, event);
      },
      onRunStateChange: (runId, run) => {
        this.runStore.update(runId, run);
      }
    });
  }

  async configureSubscriptions(subscriptions = []) {
    if (typeof this.ingestAdapter.connect === "function") {
      await this.ingestAdapter.connect(subscriptions);
    }
  }

  async createRun(config) {
    if (!config?.strategyPath) {
      throw new RunnerError("STRATEGY_PATH_REQUIRED", "startRun requires strategyPath");
    }

    const run = await this.supervisor.startRun(config);
    this.runStore.create(run);
    return this.getRun(run.runId);
  }

  getRun(runId) {
    const run = this.runStore.get(runId);
    if (!run) {
      throw new RunnerError("RUN_NOT_FOUND", `Run not found: ${runId}`, { runId }, 404);
    }

    return run;
  }

  listRuns() {
    return this.runStore.list();
  }

  stopRun(runId) {
    const run = this.getRun(runId);
    const stopped = this.supervisor.stopRun(runId);
    if (!stopped) {
      return run;
    }

    const next = this.runStore.update(runId, {
      ...run,
      status: "stopping"
    });

    return next;
  }

  subscribeToRunEvents(runId, handler) {
    this.getRun(runId);
    this.eventBus.on(runId, handler);

    return () => {
      this.eventBus.off(runId, handler);
    };
  }

  forwardMarketData(message) {
    const normalized = normalizeMarketDataEvent(message);

    for (const run of this.listRuns()) {
      if (!this.#matchesRunMarketConfig(run, normalized)) {
        continue;
      }

      this.eventBus.emit(run.runId, createRunEvent(run.runId, "market.data", normalized));
      this.supervisor.sendMarketData(run.runId, normalized);
    }
  }

  async close() {
    this.marketSubscription?.();
    await this.supervisor.stopAll();
    await this.ingestAdapter.close();
    this.eventBus.removeAllListeners();
  }

  #matchesRunMarketConfig(run, marketEvent) {
    const runMode = run.mode === "papertrade" ? "live" : "historical";
    if (marketEvent.sourceMode !== runMode) {
      return false;
    }

    const requestedSession = run.marketData?.sessionId ?? null;
    if (!requestedSession) {
      return true;
    }

    return marketEvent.metadata.sessionId === requestedSession;
  }
}
