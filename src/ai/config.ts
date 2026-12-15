import type {
  AiConfig,
  AiProvider,
  SavedAiSettings,
} from "@/application/ports";
import {
  createOpenCodeSessionId,
  OPENCODE_SESSION_HEADER,
  opencodeBaseUrl,
  resolveOpenCodeCredential,
  type OpenCodeFailureReason,
} from "./opencode";

type EnvRecord = Record<string, string | undefined>;

export type AiConfigSource = "settings" | "environment" | "none";

export interface ResolvedAiConfig {
  config: AiConfig | null;
  source: AiConfigSource;
  provider: AiProvider | null;
  model: string | null;
  /** Base URL only for OpenAI-compatible configurations; never a secret. */
  baseUrl: string | null;
  hasApiKey: boolean;
  savedSettings: SavedAiSettings | null;
  opencodeReason: OpenCodeFailureReason | null;
}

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

/**
 * Resolves the effective AI Provider configuration for a request. A saved local
 * settings record takes precedence over the environment; the environment is
 * used only when no saved record exists. OpenCode settings resolve the key from
 * the local CLI login at resolution time and never store or expose it.
 */
export function resolveAiConfig(
  savedSettings: SavedAiSettings | null,
  env: EnvRecord = process.env as EnvRecord,
  options: { sessionId?: string } = {},
): ResolvedAiConfig {
  if (savedSettings?.provider === "openai-compatible") {
    const baseUrl = savedSettings.baseUrl.replace(/\/+$/, "");
    const config: AiConfig | null =
      baseUrl.length > 0
        ? {
            baseUrl,
            apiKey: savedSettings.apiKey,
            model: savedSettings.model,
          }
        : null;
    return {
      config,
      source: "settings",
      provider: "openai-compatible",
      model: savedSettings.model,
      baseUrl: config ? baseUrl : null,
      hasApiKey: true,
      savedSettings,
      opencodeReason: null,
    };
  }

  if (savedSettings?.provider === "opencode") {
    const credential = resolveOpenCodeCredential(env);
    if (!credential.ok) {
      return {
        config: null,
        source: "settings",
        provider: "opencode",
        model: savedSettings.model,
        baseUrl: null,
        hasApiKey: false,
        savedSettings,
        opencodeReason: credential.reason,
      };
    }
    const config: AiConfig = {
      baseUrl: opencodeBaseUrl(env),
      apiKey: credential.apiKey,
      model: savedSettings.model,
      headers: {
        [OPENCODE_SESSION_HEADER]: options.sessionId ?? createOpenCodeSessionId(),
      },
    };
    return {
      config,
      source: "settings",
      provider: "opencode",
      model: savedSettings.model,
      baseUrl: null,
      hasApiKey: false,
      savedSettings,
      opencodeReason: null,
    };
  }

  const envConfig = readAiConfig(env);
  if (envConfig) {
    return {
      config: envConfig,
      source: "environment",
      provider: "openai-compatible",
      model: envConfig.model,
      baseUrl: envConfig.baseUrl,
      hasApiKey: true,
      savedSettings: null,
      opencodeReason: null,
    };
  }
  return {
    config: null,
    source: "none",
    provider: null,
    model: null,
    baseUrl: null,
    hasApiKey: false,
    savedSettings: null,
    opencodeReason: null,
  };
}
