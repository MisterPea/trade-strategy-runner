import { RunnerHttpServer } from "./http-server.js";
import {
  DEFAULT_MARKET_DATA_SOURCE,
  InMemoryMarketDataIngestAdapter,
  MarketDataIngestAdapter,
  ZeroMqTopicIngestAdapter,
  normalizeMarketDataEvent,
  resolveIngestAdapter
} from "./market-data.js";
import { RunnerService } from "./service.js";

export {
  DEFAULT_MARKET_DATA_SOURCE,
  InMemoryMarketDataIngestAdapter,
  MarketDataIngestAdapter,
  RunnerHttpServer,
  RunnerService,
  ZeroMqTopicIngestAdapter,
  normalizeMarketDataEvent,
  resolveIngestAdapter
};

export function createRunnerServer(options = {}) {
  const service = options.service ?? new RunnerService(options);
  const httpServer = new RunnerHttpServer({ ...options, service });

  return {
    service,
    httpServer,
    async listen(serverOptions) {
      await httpServer.listen(serverOptions);
      return this;
    },
    async close() {
      await httpServer.close();
      await service.close();
    },
    get baseUrl() {
      return httpServer.baseUrl;
    }
  };
}
