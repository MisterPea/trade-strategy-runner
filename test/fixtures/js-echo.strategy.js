export async function onStart(ctx, payload) {
  ctx.emitState({
    phase: "ready",
    mode: payload.mode
  });
}

export async function onMarketData(ctx, event) {
  const price = event.payload.close ?? event.payload.lastPrice ?? null;
  ctx.emitLog(`received ${event.symbol ?? "UNKNOWN"}`);
  ctx.emitMetric("lastPrice", price, { symbol: event.symbol });
  ctx.emitSignal("BUY", {
    symbol: event.symbol,
    sourceMode: event.sourceMode
  });
  ctx.complete({
    summary: "js strategy finished"
  });
}
