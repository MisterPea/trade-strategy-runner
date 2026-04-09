import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

import { createRunnerClient } from "../packages/trade-strategy-runner/src/index.js";
import {
  createRunnerServer,
  InMemoryMarketDataIngestAdapter,
  ZeroMqTopicIngestAdapter
} from "../packages/trade-strategy-runner-server/src/index.js";

const rootDir = path.dirname(fileURLToPath(import.meta.url));
const fixturesDir = path.join(rootDir, "fixtures");

function fixture(name) {
  return path.join(fixturesDir, name);
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitFor(predicate, { timeout = 3000, interval = 25, label = "condition" } = {}) {
  const started = Date.now();
  while (Date.now() - started < timeout) {
    const value = await predicate();
    if (value) {
      return value;
    }
    await delay(interval);
  }

  throw new Error(`Timed out waiting for ${label}`);
}

function findPython() {
  const result = spawnSync("zsh", ["-lc", "command -v python3 || command -v python"], {
    encoding: "utf8"
  });

  if (result.status !== 0) {
    return null;
  }

  return result.stdout.trim() || null;
}

test("JS strategy runs through the client and emits normalized events", async () => {
  const ingestAdapter = new ZeroMqTopicIngestAdapter();
  const server = createRunnerServer({ ingestAdapter });
  await server.listen({ port: 0 });

  try {
    const client = createRunnerClient(server.baseUrl);
    const run = await client.startRun({
      strategyPath: fixture("js-echo.strategy.js"),
      language: "javascript",
      mode: "historical",
      marketData: {
        sessionId: "historical-session"
      }
    });

    const events = [];
    const unsubscribe = await client.subscribeToRunEvents(run.runId, (event) => {
      events.push(event);
    });

    ingestAdapter.publish({
      sourceMode: "historical",
      service: "HISTORICAL_CHART_EQUITY",
      topic: "HISTORICAL_CHART_EQUITY",
      symbol: "AAPL",
      sessionId: "historical-session",
      payload: {
        close: 101.25
      }
    });

    await waitFor(() => events.find((event) => event.type === "run.completed"), { label: "JS completion" });
    unsubscribe();

    assert.ok(events.find((event) => event.type === "market.data" && event.data.sourceMode === "historical"));
    assert.ok(events.find((event) => event.type === "strategy.log" && event.data.message.includes("AAPL")));
    assert.ok(events.find((event) => event.type === "strategy.signal" && event.data.signal === "BUY"));
  } finally {
    await server.close();
  }
});

test("Python strategy uses the same event schema when an interpreter is configured", async (t) => {
  const pythonPath = findPython();
  if (!pythonPath) {
    t.skip("No Python interpreter available in the local environment");
    return;
  }

  const ingestAdapter = new ZeroMqTopicIngestAdapter();
  const server = createRunnerServer({
    defaults: { pythonPath },
    ingestAdapter
  });
  await server.listen({ port: 0 });

  try {
    const client = createRunnerClient(server.baseUrl);
    const run = await client.startRun({
      strategyPath: fixture("python-echo.strategy.py"),
      language: "python",
      mode: "historical",
      marketData: {
        sessionId: "py-session"
      }
    });

    const events = [];
    const unsubscribe = await client.subscribeToRunEvents(run.runId, (event) => {
      events.push(event);
    });

    ingestAdapter.publish({
      sourceMode: "historical",
      service: "HISTORICAL_TIMESALE_EQUITY",
      topic: "HISTORICAL_TIMESALE_EQUITY",
      symbol: "MSFT",
      sessionId: "py-session",
      payload: {
        close: 250.5
      }
    });

    await waitFor(() => events.find((event) => event.type === "run.completed"), { label: "Python completion" });
    unsubscribe();

    assert.ok(events.find((event) => event.type === "strategy.metric" && event.data.name === "lastPrice"));
    assert.ok(events.find((event) => event.type === "strategy.signal" && event.data.symbol === "MSFT"));
  } finally {
    await server.close();
  }
});

test("Live and historical market metadata stay distinct in normalized events", async () => {
  const ingestAdapter = new ZeroMqTopicIngestAdapter();
  const server = createRunnerServer({ ingestAdapter });
  await server.listen({ port: 0 });

  try {
    const client = createRunnerClient(server.baseUrl);

    const liveRun = await client.startRun({
      strategyPath: fixture("js-wait.strategy.js"),
      language: "javascript",
      mode: "papertrade",
      marketData: { sessionId: "live-session" }
    });

    const historicalRun = await client.startRun({
      strategyPath: fixture("js-wait.strategy.js"),
      language: "javascript",
      mode: "historical",
      marketData: { sessionId: "replay-session" }
    });

    const liveEvents = [];
    const historicalEvents = [];
    const stopLiveSub = await client.subscribeToRunEvents(liveRun.runId, (event) => liveEvents.push(event));
    const stopHistoricalSub = await client.subscribeToRunEvents(historicalRun.runId, (event) => historicalEvents.push(event));

    ingestAdapter.publish({
      sourceMode: "live",
      service: "LEVELONE_EQUITIES",
      topic: "LEVELONE_EQUITIES",
      symbol: "SPY",
      sessionId: "live-session",
      payload: { lastPrice: 501.11 }
    });

    ingestAdapter.publish({
      sourceMode: "historical",
      service: "HISTORICAL_LEVELONE_EQUITIES",
      topic: "HISTORICAL_LEVELONE_EQUITIES",
      symbol: "QQQ",
      sessionId: "replay-session",
      payload: { lastPrice: 430.22 }
    });

    await waitFor(() => liveEvents.find((event) => event.type === "market.data"), { label: "live market event" });
    await waitFor(() => historicalEvents.find((event) => event.type === "market.data"), { label: "historical market event" });

    assert.equal(liveEvents.find((event) => event.type === "market.data").data.sourceMode, "live");
    assert.equal(liveEvents.find((event) => event.type === "market.data").data.service, "LEVELONE_EQUITIES");
    assert.equal(historicalEvents.find((event) => event.type === "market.data").data.sourceMode, "historical");
    assert.equal(historicalEvents.find((event) => event.type === "market.data").data.service, "HISTORICAL_LEVELONE_EQUITIES");

    await client.stopRun(liveRun.runId);
    await client.stopRun(historicalRun.runId);
    stopLiveSub();
    stopHistoricalSub();
  } finally {
    await server.close();
  }
});

test("Runs can be stopped cleanly and update run status", async () => {
  const ingestAdapter = new ZeroMqTopicIngestAdapter();
  const server = createRunnerServer({ ingestAdapter });
  await server.listen({ port: 0 });

  try {
    const client = createRunnerClient(server.baseUrl);
    const run = await client.startRun({
      strategyPath: fixture("js-wait.strategy.js"),
      language: "javascript",
      mode: "historical"
    });

    const events = [];
    const unsubscribe = await client.subscribeToRunEvents(run.runId, (event) => events.push(event));
    await client.stopRun(run.runId);

    await waitFor(() => events.find((event) => event.type === "run.stopped"), { label: "stop event" });
    await waitFor(async () => {
      const next = await client.getRun(run.runId);
      return next.status === "stopped" ? next : null;
    }, { label: "stopped run record" });

    unsubscribe();
  } finally {
    await server.close();
  }
});

test("Missing Python interpreter returns a structured server error", async () => {
  const server = createRunnerServer();
  await server.listen({ port: 0 });

  try {
    const client = createRunnerClient(server.baseUrl);
    await assert.rejects(
      () =>
        client.startRun({
          strategyPath: fixture("python-echo.strategy.py"),
          language: "python",
          mode: "historical"
        }),
      (error) => {
        assert.equal(error.code, "PYTHON_INTERPRETER_MISSING");
        return true;
      }
    );
  } finally {
    await server.close();
  }
});

test("Bad strategy path returns a structured server error", async () => {
  const server = createRunnerServer();
  await server.listen({ port: 0 });

  try {
    const client = createRunnerClient(server.baseUrl);
    await assert.rejects(
      () =>
        client.startRun({
          strategyPath: fixture("does-not-exist.js"),
          language: "javascript",
          mode: "historical"
        }),
      (error) => {
        assert.equal(error.code, "STRATEGY_NOT_FOUND");
        return true;
      }
    );
  } finally {
    await server.close();
  }
});

test("Server can build its ingest adapter from a factory", async () => {
  let createCalls = 0;
  let receivedDefaults = null;

  class FactoryAdapter extends InMemoryMarketDataIngestAdapter {
    async connect() {}
  }

  const server = createRunnerServer({
    defaults: {
      pythonPath: "/tmp/python"
    },
    createIngestAdapter(context) {
      createCalls += 1;
      receivedDefaults = context.defaults;
      return new FactoryAdapter();
    }
  });

  try {
    assert.equal(createCalls, 1);
    assert.deepEqual(receivedDefaults, {
      pythonPath: "/tmp/python"
    });
    assert.ok(server.service.ingestAdapter instanceof FactoryAdapter);
  } finally {
    await server.close();
  }
});
