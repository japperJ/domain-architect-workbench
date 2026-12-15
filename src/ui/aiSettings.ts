export type AiProvider = "openai-compatible" | "opencode";
export type AiSettingsSource = "settings" | "environment" | "none";

export interface AiSettingsEnvironmentSummary {
  aiBaseUrlSet: boolean;
  aiApiKeySet: boolean;
  aiModelSet: boolean;
  databasePath: string;
}

export interface OpenCodeConnectionSummary {
  cliAvailable: boolean;
  connected: boolean;
  label: string | null;
}

export interface AiSettingsResponse {
  provider: AiProvider | null;
  source: AiSettingsSource;
  available: boolean;
  model: string | null;
  baseUrl: string | null;
  hasApiKey: boolean;
  savedOverridesEnv: boolean;
  opencode: OpenCodeConnectionSummary;
  environment: AiSettingsEnvironmentSummary;
}

export interface OpenCodeSettingsResponse extends OpenCodeConnectionSummary {
  models: string[];
}

export interface AiSettingsForm {
  provider: AiProvider;
  baseUrl: string;
  model: string;
  apiKey: string;
}

export const OPENCODE_FALLBACK_MODELS: readonly string[] = ["kimi-k3", "glm-5.3"];

export function providerLabel(provider: AiProvider | null): string {
  if (provider === "opencode") {
    return "OpenCode (local login)";
  }
  if (provider === "openai-compatible") {
    return "OpenAI-compatible endpoint";
  }
  return "Not configured";
}

export function sourceLabel(source: AiSettingsSource): string {
  if (source === "settings") {
    return "Saved settings";
  }
  if (source === "environment") {
    return "Environment";
  }
  return "Not configured";
}

/** True only when a manual API key is persisted in saved settings. */
export function hasSavedManualKey(view: AiSettingsResponse): boolean {
  return (
    view.source === "settings" &&
    view.provider === "openai-compatible" &&
    view.hasApiKey
  );
}

/** Builds the editable form state from the safe settings view; the key stays blank. */
export function formFromSettings(view: AiSettingsResponse): AiSettingsForm {
  return {
    provider: view.provider ?? "openai-compatible",
    baseUrl: view.provider === "openai-compatible" ? (view.baseUrl ?? "") : "",
    model: view.provider ? (view.model ?? "") : "",
    apiKey: "",
  };
}

export function settingsPayload(form: AiSettingsForm): Record<string, unknown> {
  if (form.provider === "opencode") {
    return { provider: "opencode", model: form.model };
  }
  const apiKey = form.apiKey.trim();
  return {
    provider: "openai-compatible",
    baseUrl: form.baseUrl,
    model: form.model,
    ...(apiKey.length > 0 ? { apiKey } : {}),
  };
}

export function clearSettingsNotice(view: AiSettingsResponse): string {
  if (view.source === "environment") {
    return "Saved settings cleared. AI now uses the environment fallback.";
  }
  return "Saved settings cleared. AI is unavailable until a provider is configured.";
}
