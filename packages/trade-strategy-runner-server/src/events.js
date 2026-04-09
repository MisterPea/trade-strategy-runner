import { nowIso } from "./utils.js";

const RUN_EVENT_TYPES = new Set([
  "run.started",
  "market.data",
  "strategy.log",
  "strategy.metric",
  "strategy.signal",
  "strategy.order",
  "strategy.state",
  "run.error",
  "run.completed",
  "run.stopped"
]);

export function createRunEvent(runId, type, data = {}) {
  if (!RUN_EVENT_TYPES.has(type)) {
    throw new Error(`Unsupported run event type: ${type}`);
  }

  return {
    eventId: `${runId}:${Date.now()}:${Math.random().toString(16).slice(2, 8)}`,
    runId,
    type,
    timestamp: nowIso(),
    data
  };
}

export function serializeSseEvent(event) {
  return `event: ${event.type}\nid: ${event.eventId}\ndata: ${JSON.stringify(event)}\n\n`;
}
