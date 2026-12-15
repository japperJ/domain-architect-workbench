import { describe, expect, it } from "vitest";

import { readAiConfig } from "@/ai/config";
import { getAiStatus } from "@/app/api/_lib/container";
import type { SettingsRepository } from "@/application/ports";

const EMPTY_SETTINGS_REPOSITORY: SettingsRepository = {
  get: () => null,
  set: () => undefined,
  delete: () => undefined,
};

const COMPLETE_ENV = {
  AI_BASE_URL: "https://provider.example/v1/",
  AI_API_KEY: "secret-key-123",
  AI_MODEL: "architect-model-1",
};

describe("AI Provider configuration", () => {
  it("is unavailable unless all three AI environment variables are non-empty after trimming", () => {
    expect(readAiConfig({})).toBeNull();
    expect(readAiConfig({ AI_BASE_URL: "https://provider.example/v1" })).toBeNull();
    expect(readAiConfig({ AI_BASE_URL: "https://provider.example/v1", AI_API_KEY: "key" })).toBeNull();
    expect(
      readAiConfig({ AI_API_KEY: "key", AI_MODEL: "model", AI_BASE_URL: "   " }),
    ).toBeNull();
    expect(
      readAiConfig({ AI_BASE_URL: "https://x", AI_MODEL: "model", AI_API_KEY: "\t\n" }),
    ).toBeNull();
    expect(
      readAiConfig({ AI_BASE_URL: "https://x", AI_API_KEY: "key", AI_MODEL: "  " }),
    ).toBeNull();
    expect(readAiConfig({ AI_BASE_URL: "///", AI_API_KEY: "key", AI_MODEL: "model" })).toBeNull();
  });

  it("returns trimmed configuration and strips trailing slashes from the base URL", () => {
    expect(
      readAiConfig({
        AI_BASE_URL: "  https://provider.example/v1///  ",
        AI_API_KEY: "  secret-key-123  ",
        AI_MODEL: "  architect-model-1  ",
      }),
    ).toEqual({
      baseUrl: "https://provider.example/v1",
      apiKey: "secret-key-123",
      model: "architect-model-1",
    });
  });

  it("exposes only availability and model name in AI status, never the API key or base URL", () => {
    const available = getAiStatus(COMPLETE_ENV, { settingsRepository: EMPTY_SETTINGS_REPOSITORY });
    expect(available).toEqual({ available: true, model: "architect-model-1" });
    const serialized = JSON.stringify(available);
    expect(serialized).not.toContain("secret-key-123");
    expect(serialized).not.toContain("provider.example");
    expect(Object.keys(available).sort()).toEqual(["available", "model"]);

    for (const incomplete of [
      {},
      { ...COMPLETE_ENV, AI_BASE_URL: "" },
      { ...COMPLETE_ENV, AI_API_KEY: " " },
      { ...COMPLETE_ENV, AI_MODEL: undefined },
    ]) {
      const status = getAiStatus(incomplete, { settingsRepository: EMPTY_SETTINGS_REPOSITORY });
      expect(status).toEqual({ available: false, model: null });
      expect(Object.keys(status).sort()).toEqual(["available", "model"]);
      expect(JSON.stringify(status)).not.toContain("secret-key-123");
      expect(JSON.stringify(status)).not.toContain("provider.example");
    }
  });

  it("reads AI configuration from the environment at request time rather than caching it", () => {
    const keys = ["AI_BASE_URL", "AI_API_KEY", "AI_MODEL"] as const;
    const original = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
    try {
      for (const key of keys) {
        delete process.env[key];
      }
      expect(getAiStatus(process.env, { settingsRepository: EMPTY_SETTINGS_REPOSITORY })).toEqual({ available: false, model: null });

      process.env.AI_BASE_URL = "http://127.0.0.1:9999/v1";
      process.env.AI_API_KEY = "runtime-key";
      process.env.AI_MODEL = "runtime-model-a";
      expect(getAiStatus(process.env, { settingsRepository: EMPTY_SETTINGS_REPOSITORY })).toEqual({ available: true, model: "runtime-model-a" });

      process.env.AI_MODEL = "runtime-model-b";
      expect(getAiStatus(process.env, { settingsRepository: EMPTY_SETTINGS_REPOSITORY })).toEqual({ available: true, model: "runtime-model-b" });

      delete process.env.AI_API_KEY;
      expect(getAiStatus(process.env, { settingsRepository: EMPTY_SETTINGS_REPOSITORY })).toEqual({ available: false, model: null });
    } finally {
      for (const key of keys) {
        if (original[key] === undefined) {
          delete process.env[key];
        } else {
          process.env[key] = original[key];
        }
      }
    }
  });
});
