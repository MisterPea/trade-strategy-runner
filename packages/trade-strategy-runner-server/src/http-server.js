import http from "node:http";
import { URL } from "node:url";

import { toErrorResponse } from "./errors.js";
import { serializeSseEvent } from "./events.js";

async function readJsonBody(request) {
  const chunks = [];
  for await (const chunk of request) {
    chunks.push(chunk);
  }

  if (chunks.length === 0) {
    return {};
  }

  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

function sendJson(response, statusCode, body) {
  response.writeHead(statusCode, {
    "content-type": "application/json"
  });
  response.end(JSON.stringify(body));
}

export class RunnerHttpServer {
  constructor({ service, host = "127.0.0.1", port = 0 } = {}) {
    this.service = service;
    this.host = host;
    this.port = port;
    this.server = null;
    this.baseUrl = null;
    this.sockets = new Set();
    this.sseResponses = new Set();
  }

  async listen({ host = this.host, port = this.port } = {}) {
    if (this.server) {
      return this;
    }

    this.server = http.createServer(async (request, response) => {
      try {
        await this.#handle(request, response);
      } catch (error) {
        const payload = toErrorResponse(error);
        sendJson(response, payload.statusCode, payload.body);
      }
    });
    this.server.on("connection", (socket) => {
      this.sockets.add(socket);
      socket.on("close", () => {
        this.sockets.delete(socket);
      });
    });

    await new Promise((resolve) => {
      this.server.listen(port, host, resolve);
    });

    const address = this.server.address();
    this.baseUrl = `http://${address.address}:${address.port}`;
    return this;
  }

  async close() {
    if (!this.server) {
      return;
    }

    for (const response of this.sseResponses) {
      response.end();
    }
    this.sseResponses.clear();

    await new Promise((resolve) => this.server.close(resolve));
    for (const socket of this.sockets) {
      socket.destroy();
    }
    this.sockets.clear();
    this.server = null;
  }

  async #handle(request, response) {
    const url = new URL(request.url, "http://localhost");
    const pathname = url.pathname;

    if (request.method === "GET" && pathname === "/health") {
      return sendJson(response, 200, { ok: true });
    }

    if (request.method === "POST" && pathname === "/subscriptions") {
      const body = await readJsonBody(request);
      await this.service.configureSubscriptions(body.subscriptions ?? []);
      return sendJson(response, 200, { ok: true });
    }

    if (request.method === "GET" && pathname === "/runs") {
      return sendJson(response, 200, { runs: this.service.listRuns() });
    }

    if (request.method === "POST" && pathname === "/runs") {
      const body = await readJsonBody(request);
      const run = await this.service.createRun(body);
      return sendJson(response, 201, { run });
    }

    const runMatch = pathname.match(/^\/runs\/([^/]+)$/);
    if (request.method === "GET" && runMatch) {
      return sendJson(response, 200, { run: this.service.getRun(runMatch[1]) });
    }

    const stopMatch = pathname.match(/^\/runs\/([^/]+)\/stop$/);
    if (request.method === "POST" && stopMatch) {
      return sendJson(response, 200, { run: this.service.stopRun(stopMatch[1]) });
    }

    const eventsMatch = pathname.match(/^\/runs\/([^/]+)\/events$/);
    if (request.method === "GET" && eventsMatch) {
      const runId = eventsMatch[1];
      this.service.getRun(runId);

      response.writeHead(200, {
        "content-type": "text/event-stream",
        "cache-control": "no-cache",
        connection: "keep-alive"
      });
      this.sseResponses.add(response);

      const unsubscribe = this.service.subscribeToRunEvents(runId, (event) => {
        response.write(serializeSseEvent(event));
      });

      request.on("close", () => {
        unsubscribe();
        this.sseResponses.delete(response);
        response.end();
      });
      return;
    }

    sendJson(response, 404, {
      error: {
        code: "NOT_FOUND",
        message: `No route for ${request.method} ${pathname}`
      }
    });
  }
}
