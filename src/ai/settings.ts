import type {
  AiProvider,
  SavedAiSettings,
  SettingsRepository,
} from "@/application/ports";
import type { AiConfigSource, ResolvedAiConfig } from "./config";
import {
  inspectOpenCodeConnection,
  type OpenCodeConnectionInfo,
} from "./opencode";

/** Key of the single AI settings record stored in the local app_settings table. */
export const AI_SETTINGS_KEY = "ai";

type EnvRecord = Record<string, string | undefined>;

function nonEmpty(value: unknown): string | null {
  if (typeof value !== "string") {
    return null;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

/**
 * Validates and normalizes a persisted AI settings record, returning a fresh
 * object with only the expected fields so unexpected stored properties (such
 * as a stray manual key on an OpenCode record) can never be propagated.
 */
export function normalizeSavedAiSettings(value: unknown): SavedAiSettings | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return null;
  }
  const record = value as Record<string, unknown>;
  if (record.provider === "openai-compatible") {
    const baseUrl = nonEmpty(record.baseUrl);
    const apiKey = nonEmpty(record.apiKey);
    const model = nonEmpty(record.model);
    if (baseUrl === null || apiKey === null || model === null) {
      return null;
    }
    const normalizedBaseUrl = baseUrl.replace(/\/+$/, "");
    if (normalizedBaseUrl.length === 0) {
      return null;
    }
    return {
      provider: "openai-compatible",
      baseUrl: normalizedBaseUrl,
      apiKey,
      model,
    };
  }
  if (record.provider === "opencode") {
    const model = nonEmpty(record.model);
    if (model === null) {
      return null;
    }
    return { provider: "opencode", model };
  }
  return null;
}

export function readStoredAiSettings(repository: SettingsRepository): SavedAiSettings | null {
  return normalizeSavedAiSettings(repository.get(AI_SETTINGS_KEY));
}

export interface AiEnvironmentSummary {
  aiBaseUrlSet: boolean;
  aiApiKeySet: boolean;
  aiModelSet: boolean;
  databasePath: string;
}

/**
 * Safe, browser-facing AI settings state. Never includes an API key or any
 * OpenCode credential. `baseUrl` is returned only for OpenAI-compatible
 * configuration so the manual endpoint can be edited.
 */
export interface AiSettingsView {
  provider: AiProvider | null;
  source: AiConfigSource;
  available: boolean;
  model: string | null;
  baseUrl: string | null;
  hasApiKey: boolean;
  savedOverridesEnv: boolean;
  opencode: OpenCodeConnectionInfo;
  environment: AiEnvironmentSummary;
}

export function buildAiSettingsView(input: {
  resolved: ResolvedAiConfig;
  saved: SavedAiSettings | null;
  env: EnvRecord;
  databasePath: string;
  opencode?: OpenCodeConnectionInfo;
}): AiSettingsView {
  const { resolved, saved, env, databasePath } = input;
  const opencode = input.opencode ?? inspectOpenCodeConnection(env);
  return {
    provider: resolved.provider,
    source: resolved.source,
    available: resolved.config !== null,
    model: resolved.model,
    baseUrl: resolved.provider === "openai-compatible" ? resolved.baseUrl : null,
    hasApiKey: resolved.hasApiKey,
    savedOverridesEnv: saved !== null,
    opencode: {
      cliAvailable: opencode.cliAvailable,
      connected: opencode.connected,
      label: opencode.label,
    },
    environment: {
      aiBaseUrlSet: nonEmpty(env.AI_BASE_URL) !== null,
      aiApiKeySet: nonEmpty(env.AI_API_KEY) !== null,
      aiModelSet: nonEmpty(env.AI_MODEL) !== null,
      databasePath,
    },
  };
}
