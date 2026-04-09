import importlib.util
import json
import sys

strategy_path = sys.argv[1]


def emit(event_type, data=None):
    payload = {"type": event_type, "data": data or {}}
    sys.stdout.write(json.dumps(payload) + "\n")
    sys.stdout.flush()


class Context:
    def emit_log(self, message, level="info", **extra):
        payload = {"message": message, "level": level}
        payload.update(extra)
        emit("strategy.log", payload)

    def emit_metric(self, name, value, **extra):
        payload = {"name": name, "value": value}
        payload.update(extra)
        emit("strategy.metric", payload)

    def emit_signal(self, signal, **extra):
        payload = {"signal": signal}
        payload.update(extra)
        emit("strategy.signal", payload)

    def emit_order(self, order, **extra):
        payload = {"order": order}
        payload.update(extra)
        emit("strategy.order", payload)

    def emit_state(self, state):
        emit("strategy.state", {"state": state})

    def complete(self, result=None):
        emit("run.completed", result or {})


ctx = Context()
strategy = None


def load_strategy():
    global strategy
    spec = importlib.util.spec_from_file_location("trade_strategy", strategy_path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    strategy = module


for line in sys.stdin:
    line = line.strip()
    if not line:
        continue

    message = json.loads(line)
    try:
        if message["type"] == "start":
            load_strategy()
            emit("run.started", {"language": "python", "strategyPath": strategy_path})
            if hasattr(strategy, "on_start"):
                strategy.on_start(ctx, message["payload"])
        elif message["type"] == "market.data" and hasattr(strategy, "on_market_data"):
            strategy.on_market_data(ctx, message["payload"])
        elif message["type"] == "stop":
            if strategy and hasattr(strategy, "on_stop"):
                strategy.on_stop(ctx)
            emit("run.stopped", {"requested": True})
            sys.exit(0)
    except Exception as exc:
        emit("run.error", {"message": str(exc)})
        sys.exit(1)
