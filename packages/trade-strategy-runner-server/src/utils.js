import { randomUUID } from "node:crypto";

export function createRunId() {
  return `run_${randomUUID()}`;
}

export function nowIso() {
  return new Date().toISOString();
}

export function inferLanguage(strategyPath) {
  if (strategyPath.endsWith(".py")) {
    return "python";
  }

  if (strategyPath.endsWith(".js") || strategyPath.endsWith(".mjs") || strategyPath.endsWith(".cjs")) {
    return "javascript";
  }

  return null;
}

export function safeJsonParse(value) {
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}
