import { describe, expect, it } from "vitest";

import {
  clearSettingsNotice,
  formFromSettings,
  hasSavedManualKey,
  providerLabel,
  settingsPayload,
  sourceLabel,
  type AiSettingsResponse,
} from "@/ui/aiSettings";

function view(overrides: Partial<AiSettingsResponse> = {}): AiSettingsResponse {
  return {
    provider: "openai-compatible",
    source: "settings",
    available: true,
    model: "saved-model",
    baseUrl: "https://provider.example/v1",
    hasApiKey: true,
    savedOverridesEnv: true,
    opencode: { cliAvailable: true, connected: true, label: "OpenCode Go" },
    environment: {
      aiBaseUrlSet: false,
      aiApiKeySet: false,
      aiModelSet: false,
      databasePath: "/work/app/data/workbench.sqlite",
    },
    ...overrides,
  };
}

describe("AI settings UI helpers", () => {
  it("labels providers and sources consistently", () => {
    expect(providerLabel("opencode")).toBe("OpenCode (local login)");
    expect(providerLabel("openai-compatible")).toBe("OpenAI-compatible endpoint");
    expect(providerLabel(null)).toBe("Not configured");
    expect(sourceLabel("settings")).toBe("Saved settings");
    expect(sourceLabel("environment")).toBe("Environment");
    expect(sourceLabel("none")).toBe("Not configured");
  });

  it("recognizes a saved manual key only for saved OpenAI-compatible settings", () => {
    expect(hasSavedManualKey(view())).toBe(true);
    expect(hasSavedManualKey(view({ source: "environment" }))).toBe(false);
    expect(hasSavedManualKey(view({ provider: "opencode", hasApiKey: false }))).toBe(false);
    expect(hasSavedManualKey(view({ hasApiKey: false }))).toBe(false);
  });

  it("builds a form without prefilling the saved key and prefills the effective manual values", () => {
    expect(formFromSettings(view())).toEqual({
      provider: "openai-compatible",
      baseUrl: "https://provider.example/v1",
      model: "saved-model",
      apiKey: "",
    });
    expect(
      formFromSettings(
        view({
          provider: "opencode",
          model: "kimi-k3",
          baseUrl: null,
          hasApiKey: false,
        }),
      ),
    ).toEqual({ provider: "opencode", baseUrl: "", model: "kimi-k3", apiKey: "" });
    expect(
      formFromSettings(
        view({ provider: null, source: "none", model: null, baseUrl: null, hasApiKey: false }),
      ),
    ).toEqual({ provider: "openai-compatible", baseUrl: "", model: "", apiKey: "" });
  });

  it("builds a minimal payload and omits a blank manual key", () => {
    expect(
      settingsPayload({
        provider: "openai-compatible",
        baseUrl: "https://provider.example/v1",
        model: "model-a",
        apiKey: "",
      }),
    ).toEqual({
      provider: "openai-compatible",
      baseUrl: "https://provider.example/v1",
      model: "model-a",
    });
    expect(
      settingsPayload({
        provider: "openai-compatible",
        baseUrl: "https://provider.example/v1",
        model: "model-a",
        apiKey: "  secret  ",
      }),
    ).toEqual({
      provider: "openai-compatible",
      baseUrl: "https://provider.example/v1",
      model: "model-a",
      apiKey: "secret",
    });
    expect(
      settingsPayload({ provider: "opencode", baseUrl: "ignored", model: "kimi-k3", apiKey: "ignored" }),
    ).toEqual({ provider: "opencode", model: "kimi-k3" });
  });

  it("explains clearing into the environment fallback versus an unavailable provider", () => {
    expect(clearSettingsNotice(view({ source: "environment" }))).toContain("environment fallback");
    expect(clearSettingsNotice(view({ source: "none" }))).toContain("unavailable");
  });
});
