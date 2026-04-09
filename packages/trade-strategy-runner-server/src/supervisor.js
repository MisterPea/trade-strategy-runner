import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

import { RunnerError } from "./errors.js";
import { createRunEvent } from "./events.js";
import { createRunId, inferLanguage, safeJsonParse } from "./utils.js";

function ensureFileExists(filePath) {
  if (!fs.existsSync(filePath)) {
    throw new RunnerError("STRATEGY_NOT_FOUND", `Strategy file not found: ${filePath}`, { strategyPath: filePath }, 404);
  }
}

function buildWorkerCommand({ language, strategyPath, pythonPath }) {
  const workerDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "workers");

  if (language === "javascript") {
    return {
      command: process.execPath,
      args: [path.join(workerDir, "js-strategy-worker.js"), strategyPath]
    };
  }

  if (language === "python") {
    if (!pythonPath) {
      throw new RunnerError(
        "PYTHON_INTERPRETER_MISSING",
        "Python strategies require runConfig.pythonPath or server defaults.pythonPath",
        undefined,
        400
      );
    }

    return {
      command: pythonPath,
      args: [path.join(workerDir, "python-strategy-worker.py"), strategyPath]
    };
  }

  throw new RunnerError("UNSUPPORTED_LANGUAGE", `Unsupported strategy language: ${language}`);
}

export class StrategySupervisor {
  constructor({ defaults = {}, onEvent, onRunStateChange } = {}) {
    this.defaults = defaults;
    this.onEvent = onEvent ?? (() => {});
    this.onRunStateChange = onRunStateChange ?? (() => {});
    this.processes = new Map();
  }

  async startRun(config) {
    ensureFileExists(config.strategyPath);

    const language = config.language ?? inferLanguage(config.strategyPath);
    if (!language) {
      throw new RunnerError("LANGUAGE_REQUIRED", "Language must be provided or inferable from file extension");
    }

    const runId = createRunId();
    const mode = config.mode ?? "historical";
    const workerCommand = buildWorkerCommand({
      language,
      strategyPath: config.strategyPath,
      pythonPath: config.pythonPath ?? this.defaults.pythonPath
    });

    const child = spawn(workerCommand.command, workerCommand.args, {
      stdio: ["pipe", "pipe", "pipe"],
      env: {
        ...process.env,
        TSR_RUN_ID: runId,
        TSR_LANGUAGE: language,
        TSR_MODE: mode
      }
    });

    const run = {
      runId,
      status: "starting",
      language,
      mode,
      strategyPath: config.strategyPath,
      pythonPath: config.pythonPath ?? this.defaults.pythonPath ?? null,
      config: config.config ?? {},
      marketData: config.marketData ?? {},
      startedAt: new Date().toISOString(),
      stoppedAt: null,
      exitCode: null,
      error: null
    };

    const exitPromise = new Promise((resolve) => {
      child.once("exit", () => resolve());
    });

    this.processes.set(runId, {
      child,
      buffer: "",
      run,
      sawTerminalEvent: false,
      exitPromise
    });

    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (chunk) => {
      this.#handleStdout(runId, chunk);
    });

    child.stderr.setEncoding("utf8");
    child.stderr.on("data", (chunk) => {
      this.onEvent(runId, createRunEvent(runId, "run.error", { message: chunk.trim(), source: "stderr" }));
    });
    child.stdin.on("error", (error) => {
      if (error.code !== "EPIPE") {
        this.onEvent(runId, createRunEvent(runId, "run.error", { message: error.message, source: "stdin" }));
      }
    });

    child.on("exit", (code, signal) => {
      const record = this.processes.get(runId);
      const status = run.status === "stopped" ? "stopped" : code === 0 ? "completed" : "failed";
      run.exitCode = code;
      run.stoppedAt = new Date().toISOString();
      run.status = status;

      if (status === "completed" && !record?.sawTerminalEvent) {
        this.onEvent(runId, createRunEvent(runId, "run.completed", { exitCode: code }));
      } else if (status === "stopped" && !record?.sawTerminalEvent) {
        this.onEvent(runId, createRunEvent(runId, "run.stopped", { exitCode: code, signal }));
      } else if (!record?.sawTerminalEvent) {
        this.onEvent(runId, createRunEvent(runId, "run.error", { message: `Process exited with code ${code}`, signal }));
      }

      this.onRunStateChange(runId, { ...run });
      this.processes.delete(runId);
    });

    this.#write(runId, {
      type: "start",
      runId,
      payload: {
        mode,
        config: run.config,
        marketData: run.marketData
      }
    });

    return { ...run };
  }

  sendMarketData(runId, marketEvent) {
    this.#write(runId, {
      type: "market.data",
      runId,
      payload: marketEvent
    });
  }

  stopRun(runId) {
    const record = this.processes.get(runId);
    if (!record) {
      return false;
    }

    record.run.status = "stopped";
    this.#write(runId, { type: "stop", runId });
    setTimeout(() => {
      if (!record.child.killed) {
        record.child.kill("SIGTERM");
      }
    }, 250);
    return true;
  }

  async stopAll() {
    const exits = [];
    for (const [runId, record] of this.processes.entries()) {
      this.stopRun(runId);
      exits.push(record.exitPromise);
    }
    await Promise.allSettled(exits);
  }

  #handleStdout(runId, chunk) {
    const record = this.processes.get(runId);
    if (!record) {
      return;
    }

    record.buffer += chunk;

    while (record.buffer.includes("\n")) {
      const newlineIndex = record.buffer.indexOf("\n");
      const line = record.buffer.slice(0, newlineIndex).trim();
      record.buffer = record.buffer.slice(newlineIndex + 1);
      if (!line) {
        continue;
      }

      const message = safeJsonParse(line);
      if (!message) {
        this.onEvent(runId, createRunEvent(runId, "run.error", { message: `Invalid worker message: ${line}` }));
        continue;
      }

      if (message.type === "run.started") {
        record.run.status = "running";
        this.onRunStateChange(runId, { ...record.run });
      }

      if (message.type === "run.completed") {
        record.run.status = "completed";
        record.sawTerminalEvent = true;
      }

      if (message.type === "run.stopped" || message.type === "run.error") {
        record.sawTerminalEvent = true;
      }

      this.onEvent(runId, createRunEvent(runId, message.type, message.data ?? {}));
    }
  }

  #write(runId, message) {
    const record = this.processes.get(runId);
    if (
      !record?.child.stdin.writable ||
      record.child.stdin.destroyed ||
      record.child.stdin.writableEnded ||
      record.child.exitCode !== null
    ) {
      return;
    }

    record.child.stdin.write(`${JSON.stringify(message)}\n`);
  }
}
