#!/usr/bin/env node
// Standalone controllable fake OpenAI-compatible server for Playwright E2E runs.
// It serves POST /v1/chat/completions plus /__control endpoints so browser tests
// can choose success, HTTP failure, or structurally invalid provider behavior.

import { createServer } from "node:http";

function readArg(name, fallback) {
  const index = process.argv.indexOf(name);
  if (index !== -1 && process.argv[index + 1]) {
    return process.argv[index + 1];
  }
  return fallback;
}

const port = Number(readArg("--port", process.env.FAKE_AI_PORT ?? "3212"));
const host = "127.0.0.1";

const DEFAULT_STATE = {
  mode: "success",
  failKeys: [],
  failureKind: "http_error",
  delayMs: 0,
};

let state = { ...DEFAULT_STATE, failKeys: [] };
let requests = [];

function parseJson(text) {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function chatCompletionBody(content) {
  return {
    id: "chatcmpl-e2e-fake",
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

function userContent(body) {
  if (!body || typeof body !== "object" || !Array.isArray(body.messages)) {
    return "";
  }
  const user = body.messages.find((message) => message && message.role === "user");
  return user && typeof user.content === "string" ? user.content : "";
}

function artifactKeyFromPrompt(content) {
  const match = /^Artifact key: ([a-z0-9-]+)$/m.exec(content);
  return match ? match[1] : "unknown-artifact";
}

function deterministicMarkdownFromPrompt(content) {
  const open = "<deterministic_artifact_markdown>";
  const close = "</deterministic_artifact_markdown>";
  const start = content.indexOf(open);
  const end = content.indexOf(close);
  if (start === -1 || end === -1) {
    return "";
  }
  return content.slice(start + open.length, end).trim();
}

function enrichValidMarkdown(markdown, key) {
  const lines = markdown.trimEnd().split(/\r?\n/);
  const firstSection = lines.findIndex((line) => /^## /.test(line));
  const insertAt = firstSection === -1 ? lines.length : firstSection + 1;
  lines.splice(
    insertAt,
    0,
    "",
    "### Tailored Detail",
    "",
    `AI-tailored narrative for ${key} from the fake AI Provider.`,
  );
  return `${lines.join("\n")}\n`;
}

function structuralInvalidMarkdown(markdown) {
  // Demote the first required H2 heading so Structure Validation fails.
  return markdown.replace(/^## /m, "### ");
}

function missingTitleMarkdown(markdown) {
  return markdown.replace(/^# .+$/m, "Title without heading");
}

function writeJson(res, status, payload, extraHeaders = {}) {
  const body = typeof payload === "string" ? payload : JSON.stringify(payload);
  res.writeHead(status, { "Content-Type": "application/json", ...extraHeaders });
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve) => {
    const chunks = [];
    req.on("data", (chunk) => chunks.push(chunk));
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
  });
}

function failureResponse(kind, markdown) {
  switch (kind) {
    case "invalid_structure":
      return {
        status: 200,
        key: "invalid_structure",
        body: chatCompletionBody(structuralInvalidMarkdown(markdown)),
      };
    case "missing_title":
      return {
        status: 200,
        key: "missing_title",
        body: chatCompletionBody(missingTitleMarkdown(markdown)),
      };
    case "empty_content":
      return { status: 200, key: "empty_content", body: chatCompletionBody("   \n") };
    case "malformed_json":
      return { status: 200, key: "malformed_json", body: "{ not valid json" };
    case "http_error":
    default:
      return {
        status: 500,
        key: "http_error",
        body: { error: { message: "Fake AI Provider failure." } },
      };
  }
}

const server = createServer(async (req, res) => {
  const method = req.method ?? "GET";
  const url = new URL(req.url ?? "/", `http://${host}:${port}`);
  const path = url.pathname;

  if (method === "GET" && path === "/health") {
    writeJson(res, 200, { ok: true });
    return;
  }

  if (method === "GET" && path === "/__control/state") {
    writeJson(res, 200, { ...state, requestCount: requests.length });
    return;
  }

  if (method === "GET" && path === "/__control/requests") {
    writeJson(res, 200, { requests });
    return;
  }

  if (method === "POST" && path === "/__control/reset") {
    state = { ...DEFAULT_STATE, failKeys: [] };
    requests = [];
    writeJson(res, 200, { ...state, requestCount: requests.length });
    return;
  }

  if (method === "POST" && path === "/__control") {
    const raw = await readBody(req);
    const patch = parseJson(raw) ?? {};
    const reset = patch.reset === true;
    state = {
      mode: reset ? DEFAULT_STATE.mode : typeof patch.mode === "string" ? patch.mode : state.mode,
      failKeys: reset
        ? []
        : Array.isArray(patch.failKeys)
          ? patch.failKeys.map(String)
          : state.failKeys,
      failureKind: reset
        ? DEFAULT_STATE.failureKind
        : typeof patch.failureKind === "string"
          ? patch.failureKind
          : state.failureKind,
      delayMs: reset
        ? 0
        : typeof patch.delayMs === "number" && patch.delayMs >= 0
          ? patch.delayMs
          : state.delayMs,
    };
    if (reset) {
      requests = [];
    }
    writeJson(res, 200, { ...state, requestCount: requests.length });
    return;
  }

  if (method === "POST" && path.endsWith("/chat/completions")) {
    const raw = await readBody(req);
    const body = parseJson(raw);
    const record = {
      method,
      url: req.url,
      headers: { ...req.headers },
      body,
      receivedAt: new Date().toISOString(),
    };
    requests.push(record);

    const content = userContent(body);
    const key = artifactKeyFromPrompt(content);
    const markdown = deterministicMarkdownFromPrompt(content);

    if (state.delayMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, state.delayMs));
    }

    if (state.failKeys.includes(key)) {
      const outcome = failureResponse(state.failureKind, markdown);
      writeJson(res, outcome.status, outcome.body);
      return;
    }

    if (state.mode === "http_error") {
      const outcome = failureResponse("http_error", markdown);
      writeJson(res, outcome.status, outcome.body);
      return;
    }
    if (state.mode === "invalid_structure") {
      const outcome = failureResponse("invalid_structure", markdown);
      writeJson(res, outcome.status, outcome.body);
      return;
    }
    if (state.mode === "missing_title") {
      const outcome = failureResponse("missing_title", markdown);
      writeJson(res, outcome.status, outcome.body);
      return;
    }
    if (state.mode === "empty_content") {
      const outcome = failureResponse("empty_content", markdown);
      writeJson(res, outcome.status, outcome.body);
      return;
    }

    writeJson(res, 200, chatCompletionBody(enrichValidMarkdown(markdown, key)));
    return;
  }

  writeJson(res, 404, { error: { message: "Not found." } });
});

server.listen(port, host, () => {
  process.stdout.write(`fake-ai-server listening on http://${host}:${port}\n`);
});

function shutdown() {
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 500).unref();
}

process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
