export type StrategyLanguage = "javascript" | "python";
export type RunnerMode = "historical" | "papertrade";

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

export interface RunEvent<T = Record<string, unknown>> {
  eventId: string;
  runId: string;
  type: string;
  timestamp: string;
  data: T;
}

export interface RunnerClient {
  startRun(config: StartRunRequest): Promise<RunRecord>;
  stopRun(runId: string): Promise<RunRecord>;
  getRun(runId: string): Promise<RunRecord>;
  listRuns(): Promise<RunRecord[]>;
  configureSubscriptions(subscriptions: unknown[]): Promise<{ ok: true }>;
  subscribeToRunEvents(runId: string, handler: (event: RunEvent) => void): Promise<() => void>;
}

export function createRunnerClient(baseUrl: string): RunnerClient;
