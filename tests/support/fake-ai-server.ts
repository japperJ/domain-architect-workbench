import {
  createServer,
  type IncomingHttpHeaders,
  type ServerResponse,
} from "node:http";
import type { AddressInfo } from "node:net";
import type { Socket } from "node:net";

export interface FakeAiRequest {
  method: string;
  url: string;
  headers: IncomingHttpHeaders;
  bodyText: string;
  body: unknown;
}

export interface FakeAiResponse {
  status?: number;
  headers?: Record<string, string>;
  /** Objects are serialized as JSON; strings/Buffers are sent verbatim. */
  body?: unknown;
  /** Wait before responding; useful for loading-state assertions. */
  delayMs?: number;
  /** Never respond; useful for client timeout tests. */
  hang?: boolean;
  /** Destroy the underlying socket without a response to simulate a network error. */
  destroySocket?: boolean;
}

export type FakeAiHandler = (
  request: FakeAiRequest,
  response: ServerResponse,
) => FakeAiResponse | void | Promise<FakeAiResponse | void>;

export interface FakeAiServer {
  baseUrl: string;
  requests: FakeAiRequest[];
  setHandler(handler: FakeAiHandler | null): void;
  close(): Promise<void>;
}

/** Builds an OpenAI-compatible Chat Completions success body. */
export function chatCompletionBody(content: unknown): Record<string, unknown> {
  return {
    id: "chatcmpl-fake",
    object: "chat.completion",
    choices: [
      {
        index: 0,
        message: { role: "assistant", content },
        finish_reason: "stop",
      },
    ],
  };
}

/**
 * Local fake OpenAI-compatible HTTP server for application and browser tests.
 * Binds to an ephemeral loopback port and records every request it receives.
 */
export async function startFakeAiServer(handler: FakeAiHandler | null = null): Promise<FakeAiServer> {
  let currentHandler = handler;
  const requests: FakeAiRequest[] = [];
  const sockets = new Set<Socket>();
  const pendingTimers = new Set<ReturnType<typeof setTimeout>>();

  const server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => chunks.push(chunk));
    req.on("end", () => {
      void handleRequest(req.method ?? "GET", req.url ?? "/", req.headers, Buffer.concat(chunks), res);
    });
  });

  server.on("connection", (socket) => {
    sockets.add(socket);
    socket.on("close", () => sockets.delete(socket));
  });

  async function handleRequest(
    method: string,
    url: string,
    headers: IncomingHttpHeaders,
    rawBody: Buffer,
    res: ServerResponse,
  ): Promise<void> {
    const bodyText = rawBody.toString("utf8");
    let body: unknown = null;
    if (bodyText.length > 0) {
      try {
        body = JSON.parse(bodyText) as unknown;
      } catch {
        body = null;
      }
    }
    const request: FakeAiRequest = { method, url, headers, bodyText, body };
    requests.push(request);

    let outcome: FakeAiResponse = {};
    try {
      outcome = (await currentHandler?.(request, res)) ?? {};
    } catch {
      outcome = { status: 500, body: { error: { message: "Fake AI handler failed." } } };
    }

    if (outcome.hang) {
      // Leave the response open; the client aborts via its timeout and the
      // server will clean the socket up on close().
      return;
    }
    if (outcome.delayMs && outcome.delayMs > 0) {
      await new Promise<void>((resolve) => {
        const timer = setTimeout(() => {
          pendingTimers.delete(timer);
          resolve();
        }, outcome.delayMs);
        pendingTimers.add(timer);
      });
    }
    if (res.destroyed || res.writableEnded) {
      return;
    }
    if (outcome.destroySocket) {
      res.socket?.destroy();
      return;
    }

    const status = outcome.status ?? 200;
    const responseHeaders: Record<string, string> = {
      "Content-Type": "application/json",
      ...(outcome.headers ?? {}),
    };
    let payload: string | Buffer;
    if (outcome.body === undefined) {
      payload = "";
    } else if (typeof outcome.body === "string" || Buffer.isBuffer(outcome.body)) {
      payload = outcome.body;
    } else {
      payload = JSON.stringify(outcome.body);
    }
    res.writeHead(status, responseHeaders);
    res.end(payload);
  }

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      server.off("error", reject);
      resolve();
    });
  });
  const address = server.address() as AddressInfo;

  return {
    baseUrl: `http://127.0.0.1:${address.port}`,
    requests,
    setHandler(nextHandler) {
      currentHandler = nextHandler;
    },
    close() {
      for (const timer of pendingTimers) {
        clearTimeout(timer);
      }
      pendingTimers.clear();
      for (const socket of sockets) {
        socket.destroy();
      }
      sockets.clear();
      return new Promise<void>((resolve) => {
        server.close(() => resolve());
      });
    },
  };
}
