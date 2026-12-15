import { afterEach, describe, expect, it } from "vitest";

import { AiProviderError, createOpenAiClient } from "@/ai/openai-client";
import type { AiConfig } from "@/application/ports";
import {
  chatCompletionBody,
  startFakeAiServer,
  type FakeAiHandler,
  type FakeAiServer,
} from "../support/fake-ai-server";

const API_KEY = "client-secret-key-456";
const BASE_URL_HOST = "http://fake-provider.invalid";
const MODEL = "client-model";

let server: FakeAiServer | null = null;

afterEach(async () => {
  if (server) {
    await server.close();
    server = null;
  }
});

async function setup(handler: FakeAiHandler, timeoutMs?: number) {
  server = await startFakeAiServer(handler);
  const config: AiConfig = {
    baseUrl: `${server.baseUrl}/v1///`,
    apiKey: API_KEY,
    model: MODEL,
  };
  const client = createOpenAiClient(config, timeoutMs === undefined ? {} : { timeoutMs });
  return { server, client, config };
}

async function captureClientError(promise: Promise<unknown>): Promise<AiProviderError> {
  let caught: unknown;
  try {
    await promise;
  } catch (error) {
    caught = error;
  }
  expect(caught).toBeInstanceOf(AiProviderError);
  const providerError = caught as AiProviderError;
  expect(providerError.message).not.toContain(API_KEY);
  expect(providerError.message).not.toContain(BASE_URL_HOST);
  expect(providerError.message).not.toContain("127.0.0.1");
  return providerError;
}

describe("OpenAI-compatible AI Provider client", () => {
  it("posts system/user messages to the Chat Completions endpoint once with bearer auth, configured model, and stripped trailing slashes", async () => {
    const { server: fake, client } = await setup(() => ({
      status: 200,
      body: chatCompletionBody("  # Tailored Markdown\n\nBody.  "),
    }));

    const content = await client.complete({ system: "System prompt.", user: "User prompt." });

    // Content is returned raw; the tailoring pipeline trims/validates it.
    expect(content).toBe("  # Tailored Markdown\n\nBody.  ");
    expect(fake.requests).toHaveLength(1);
    const request = fake.requests[0];
    expect(request.method).toBe("POST");
    expect(request.url).toBe("/v1/chat/completions");
    expect(request.headers.authorization).toBe(`Bearer ${API_KEY}`);
    expect(String(request.headers["content-type"])).toContain("application/json");
    expect(request.body).toEqual({
      model: MODEL,
      messages: [
        { role: "system", content: "System prompt." },
        { role: "user", content: "User prompt." },
      ],
    });
  });

  it("sends optional provider headers such as the OpenCode session header without changing auth or model", async () => {
    const { server: fake, client } = await setup(() => ({
      status: 200,
      body: chatCompletionBody("# Tailored\n\nBody."),
    }));
    const openCodeClient = createOpenAiClient({
      baseUrl: `${fake.baseUrl}/v1`,
      apiKey: API_KEY,
      model: MODEL,
      headers: { "x-opencode-session": "ses_test-session" },
    });
    await openCodeClient.complete({ system: "s", user: "u" });
    expect(fake.requests).toHaveLength(1);
    expect(fake.requests[0].headers.authorization).toBe(`Bearer ${API_KEY}`);
    expect(fake.requests[0].headers["x-opencode-session"]).toBe("ses_test-session");
    expect((fake.requests[0].body as { model?: string }).model).toBe(MODEL);
    expect(client).toBeDefined();
  });

  it("throws structured errors without credentials or base URL for non-2xx responses and does not retry", async () => {
    const { server: fake, client } = await setup(() => ({
      status: 503,
      body: { error: { message: "upstream overloaded" } },
    }));

    const error = await captureClientError(client.complete({ system: "s", user: "u" }));
    expect(error.code).toBe("http_error");
    expect(error.status).toBe(503);
    expect(fake.requests).toHaveLength(1);
  });

  it("throws credential-free structured errors for malformed JSON, missing content, non-string content, and empty content", async () => {
    const cases: Array<{ name: string; handler: FakeAiHandler; code: string }> = [
      {
        name: "malformed JSON",
        handler: () => ({ status: 200, body: "{ not json" }),
        code: "invalid_response",
      },
      {
        name: "missing content",
        handler: () => ({ status: 200, body: { choices: [{ message: { role: "assistant" } }] } }),
        code: "missing_content",
      },
      {
        name: "non-string content",
        handler: () => ({ status: 200, body: chatCompletionBody(42) }),
        code: "missing_content",
      },
      {
        name: "empty content",
        handler: () => ({ status: 200, body: chatCompletionBody("   \n ") }),
        code: "empty_content",
      },
    ];

    for (const testCase of cases) {
      const { server: fake, client } = await setup(testCase.handler);
      const error = await captureClientError(client.complete({ system: "s", user: "u" }));
      expect(error.code, testCase.name).toBe(testCase.code);
      expect(fake.requests, testCase.name).toHaveLength(1);
      await fake.close();
      server = null;
    }
  });

  it("throws credential-free structured errors for network failures and timeouts, attempting each call only once", async () => {
    const network = await setup(() => ({ destroySocket: true }));
    const networkError = await captureClientError(
      network.client.complete({ system: "s", user: "u" }),
    );
    expect(networkError.code).toBe("network_error");
    expect(network.server.requests).toHaveLength(1);
    await network.server.close();
    server = null;

    const timeout = await setup(() => ({ hang: true }), 120);
    const startedAt = Date.now();
    const timeoutError = await captureClientError(
      timeout.client.complete({ system: "s", user: "u" }),
    );
    expect(timeoutError.code).toBe("timeout");
    expect(timeout.server.requests).toHaveLength(1);
    expect(Date.now() - startedAt).toBeLessThan(2000);
  });
});
