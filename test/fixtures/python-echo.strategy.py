def on_start(ctx, payload):
    ctx.emit_state({
        "phase": "ready",
        "mode": payload["mode"],
    })


def on_market_data(ctx, event):
    payload = event.get("payload", {})
    price = payload.get("close") or payload.get("lastPrice")
    ctx.emit_log(f"received {event.get('symbol')}")
    ctx.emit_metric("lastPrice", price, symbol=event.get("symbol"))
    ctx.emit_signal("BUY", symbol=event.get("symbol"), sourceMode=event.get("sourceMode"))
    ctx.complete({
        "summary": "python strategy finished"
    })
