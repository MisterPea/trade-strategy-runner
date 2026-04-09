export type StrategyLanguage = "javascript" | "python";
export type RunnerMode = "historical" | "papertrade";
export type SourceMode = "live" | "historical";

export interface MarketDataEvent {
  sourceMode: SourceMode;
  service: string;
  topic: string;
  symbol: string | null;
  receivedAt: string;
  sequence: string | number | null;
  payload: Record<string, unknown>;
  raw: unknown;
  metadata: {
    source: string;
    sessionId: string | null;
  };
}

export interface MarketDataSubscription {
  topic?: string;
  service?: string;
  sourceMode?: SourceMode;
  [key: string]: unknown;
}

export interface MarketDataIngestContext {
  defaults: {
    pythonPath?: string;
  };
}

export interface MarketDataIngestAdapterLike {
  subscribe(handler: (event: MarketDataEvent) => void): () => void;
  publish?(message: Record<string, unknown>): MarketDataEvent;
  connect?(subscriptions?: MarketDataSubscription[]): Promise<void>;
  close(): Promise<void>;
}

export interface RunEvent<T = Record<string, unknown>> {
  eventId: string;
  runId: string;
  type:
    | "run.started"
    | "market.data"
    | "strategy.log"
    | "strategy.metric"
    | "strategy.signal"
    | "strategy.order"
    | "strategy.state"
    | "run.error"
    | "run.completed"
    | "run.stopped";
  timestamp: string;
  data: T;
}

export interface StartRunRequest {
  strategyPath: string;
  language?: StrategyLanguage;
  mode: RunnerMode;
  config?: Record<string, unknown>;
  marketData?: Record<string, unknown>;
  pythonPath?: string;
}

export interface RunRecord {
  runId: string;
  status: string;
  language: StrategyLanguage;
  mode: RunnerMode;
  strategyPath: string;
  pythonPath: string | null;
  config: Record<string, unknown>;
  marketData: Record<string, unknown>;
  startedAt: string;
  stoppedAt: string | null;
  exitCode: number | null;
  error: unknown;
}

export class MarketDataIngestAdapter {
  subscribe(handler: (event: MarketDataEvent) => void): () => void;
  publish(message: Record<string, unknown>): MarketDataEvent;
  close(): Promise<void>;
}

export class InMemoryMarketDataIngestAdapter extends MarketDataIngestAdapter {}

export class ZeroMqTopicIngestAdapter extends MarketDataIngestAdapter {
  constructor(options?: { connector?: unknown });
  connect(subscriptions?: MarketDataSubscription[]): Promise<void>;
  close(): Promise<void>;
}

export class RunnerService {
  constructor(options?: {
    defaults?: { pythonPath?: string };
    ingestAdapter?: MarketDataIngestAdapterLike;
    createIngestAdapter?: (context: MarketDataIngestContext) => MarketDataIngestAdapterLike;
  });
  configureSubscriptions(subscriptions?: MarketDataSubscription[]): Promise<void>;
  createRun(config: StartRunRequest): Promise<RunRecord>;
  getRun(runId: string): RunRecord;
  listRuns(): RunRecord[];
  stopRun(runId: string): RunRecord;
  subscribeToRunEvents(runId: string, handler: (event: RunEvent) => void): () => void;
  forwardMarketData(message: Record<string, unknown>): void;
  close(): Promise<void>;
}

export class RunnerHttpServer {
  constructor(options: { service: RunnerService; host?: string; port?: number });
  baseUrl: string | null;
  listen(options?: { host?: string; port?: number }): Promise<this>;
  close(): Promise<void>;
}

export const DEFAULT_MARKET_DATA_SOURCE: string;
export function normalizeMarketDataEvent(message: Record<string, unknown>): MarketDataEvent;
export function resolveIngestAdapter(options?: {
  defaults?: { pythonPath?: string };
  ingestAdapter?: MarketDataIngestAdapterLike;
  createIngestAdapter?: (context: MarketDataIngestContext) => MarketDataIngestAdapterLike;
}): MarketDataIngestAdapterLike;

export function createRunnerServer(options?: {
  defaults?: { pythonPath?: string };
  ingestAdapter?: MarketDataIngestAdapterLike;
  createIngestAdapter?: (context: MarketDataIngestContext) => MarketDataIngestAdapterLike;
  service?: RunnerService;
}): {
  service: RunnerService;
  httpServer: RunnerHttpServer;
  baseUrl: string | null;
  listen(options?: { host?: string; port?: number }): Promise<unknown>;
  close(): Promise<void>;
};
