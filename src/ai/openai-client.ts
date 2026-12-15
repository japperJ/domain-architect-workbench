import type { AiClient, AiConfig } from "@/application/ports";

export type AiProviderErrorCode =
  | "timeout"
  | "network_error"
  | "http_error"
  | "invalid_response"
  | "missing_content"
  | "empty_content";

/**
 * Structured, credential-free failure raised by the AI Provider client. Error
 * messages never include the API key, base URL, or raw provider response body.
 */
export class AiProviderError extends Error {
  readonly code: AiProviderErrorCode;
  readonly status?: number;

  constructor(code: AiProviderErrorCode, message: string, status?: number) {
    super(message);
    this.name = "AiProviderError";
    this.code = code;
    if (status !== undefined) {
      this.status = status;
    }
  }
}

export interface OpenAiClientOptions {
  fetchImpl?: typeof fetch;
  /** Per-Artifact timeout; each call is attempted once with no retries. */
  timeoutMs?: number;
}

const DEFAULT_TIMEOUT_MS = 30_000;

function extractAssistantContent(payload: unknown): string | null {
  if (typeof payload !== "object" || payload === null || Array.isArray(payload)) {
    return null;
  }
  const choices = (payload as { choices?: unknown }).choices;
  if (!Array.isArray(choices) || choices.length === 0) {
    return null;
  }
  const first = choices[0];
  if (typeof first !== "object" || first === null || Array.isArray(first)) {
    return null;
  }
  const message = (first as { message?: unknown }).message;
  if (typeof message !== "object" || message === null || Array.isArray(message)) {
    return null;
  }
  const content = (message as { content?: unknown }).content;
  return typeof content === "string" ? content : null;
}

/**
 * Creates the server-only OpenAI-compatible Chat Completions client. This is
 * the only code that sends the API key or calls the provider base URL. Each
 * call is single-attempt with a per-call timeout.
 */
export function createOpenAiClient(
  config: AiConfig,
  options: OpenAiClientOptions = {},
): AiClient {
  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const baseUrl = config.baseUrl.replace(/\/+$/, "");
  const endpoint = `${baseUrl}/chat/completions`;

  return {
    async complete({ system, user }): Promise<string> {
      const signal = AbortSignal.timeout(timeoutMs);
      let response: Response;
      try {
        response = await fetchImpl(endpoint, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${config.apiKey}`,
            "Content-Type": "application/json",
            Accept: "application/json",
            ...(config.headers ?? {}),
          },
          body: JSON.stringify({
            model: config.model,
            messages: [
              { role: "system", content: system },
              { role: "user", content: user },
            ],
          }),
          signal,
        });
      } catch (error) {
        if (
          signal.aborted ||
          (error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError"))
        ) {
          throw new AiProviderError("timeout", "AI Provider request timed out.");
        }
        throw new AiProviderError("network_error", "The AI Provider could not be reached.");
      }

      if (!response.ok) {
        // Drain/cancel the body so the connection can be reused or closed cleanly.
        try {
          await response.body?.cancel();
        } catch {
          // Ignore body cleanup failures; the HTTP status is the failure.
        }
        throw new AiProviderError(
          "http_error",
          `AI Provider request failed with status ${response.status}.`,
          response.status,
        );
      }

      let text: string;
      try {
        text = await response.text();
      } catch (error) {
        if (
          signal.aborted ||
          (error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError"))
        ) {
          throw new AiProviderError("timeout", "AI Provider request timed out.");
        }
        throw new AiProviderError("network_error", "The AI Provider response could not be read.");
      }

      let payload: unknown;
      try {
        payload = JSON.parse(text) as unknown;
      } catch {
        throw new AiProviderError(
          "invalid_response",
          "The AI Provider returned an invalid JSON response.",
        );
      }

      const content = extractAssistantContent(payload);
      if (content === null) {
        throw new AiProviderError(
          "missing_content",
          "The AI Provider response did not include assistant content.",
        );
      }
      if (content.trim().length === 0) {
        throw new AiProviderError("empty_content", "The AI Provider returned empty content.");
      }
      return content;
    },
  };
}
