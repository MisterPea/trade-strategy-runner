async function parseJson(response) {
  const payload = await response.json();
  if (!response.ok) {
    const error = new Error(payload.error?.message ?? "Request failed");
    error.code = payload.error?.code;
    error.details = payload.error?.details;
    throw error;
  }
  return payload;
}

async function subscribeWithFetch(url, handler) {
  const response = await fetch(url, {
    headers: {
      accept: "text/event-stream"
    }
  });

  if (!response.ok || !response.body) {
    throw new Error(`Failed to subscribe to ${url}`);
  }

  const decoder = new TextDecoder();
  const reader = response.body.getReader();
  let buffer = "";

  const pump = async () => {
    while (true) {
      const { done, value } = await reader.read();
      if (done) {
        break;
      }

      buffer += decoder.decode(value, { stream: true });
      while (buffer.includes("\n\n")) {
        const boundary = buffer.indexOf("\n\n");
        const frame = buffer.slice(0, boundary);
        buffer = buffer.slice(boundary + 2);

        const dataLine = frame.split("\n").find((line) => line.startsWith("data: "));
        if (!dataLine) {
          continue;
        }

        handler(JSON.parse(dataLine.slice(6)));
      }
    }
  };

  pump().catch(() => {});

  return () => {
    reader.cancel().catch(() => {});
  };
}

export function createRunnerClient(baseUrl) {
  const normalizedBaseUrl = baseUrl.replace(/\/$/, "");

  return {
    async startRun(config) {
      const response = await fetch(`${normalizedBaseUrl}/runs`, {
        method: "POST",
        headers: {
          "content-type": "application/json"
        },
        body: JSON.stringify(config)
      });

      const payload = await parseJson(response);
      return payload.run;
    },

    async stopRun(runId) {
      const response = await fetch(`${normalizedBaseUrl}/runs/${runId}/stop`, {
        method: "POST"
      });

      const payload = await parseJson(response);
      return payload.run;
    },

    async getRun(runId) {
      const response = await fetch(`${normalizedBaseUrl}/runs/${runId}`);
      const payload = await parseJson(response);
      return payload.run;
    },

    async listRuns() {
      const response = await fetch(`${normalizedBaseUrl}/runs`);
      const payload = await parseJson(response);
      return payload.runs;
    },

    async configureSubscriptions(subscriptions) {
      const response = await fetch(`${normalizedBaseUrl}/subscriptions`, {
        method: "POST",
        headers: {
          "content-type": "application/json"
        },
        body: JSON.stringify({ subscriptions })
      });

      return parseJson(response);
    },

    async subscribeToRunEvents(runId, handler) {
      const url = `${normalizedBaseUrl}/runs/${runId}/events`;

      if (typeof window !== "undefined" && typeof EventSource !== "undefined") {
        const source = new EventSource(url);
        const listener = (event) => {
          handler(JSON.parse(event.data));
        };

        source.onmessage = listener;
        source.addEventListener("run.started", listener);
        source.addEventListener("market.data", listener);
        source.addEventListener("strategy.log", listener);
        source.addEventListener("strategy.metric", listener);
        source.addEventListener("strategy.signal", listener);
        source.addEventListener("strategy.order", listener);
        source.addEventListener("strategy.state", listener);
        source.addEventListener("run.error", listener);
        source.addEventListener("run.completed", listener);
        source.addEventListener("run.stopped", listener);
        return () => source.close();
      }

      return subscribeWithFetch(url, handler);
    }
  };
}
