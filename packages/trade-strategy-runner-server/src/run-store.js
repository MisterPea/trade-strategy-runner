export class RunStore {
  constructor() {
    this.runs = new Map();
  }

  create(run) {
    this.runs.set(run.runId, run);
    return run;
  }

  get(runId) {
    return this.runs.get(runId) ?? null;
  }

  update(runId, patch) {
    const existing = this.get(runId);
    if (!existing) {
      return null;
    }

    const next = { ...existing, ...patch };
    this.runs.set(runId, next);
    return next;
  }

  list() {
    return [...this.runs.values()];
  }
}
