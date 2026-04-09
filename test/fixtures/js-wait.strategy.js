export async function onStart(ctx) {
  ctx.emitLog("waiting for stop");
}

export async function onMarketData(ctx, event) {
  ctx.emitState({
    latestSymbol: event.symbol
  });
}

export async function onStop(ctx) {
  ctx.emitLog("stopped cleanly");
}
