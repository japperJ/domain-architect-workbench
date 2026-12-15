import type { AiConfig } from "@/application/ports";

type EnvRecord = Record<string, string | undefined>;

function nonEmpty(value: string | undefined): string | null {
  if (typeof value !== "string") {
    return null;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

/**
 * Reads the server-only AI Provider configuration from the environment at call
 * time. Returns null unless AI_BASE_URL, AI_API_KEY, and AI_MODEL are all
 * non-empty after trimming. Trailing slashes are stripped from the base URL.
 *
 * This module is the only reader of AI_* environment variables and must never
 * be imported into client components.
 */
export function readAiConfig(env: EnvRecord = process.env as EnvRecord): AiConfig | null {
  const rawBaseUrl = nonEmpty(env.AI_BASE_URL);
  const apiKey = nonEmpty(env.AI_API_KEY);
  const model = nonEmpty(env.AI_MODEL);
  if (rawBaseUrl === null || apiKey === null || model === null) {
    return null;
  }
  const baseUrl = rawBaseUrl.replace(/\/+$/, "");
  if (baseUrl.length === 0) {
    return null;
  }
  return { baseUrl, apiKey, model };
}
