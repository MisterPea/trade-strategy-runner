import path from "node:path";
import { pathToFileURL } from "node:url";

const strategyPath = process.argv[2];
let strategy = null;
let stopping = false;

function emit(type, data = {}) {
  process.stdout.write(`${JSON.stringify({ type, data })}\n`);
}

function createContext() {
  return {
    emitLog(message, level = "info", extra = {}) {
      emit("strategy.log", { message, level, ...extra });
    },
    emitMetric(name, value, extra = {}) {
      emit("strategy.metric", { name, value, ...extra });
    },
    emitSignal(signal, extra = {}) {
      emit("strategy.signal", { signal, ...extra });
    },
    emitOrder(order, extra = {}) {
      emit("strategy.order", { order, ...extra });
    },
    emitState(state) {
      emit("strategy.state", { state });
    },
    complete(result = {}) {
      emit("run.completed", result);
    }
  };
}

async function loadStrategy() {
  const absolutePath = path.resolve(strategyPath);
  const moduleUrl = pathToFileURL(absolutePath).href;
  const imported = await import(moduleUrl);
  strategy = imported.default ?? imported;
}

async function handleMessage(message) {
  const ctx = createContext();

  if (message.type === "start") {
    await loadStrategy();
    emit("run.started", {
      language: "javascript",
      strategyPath
    });

    if (typeof strategy.onStart === "function") {
      await strategy.onStart(ctx, message.payload);
    }
    return;
  }

  if (message.type === "market.data" && typeof strategy?.onMarketData === "function") {
    await strategy.onMarketData(ctx, message.payload);
    return;
  }

  if (message.type === "stop") {
    stopping = true;
    if (typeof strategy?.onStop === "function") {
      await strategy.onStop(ctx);
    }
    emit("run.stopped", { requested: true });
    process.exit(0);
  }
}

process.stdin.setEncoding("utf8");
let buffer = "";

process.stdin.on("data", async (chunk) => {
  buffer += chunk;

  while (buffer.includes("\n")) {
    const index = buffer.indexOf("\n");
    const line = buffer.slice(0, index).trim();
    buffer = buffer.slice(index + 1);
    if (!line) {
      continue;
    }

    const message = JSON.parse(line);
    try {
      await handleMessage(message);
    } catch (error) {
      emit("run.error", {
        message: error instanceof Error ? error.message : String(error)
      });
      if (!stopping) {
        process.exit(1);
      }
    }
  }
});
