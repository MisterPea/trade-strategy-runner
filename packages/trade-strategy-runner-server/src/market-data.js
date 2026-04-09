export const DEFAULT_MARKET_DATA_SOURCE = "@misterpea/trade-strategy-runner";

export function normalizeMarketDataEvent(message) {
  const sourceMode = message.sourceMode === "historical" ? "historical" : "live";
  const metadata = message.metadata ?? {};

  return {
    sourceMode,
    service: message.service ?? message.topic ?? "UNKNOWN_SERVICE",
    topic: message.topic ?? message.service ?? "UNKNOWN_TOPIC",
    symbol: message.symbol ?? message.payload?.symbol ?? null,
    receivedAt: message.receivedAt ?? new Date().toISOString(),
    sequence: message.sequence ?? null,
    payload: message.payload ?? message.data ?? {},
    raw: message.raw ?? null,
    metadata: {
      source: metadata.source ?? message.source ?? DEFAULT_MARKET_DATA_SOURCE,
      sessionId: metadata.sessionId ?? message.sessionId ?? null
    }
  };
}

export class MarketDataIngestAdapter {
  constructor() {
    this.handlers = new Set();
  }

  subscribe(handler) {
    this.handlers.add(handler);

    return () => {
      this.handlers.delete(handler);
    };
  }

  publish(message) {
    const normalized = normalizeMarketDataEvent(message);
    for (const handler of this.handlers) {
      handler(normalized);
    }
    return normalized;
  }

  async close() {}
}

export class InMemoryMarketDataIngestAdapter extends MarketDataIngestAdapter {}

export class ZeroMqTopicIngestAdapter extends MarketDataIngestAdapter {
  constructor({ connector } = {}) {
    super();
    this.connector = connector ?? null;
    this.unsubscribeConnector = null;
  }

  async connect(subscriptions = []) {
    if (!this.connector?.subscribe) {
      return;
    }

    this.unsubscribeConnector = await this.connector.subscribe(subscriptions, (message) => {
      this.publish(message);
    });
  }

  async close() {
    if (typeof this.unsubscribeConnector === "function") {
      this.unsubscribeConnector();
      this.unsubscribeConnector = null;
    }

    if (typeof this.connector?.close === "function") {
      await this.connector.close();
    }
  }
}

export function resolveIngestAdapter(options = {}) {
  if (options.ingestAdapter) {
    return options.ingestAdapter;
  }

  if (typeof options.createIngestAdapter === "function") {
    return options.createIngestAdapter({
      defaults: options.defaults ?? {}
    });
  }

  return new InMemoryMarketDataIngestAdapter();
}
