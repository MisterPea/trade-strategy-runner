# `trade-strategy-runner`

Local strategy execution with a clean server/client split.

This repo is designed to run trading strategies in JavaScript or Python for:

- historical backtesting
- live papertrading
- local development and testing
- future Electron integration without making Electron the runtime host

The core idea is simple:

- market data comes from somewhere else
- this runner starts and supervises strategy processes
- strategies receive normalized events
- the server streams strategy output to any local client

## Why This Exists

This project treats Electron as just one possible UI client.

The runtime lives in a local server process, not in Electron. That means the same runner can be used from:

- a plain Node script
- tests
- a CLI
- Electron later
- other local tools

## Packages

### `@misterpea/trade-strategy-runner`

Typed client wrapper for local consumers.

Use this package when you want to:

- start a run
- stop a run
- inspect run status
- subscribe to run events

### `@misterpea/trade-strategy-runner-server`

Local runner daemon and execution host.

Use this package when you want to:

- host the runner service
- supervise strategy subprocesses
- normalize incoming market data
- expose HTTP control endpoints
- stream run events over SSE

## Repo Layout

```text
packages/
  trade-strategy-runner/
  trade-strategy-runner-server/
test/
  fixtures/
```

## Architecture

The system has three separate responsibilities:

1. Market data source
   Live or historical data is produced externally, for example by a ZeroMQ publisher.

2. Runner server
   The server owns process lifecycle, routes normalized market events into strategy workers, and emits stable runner events.

3. Client
   A local client starts and stops runs, inspects status, and listens to streamed events.

That separation matters because market-data flow and strategy lifecycle are not the same thing.

The data source may already be running somewhere else, but the runner still needs to decide:

- which strategy to launch
- which session or feed a run should listen to
- when to stop a crashed or stale run
- when to restart with new config

## Transport Model

This repo uses three different transport roles:

- ZMQ or another adapter-specific transport for ingest
- HTTP for control actions like `startRun` and `stopRun`
- SSE for one-way run event streaming to local clients

That fits the expected flow well:

- market data flows inward
- strategy output flows outward
- control actions happen separately

## Quick Start

```js
import { createRunnerServer } from "@misterpea/trade-strategy-runner-server";
import { createRunnerClient } from "@misterpea/trade-strategy-runner";

const server = createRunnerServer();
await server.listen({ port: 0 });

const client = createRunnerClient(server.baseUrl);

const run = await client.startRun({
  strategyPath: "/absolute/path/to/strategy.js",
  language: "javascript",
  mode: "historical",
  marketData: {
    sessionId: "demo-session"
  }
});

const unsubscribe = await client.subscribeToRunEvents(run.runId, (event) => {
  console.log(event.type, event.data);
});
```

## Public API

### Client package

The client currently exposes:

- `createRunnerClient(baseUrl)`
- `startRun(config)`
- `stopRun(runId)`
- `getRun(runId)`
- `listRuns()`
- `subscribeToRunEvents(runId, handler)`

### Server package

The server currently exposes:

- `createRunnerServer(options)`
- `service.createRun(config)`
- `service.stopRun(runId)`
- `service.getRun(runId)`
- `service.listRuns()`
- `service.configureSubscriptions(subscriptions)`
- `service.subscribeToRunEvents(runId, handler)`

## Strategy Runtime Contract

Each strategy run gets its own isolated subprocess.

Workers receive:

- run config
- normalized market events
- replay or papertrade mode
- control commands

Workers emit:

- `run.started`
- `market.data`
- `strategy.log`
- `strategy.metric`
- `strategy.signal`
- `strategy.order`
- `strategy.state`
- `run.error`
- `run.completed`
- `run.stopped`

The event envelope is meant to stay stable across strategy languages and transport choices:

- `eventId`
- `runId`
- `type`
- `timestamp`
- `data`

## Ingest Boundary

The server is autonomous by default. It does not require Schwab or ZeroMQ to run.

The core runtime owns the normalized `market.data` contract. Feed-specific integrations should plug in through adapters.

An ingest adapter can be provided in two ways:

- pass an adapter instance as `ingestAdapter`
- pass a factory as `createIngestAdapter(context)`

Minimal adapter shape:

```js
class CustomAdapter {
  subscribe(handler) {
    this.handler = handler;
    return () => {
      this.handler = null;
    };
  }

  async connect(subscriptions = []) {
    // optional: open sockets or subscribe upstream
  }

  async close() {}
}
```

Normalized market events should include:

- `sourceMode: "live" | "historical"`
- `service`
- `topic`
- `symbol`
- `payload`
- `metadata.source`
- `metadata.sessionId`

This keeps the server usable on its own while leaving room for a future Schwab-specific adapter or separate package.

## Current Status

This repo is a working starter with:

- JS strategy execution
- Python strategy execution
- isolated subprocess supervision
- normalized market-data forwarding
- HTTP control endpoints
- SSE event streaming
- integration tests for the main flow

## Notes

- Python is expected to be installed locally and configured per run.
- The default setup is intentionally independent from `@misterpea/schwab-node`.
- A Schwab integration should stay adapter-shaped so the runner remains useful without it.
