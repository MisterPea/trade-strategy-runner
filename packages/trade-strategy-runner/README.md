# `@misterpea/trade-strategy-runner`

Typed client for controlling a local `@misterpea/trade-strategy-runner-server` instance.

Use this package to:

- start and stop runs
- inspect run state
- configure ingest subscriptions
- subscribe to run events over SSE

## Install

```bash
npm install @misterpea/trade-strategy-runner
```

## Usage

```js
import { createRunnerClient } from "@misterpea/trade-strategy-runner";

const client = createRunnerClient("http://127.0.0.1:4010");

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

## API

- `createRunnerClient(baseUrl)`
- `startRun(config)`
- `stopRun(runId)`
- `getRun(runId)`
- `listRuns()`
- `configureSubscriptions(subscriptions)`
- `subscribeToRunEvents(runId, handler)`
