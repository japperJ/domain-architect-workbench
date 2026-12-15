import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { resolveAiConfig } from "@/ai/config";
import { OPENCODE_SESSION_HEADER, clearOpenCodeCache } from "@/ai/opencode";
import {
  AI_SETTINGS_KEY,
  buildAiSettingsView,
  normalizeSavedAiSettings,
} from "@/ai/settings";
import {
  clearAiSettings,
  getAiSettings,
  getAiStatus,
  getServices,
  saveAiSettings,
} from "@/app/api/_lib/container";
import { ApiError, validationError } from "@/application/errors";
import { parseAiSettingsInput } from "@/application/requests";
import type { SavedAiSettings } from "@/application/ports";
import { openDatabase } from "@/persistence/sqlite/db";
import {
  chatCompletionBody,
  startFakeAiServer,
  type FakeAiHandler,
  type FakeAiRequest,
  type FakeAiServer,
} from "../support/fake-ai-server";
import { createTempDatabasePath, type TempDatabase } from "../support/temp-db";

const MANUAL_KEY = "manual-settings-secret";
const ENV_KEY = "environment-secret";
const OPENCODE_KEY = "opencode-cli-secret";
const MARKDOWN_OPEN = "<deterministic_artifact_markdown>";
const MARKDOWN_CLOSE = "</deterministic_artifact_markdown>";

const directories: string[] = [];
let server: FakeAiServer | null = null;
let temp: TempDatabase | null = null;

afterEach(async () => {
  clearOpenCodeCache();
  if (server) {
    await server.close();
    server = null;
  }
  if (temp) {
    temp.cleanup();
    temp = null;
  }
  for (const directory of directories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

function fakeOpencodeCli(): string {
  const directory = mkdtempSync(join(tmpdir(), "daw-settings-cli-"));
  directories.push(directory);
  const path = join(directory, "opencode");
  writeFileSync(
    path,
    `#!/bin/sh
if [ "$1" = "auth" ] && [ "$2" = "export" ]; then
  printf '[{"integrationID":"opencode-go","label":"OpenCode Go","active":true,"value":{"type":"key","key":"${OPENCODE_KEY}"}}]'
  exit 0
fi
if [ "$1" = "models" ]; then
  printf 'opencode-go/kimi-k3\\nopencode-go/glm-5.3\\n'
  exit 0
fi
exit 2
`,
    { mode: 0o755 },
  );
  chmodSync(path, 0o755);
  return path;
}

function userContent(request: FakeAiRequest): string {
  const body = request.body as { messages?: Array<{ role: string; content: string }> } | null;
  return body?.messages?.find((message) => message.role === "user")?.content ?? "";
}

function tailoredHandler(): FakeAiHandler {
  return (request) => {
    const content = userContent(request);
    const start = content.indexOf(MARKDOWN_OPEN);
    const end = content.indexOf(MARKDOWN_CLOSE);
    if (start === -1 || end === -1) {
      return { status: 400, body: { error: "missing markdown" } };
    }
    const markdown = content.slice(start + MARKDOWN_OPEN.length, end).trim();
    const lines = markdown.split(/\r?\n/);
    const firstSection = lines.findIndex((line) => /^## /.test(line));
    lines.splice(firstSection + 1, 0, "", "### Settings-tailored detail", "", "Tailored.");
    return { status: 200, body: chatCompletionBody(`${lines.join("\n")}\n`) };
  };
}

function tempEnv(extra: Record<string, string> = {}): Record<string, string> {
  if (!temp) {
    temp = createTempDatabasePath();
  }
  return {
    DATABASE_PATH: temp.dbPath,
    DAW_OPENCODE_BIN: "/tmp/daw-definitely-missing-opencode",
    ...extra,
  };
}

async function makeWorkbenchEnv(): Promise<Record<string, string>> {
  server = await startFakeAiServer(tailoredHandler());
  return tempEnv({
    AI_BASE_URL: "https://environment-provider.invalid/v1",
    AI_API_KEY: ENV_KEY,
    AI_MODEL: "environment-model",
  });
}

function storedValue(env: Record<string, string>): string {
  const db = openDatabase(env.DATABASE_PATH);
  try {
    const row = db.prepare("SELECT value FROM app_settings WHERE key = ?").get(AI_SETTINGS_KEY) as
      | { value: string }
      | undefined;
    return row?.value ?? "";
  } finally {
    db.close();
  }
}

describe("AI settings validation", () => {
  it("accepts OpenCode settings with a trimmed model and no API key", () => {
    expect(parseAiSettingsInput({ provider: "opencode", model: "  kimi-k3  " })).toEqual({
      settings: { provider: "opencode", model: "kimi-k3" },
    });
    expect(parseAiSettingsInput({ provider: "opencode", model: "glm-5.3" }, {
      provider: "openai-compatible",
      baseUrl: "https://provider.example/v1",
      apiKey: MANUAL_KEY,
      model: "old-model",
    })).toEqual({ settings: { provider: "opencode", model: "glm-5.3" } });
  });

  it("rejects manual credentials and blank models for OpenCode", () => {
    let error: unknown;
    try {
      parseAiSettingsInput({
        provider: "opencode",
        model: "kimi-k3",
        apiKey: MANUAL_KEY,
        baseUrl: "https://provider.example/v1",
      });
    } catch (caught) {
      error = caught;
    }
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({
      status: 400,
      code: "VALIDATION_ERROR",
      fields: {
        apiKey: "OpenCode uses the local CLI login; do not send an API key.",
        baseUrl: "OpenCode uses a fixed endpoint; do not send a base URL.",
      },
    });
    expect(JSON.stringify(error)).not.toContain(MANUAL_KEY);

    expect(() => parseAiSettingsInput({ provider: "opencode", model: "   " })).toThrowError(
      /invalid or missing fields/,
    );
  });

  it("requires base URL, model, and an API key on the first manual save", () => {
    let error: unknown;
    try {
      parseAiSettingsInput({ provider: "openai-compatible" });
    } catch (caught) {
      error = caught;
    }
    expect(error).toMatchObject({
      status: 400,
      code: "VALIDATION_ERROR",
      fields: {
        baseUrl: "Base URL is required.",
        model: "Model is required.",
        apiKey: "API key is required.",
      },
    });
    expect(JSON.stringify(error)).not.toContain(MANUAL_KEY);
  });

  it("normalizes manual base URLs and trims model and key values", () => {
    expect(
      parseAiSettingsInput({
        provider: "openai-compatible",
        baseUrl: "  https://provider.example/v1///  ",
        model: "  model-a  ",
        apiKey: `  ${MANUAL_KEY}  `,
      }),
    ).toEqual({
      settings: {
        provider: "openai-compatible",
        baseUrl: "https://provider.example/v1",
        model: "model-a",
        apiKey: MANUAL_KEY,
      },
    });
  });

  it("validates the manual base URL protocol, host, and credentials while omitting secret values from field errors", () => {
    const invalidUrls = [
      "not a url",
      "ftp://provider.example/v1",
      "http://",
      "https://user:password@provider.example/v1",
    ];
    for (const baseUrl of invalidUrls) {
      let error: unknown;
      try {
        parseAiSettingsInput({
          provider: "openai-compatible",
          baseUrl,
          model: "model-a",
          apiKey: MANUAL_KEY,
        });
      } catch (caught) {
        error = caught;
      }
      expect(error, baseUrl).toMatchObject({ status: 400, code: "VALIDATION_ERROR" });
      expect(JSON.stringify(error), baseUrl).not.toContain(MANUAL_KEY);
    }
  });

  it("keeps a saved manual key when the edit leaves apiKey blank or omitted and requires it when switching from OpenCode", () => {
    const existing: SavedAiSettings = {
      provider: "openai-compatible",
      baseUrl: "https://provider.example/v1",
      apiKey: MANUAL_KEY,
      model: "old-model",
    };
    for (const apiKey of [undefined, "", "   "]) {
      const parsed = parseAiSettingsInput(
        {
          provider: "openai-compatible",
          baseUrl: "https://provider.example/v1",
          model: "new-model",
          ...(apiKey === undefined ? {} : { apiKey }),
        },
        existing,
      );
      expect(parsed.settings).toEqual({
        provider: "openai-compatible",
        baseUrl: "https://provider.example/v1",
        model: "new-model",
        apiKey: MANUAL_KEY,
      });
    }

    expect(() =>
      parseAiSettingsInput(
        {
          provider: "openai-compatible",
          baseUrl: "https://provider.example/v1",
          model: "new-model",
        },
        { provider: "opencode", model: "kimi-k3" },
      ),
    ).toThrowError(/invalid or missing fields/);
  });

  it("rejects unknown fields, non-object bodies, and non-string keys without echoing a key", () => {
    expect(() => parseAiSettingsInput(null)).toThrowError(/JSON object/);
    let error: unknown;
    try {
      parseAiSettingsInput({
        provider: "openai-compatible",
        baseUrl: "https://provider.example/v1",
        model: "model-a",
        apiKey: 42,
        surprise: "value",
      });
    } catch (caught) {
      error = caught;
    }
    expect(error).toMatchObject({
      fields: {
        apiKey: "API key must be a string.",
        surprise: "Unknown field.",
      },
    });
    expect(JSON.stringify(error)).not.toContain(MANUAL_KEY);
  });
});

describe("AI settings normalization and resolution precedence", () => {
  it("normalizes stored records and discards unexpected fields, including stray keys on OpenCode", () => {
    expect(
      normalizeSavedAiSettings({
        provider: "openai-compatible",
        baseUrl: "https://provider.example/v1/",
        apiKey: MANUAL_KEY,
        model: "model-a",
        extra: "ignored",
      }),
    ).toEqual({
      provider: "openai-compatible",
      baseUrl: "https://provider.example/v1",
      apiKey: MANUAL_KEY,
      model: "model-a",
    });
    expect(
      normalizeSavedAiSettings({
        provider: "opencode",
        model: "kimi-k3",
        apiKey: "stray-secret",
      }),
    ).toEqual({ provider: "opencode", model: "kimi-k3" });
    expect(normalizeSavedAiSettings({ provider: "opencode", model: "  " })).toBeNull();
    expect(normalizeSavedAiSettings({ provider: "unknown" })).toBeNull();
  });

  it("gives saved manual settings precedence over complete environment fallback", () => {
    const saved: SavedAiSettings = {
      provider: "openai-compatible",
      baseUrl: "https://saved.example/v1",
      apiKey: MANUAL_KEY,
      model: "saved-model",
    };
    const resolved = resolveAiConfig(saved, {
      AI_BASE_URL: "https://environment.example/v1",
      AI_API_KEY: ENV_KEY,
      AI_MODEL: "environment-model",
    });
    expect(resolved).toMatchObject({
      source: "settings",
      provider: "openai-compatible",
      model: "saved-model",
      baseUrl: "https://saved.example/v1",
      hasApiKey: true,
    });
    expect(resolved.config).toEqual({
      baseUrl: "https://saved.example/v1",
      apiKey: MANUAL_KEY,
      model: "saved-model",
    });
  });

  it("uses environment fallback only without saved settings, and reports none when the fallback is incomplete", () => {
    expect(
      resolveAiConfig(null, {
        AI_BASE_URL: "https://environment.example/v1/",
        AI_API_KEY: ENV_KEY,
        AI_MODEL: "environment-model",
      }),
    ).toMatchObject({
      source: "environment",
      provider: "openai-compatible",
      model: "environment-model",
      baseUrl: "https://environment.example/v1",
      hasApiKey: true,
      config: {
        baseUrl: "https://environment.example/v1",
        apiKey: ENV_KEY,
        model: "environment-model",
      },
    });
    expect(resolveAiConfig(null, { AI_BASE_URL: "https://environment.example/v1" })).toMatchObject({
      source: "none",
      provider: null,
      model: null,
      baseUrl: null,
      hasApiKey: false,
      config: null,
    });
  });

  it("resolves OpenCode at request time with the fixed endpoint, CLI credential, model, and a stable session header", () => {
    const path = fakeOpencodeCli();
    const saved: SavedAiSettings = { provider: "opencode", model: "kimi-k3" };
    const env = {
      DAW_OPENCODE_BIN: path,
      DAW_OPENCODE_BASE_URL: "http://127.0.0.1:3212/v1///",
      AI_BASE_URL: "https://environment.example/v1",
      AI_API_KEY: ENV_KEY,
      AI_MODEL: "environment-model",
    };
    const first = resolveAiConfig(saved, env, { sessionId: "ses_test-session" });
    expect(first).toMatchObject({
      source: "settings",
      provider: "opencode",
      model: "kimi-k3",
      baseUrl: null,
      hasApiKey: false,
      config: {
        baseUrl: "http://127.0.0.1:3212/v1",
        apiKey: OPENCODE_KEY,
        model: "kimi-k3",
        headers: { [OPENCODE_SESSION_HEADER]: "ses_test-session" },
      },
    });
    const second = resolveAiConfig(saved, env);
    expect(second.config?.headers?.[OPENCODE_SESSION_HEADER]).toMatch(/^ses_[0-9a-f-]{36}$/);
    expect(JSON.stringify(saved)).not.toContain(OPENCODE_KEY);
  });

  it("reports OpenCode unavailable with a safe reason when the CLI is missing, without falling back to env", () => {
    const resolved = resolveAiConfig(
      { provider: "opencode", model: "kimi-k3" },
      {
        DAW_OPENCODE_BIN: "/tmp/daw-definitely-missing-opencode",
        AI_BASE_URL: "https://environment.example/v1",
        AI_API_KEY: ENV_KEY,
        AI_MODEL: "environment-model",
      },
    );
    expect(resolved).toEqual({
      config: null,
      source: "settings",
      provider: "opencode",
      model: "kimi-k3",
      baseUrl: null,
      hasApiKey: false,
      savedSettings: { provider: "opencode", model: "kimi-k3" },
      opencodeReason: "cli_missing",
    });
    expect(JSON.stringify(resolved)).not.toContain(ENV_KEY);
  });
});

describe("safe AI settings view", () => {
  it("never includes an API key or OpenCode credential and shows only set/not-set environment flags", () => {
    const saved: SavedAiSettings = {
      provider: "openai-compatible",
      baseUrl: "https://saved.example/v1",
      apiKey: MANUAL_KEY,
      model: "saved-model",
    };
    const view = buildAiSettingsView({
      resolved: resolveAiConfig(saved, {}),
      saved,
      env: {
        AI_BASE_URL: "https://environment.example/v1",
        AI_API_KEY: ENV_KEY,
        AI_MODEL: "environment-model",
        DATABASE_PATH: "./data/workbench.sqlite",
      },
      databasePath: "/work/app/data/workbench.sqlite",
      opencode: { cliAvailable: true, connected: false, label: null },
    });
    expect(view).toEqual({
      provider: "openai-compatible",
      source: "settings",
      available: true,
      model: "saved-model",
      baseUrl: "https://saved.example/v1",
      hasApiKey: true,
      savedOverridesEnv: true,
      opencode: { cliAvailable: true, connected: false, label: null },
      environment: {
        aiBaseUrlSet: true,
        aiApiKeySet: true,
        aiModelSet: true,
        databasePath: "/work/app/data/workbench.sqlite",
      },
    });
    const serialized = JSON.stringify(view);
    expect(serialized).not.toContain(MANUAL_KEY);
    expect(serialized).not.toContain(ENV_KEY);
    expect(serialized).not.toContain("environment.example");

    const opencode = buildAiSettingsView({
      resolved: resolveAiConfig(
        { provider: "opencode", model: "kimi-k3" },
        { DAW_OPENCODE_BIN: "/tmp/daw-definitely-missing-opencode" },
      ),
      saved: { provider: "opencode", model: "kimi-k3" },
      env: { DAW_OPENCODE_BIN: "/tmp/daw-definitely-missing-opencode" },
      databasePath: "/work/app/data/workbench.sqlite",
    });
    expect(opencode).toMatchObject({
      provider: "opencode",
      source: "settings",
      available: false,
      model: "kimi-k3",
      baseUrl: null,
      hasApiKey: false,
      savedOverridesEnv: true,
      opencode: { cliAvailable: false, connected: false, label: null },
    });
    expect(JSON.stringify(opencode)).not.toContain(OPENCODE_KEY);
  });
});

describe("AI settings container integration", () => {
  it("saves, reads, and clears manual settings with no API key in responses, and generation uses the saved config", async () => {
    const env = await makeWorkbenchEnv();
    const saved = saveAiSettings(
      {
        provider: "openai-compatible",
        baseUrl: `${server!.baseUrl}/v1///`,
        model: "saved-generation-model",
        apiKey: MANUAL_KEY,
      },
      env,
    );
    expect(saved).toMatchObject({
      provider: "openai-compatible",
      source: "settings",
      available: true,
      model: "saved-generation-model",
      baseUrl: `${server!.baseUrl}/v1`,
      hasApiKey: true,
      savedOverridesEnv: true,
    });
    expect(JSON.stringify(saved)).not.toContain(MANUAL_KEY);
    expect(JSON.stringify(saved)).not.toContain(ENV_KEY);
    expect(getAiStatus(env)).toEqual({ available: true, model: "saved-generation-model" });
    expect(getAiSettings(env)).toEqual(saved);
    expect(storedValue(env)).not.toContain("environment-model");

    const services = getServices(env);
    const task = await services.loadSeedExample("quick-change");
    const regenerated = await services.regenerate(task.id, { aiTailoring: true });
    expect(regenerated.latestRevision.aiTailoring).toMatchObject({
      outcome: "applied",
      model: "saved-generation-model",
    });
    expect(server!.requests).toHaveLength(8);
    for (const request of server!.requests) {
      expect(request.url).toBe("/v1/chat/completions");
      expect(request.headers.authorization).toBe(`Bearer ${MANUAL_KEY}`);
      expect(request.headers["x-opencode-session"]).toBeUndefined();
      expect((request.body as { model?: string }).model).toBe("saved-generation-model");
    }

    const cleared = clearAiSettings(env);
    expect(cleared).toMatchObject({
      provider: "openai-compatible",
      source: "environment",
      model: "environment-model",
      baseUrl: "https://environment-provider.invalid/v1",
      hasApiKey: true,
      savedOverridesEnv: false,
    });
    expect(getAiStatus(env)).toEqual({ available: true, model: "environment-model" });
    expect(storedValue(env)).toBe("");
  });

  it("saves OpenCode settings without a key, generates with the CLI credential and stable session header, and never stores the key", async () => {
    const fake = await startFakeAiServer(tailoredHandler());
    server = fake;
    const env = tempEnv({
      DAW_OPENCODE_BIN: fakeOpencodeCli(),
      DAW_OPENCODE_BASE_URL: `${fake.baseUrl}/v1`,
      AI_BASE_URL: "https://environment-provider.invalid/v1",
      AI_API_KEY: ENV_KEY,
      AI_MODEL: "environment-model",
    });
    const saved = saveAiSettings({ provider: "opencode", model: "kimi-k3" }, env);
    expect(saved).toMatchObject({
      provider: "opencode",
      source: "settings",
      available: true,
      model: "kimi-k3",
      baseUrl: null,
      hasApiKey: false,
      savedOverridesEnv: true,
      opencode: { cliAvailable: true, connected: true, label: "OpenCode Go" },
    });
    expect(JSON.stringify(saved)).not.toContain(OPENCODE_KEY);
    expect(getAiStatus(env)).toEqual({ available: true, model: "kimi-k3" });
    const stored = storedValue(env);
    expect(stored).toBe('{"provider":"opencode","model":"kimi-k3"}');
    expect(stored).not.toContain(OPENCODE_KEY);

    const services = getServices(env);
    const task = await services.loadSeedExample("quick-change");
    const regenerated = await services.regenerate(task.id, { aiTailoring: true });
    expect(regenerated.latestRevision.aiTailoring).toMatchObject({
      outcome: "applied",
      model: "kimi-k3",
    });
    expect(fake.requests).toHaveLength(8);
    const sessionIds = new Set<string>();
    for (const request of fake.requests) {
      expect(request.headers.authorization).toBe(`Bearer ${OPENCODE_KEY}`);
      expect((request.body as { model?: string }).model).toBe("kimi-k3");
      const session = request.headers[OPENCODE_SESSION_HEADER];
      expect(typeof session).toBe("string");
      sessionIds.add(String(session));
    }
    expect(sessionIds.size).toBe(1);
    expect([...sessionIds][0]).toMatch(/^ses_[0-9a-f-]{36}$/);
  });

  it("allows saving OpenCode while the CLI is not connected and keeps AI unavailable until it connects", () => {
    const env = tempEnv({
      DAW_OPENCODE_BIN: "/tmp/daw-definitely-missing-opencode",
      AI_BASE_URL: "https://environment-provider.invalid/v1",
      AI_API_KEY: ENV_KEY,
      AI_MODEL: "environment-model",
    });
    const saved = saveAiSettings({ provider: "opencode", model: "glm-5.3" }, env);
    expect(saved).toMatchObject({
      provider: "opencode",
      source: "settings",
      available: false,
      model: "glm-5.3",
      savedOverridesEnv: true,
      opencode: { cliAvailable: false, connected: false, label: null },
    });
    expect(getAiStatus(env)).toEqual({ available: false, model: null });
    expect(JSON.stringify(saved)).not.toContain(ENV_KEY);
  });

  it("clears saved settings to an unavailable state when no environment fallback exists", () => {
    const env = tempEnv();
    saveAiSettings(
      {
        provider: "openai-compatible",
        baseUrl: "https://saved.example/v1",
        model: "saved-model",
        apiKey: MANUAL_KEY,
      },
      env,
    );
    const cleared = clearAiSettings(env);
    expect(cleared).toMatchObject({
      provider: null,
      source: "none",
      available: false,
      model: null,
      savedOverridesEnv: false,
    });
    expect(getAiStatus(env)).toEqual({ available: false, model: null });
  });

  it("does not retain a manual key when switching to OpenCode", () => {
    const env = tempEnv();
    saveAiSettings(
      {
        provider: "openai-compatible",
        baseUrl: "https://saved.example/v1",
        model: "saved-model",
        apiKey: MANUAL_KEY,
      },
      env,
    );
    saveAiSettings({ provider: "opencode", model: "kimi-k3" }, env);
    expect(storedValue(env)).toBe('{"provider":"opencode","model":"kimi-k3"}');
    expect(storedValue(env)).not.toContain(MANUAL_KEY);
  });
});

describe("settings validation error construction", () => {
  it("keeps the stable shared error shape", () => {
    const error = validationError("The AI settings contain invalid or missing fields.", {
      baseUrl: "Base URL is required.",
    });
    expect(error).toMatchObject({
      status: 400,
      code: "VALIDATION_ERROR",
      fields: { baseUrl: "Base URL is required." },
    });
  });
});
