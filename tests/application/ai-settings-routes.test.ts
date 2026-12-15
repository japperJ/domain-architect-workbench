import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  DELETE as deleteSettings,
  GET as getSettings,
  PATCH as patchSettings,
  POST as postSettings,
  PUT as putSettings,
} from "@/app/api/ai/settings/route";
import { GET as getOpenCode, POST as postOpenCode } from "@/app/api/ai/opencode/route";
import { clearOpenCodeCache } from "@/ai/opencode";
import { AI_SETTINGS_KEY } from "@/ai/settings";
import { openDatabase } from "@/persistence/sqlite/db";
import { createTempDatabasePath, type TempDatabase } from "../support/temp-db";

const ENV_KEY = "route-environment-secret";
const SAVED_KEY = "route-saved-secret";
const OPENCODE_KEY = "route-opencode-secret";
const ENV_KEYS = [
  "DATABASE_PATH",
  "DAW_OPENCODE_BIN",
  "AI_BASE_URL",
  "AI_API_KEY",
  "AI_MODEL",
] as const;

let temp: TempDatabase;
let originalEnv: Record<string, string | undefined>;
let cliDirectory: string | null = null;

beforeEach(() => {
  temp = createTempDatabasePath();
  originalEnv = Object.fromEntries(ENV_KEYS.map((key) => [key, process.env[key]]));
  process.env.DATABASE_PATH = temp.dbPath;
  process.env.DAW_OPENCODE_BIN = "/tmp/daw-route-missing-opencode";
  process.env.AI_BASE_URL = "https://environment.example/v1";
  process.env.AI_API_KEY = ENV_KEY;
  process.env.AI_MODEL = "environment-route-model";
  clearOpenCodeCache();
});

afterEach(() => {
  for (const key of ENV_KEYS) {
    if (originalEnv[key] === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = originalEnv[key];
    }
  }
  clearOpenCodeCache();
  if (cliDirectory) {
    rmSync(cliDirectory, { recursive: true, force: true });
    cliDirectory = null;
  }
  temp.cleanup();
});

function fakeCli(): string {
  const directory = mkdtempSync(join(tmpdir(), "daw-route-cli-"));
  cliDirectory = directory;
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

function jsonRequest(method: string, body: unknown): Request {
  return new Request("http://localhost/api/ai/settings", {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

async function bodyOf(response: Response): Promise<Record<string, unknown>> {
  return (await response.json()) as Record<string, unknown>;
}

function storedSettings(): string {
  const db = openDatabase(temp.dbPath);
  try {
    const row = db.prepare("SELECT value FROM app_settings WHERE key = ?").get(AI_SETTINGS_KEY) as
      | { value: string }
      | undefined;
    return row?.value ?? "";
  } finally {
    db.close();
  }
}

describe("AI settings HTTP routes", () => {
  it("returns no-store safe settings without an API key", async () => {
    const response = await getSettings();
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    const body = await bodyOf(response);
    expect(body).toMatchObject({
      provider: "openai-compatible",
      source: "environment",
      available: true,
      model: "environment-route-model",
      baseUrl: "https://environment.example/v1",
      hasApiKey: true,
      savedOverridesEnv: false,
      environment: {
        aiBaseUrlSet: true,
        aiApiKeySet: true,
        aiModelSet: true,
        databasePath: temp.dbPath,
      },
    });
    expect(JSON.stringify(body)).not.toContain(ENV_KEY);
  });

  it("strictly validates bodies with the stable error shape and never echoes a submitted key", async () => {
    const invalidJson = await putSettings(
      new Request("http://localhost/api/ai/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: "{ not json",
      }),
    );
    expect(invalidJson.status).toBe(400);
    expect(invalidJson.headers.get("Cache-Control")).toBe("no-store");
    expect(await bodyOf(invalidJson)).toEqual({
      code: "VALIDATION_ERROR",
      message: "The request body must be valid JSON.",
      fields: { body: "Provide a valid JSON request body." },
    });

    const invalidFields = await putSettings(
      jsonRequest("PUT", {
        provider: "openai-compatible",
        baseUrl: "not a url",
        model: " ",
        apiKey: SAVED_KEY,
        extra: "ignored",
      }),
    );
    expect(invalidFields.status).toBe(400);
    const invalidBody = await bodyOf(invalidFields);
    expect(invalidBody).toMatchObject({
      code: "VALIDATION_ERROR",
      fields: {
        baseUrl: "Base URL must start with http:// or https://.",
        model: "Model is required.",
        extra: "Unknown field.",
      },
    });
    expect(JSON.stringify(invalidBody)).not.toContain(SAVED_KEY);

    const unknownProvider = await putSettings(jsonRequest("PUT", { provider: "cloud" }));
    expect(unknownProvider.status).toBe(400);
    expect(await bodyOf(unknownProvider)).toMatchObject({
      code: "VALIDATION_ERROR",
      fields: { provider: expect.any(String) },
    });
  });

  it("saves a manual provider, masks the key in every response, and keeps it on a blank edit", async () => {
    const created = await putSettings(
      jsonRequest("PUT", {
        provider: "openai-compatible",
        baseUrl: "https://provider.example/v1///",
        model: "saved-route-model",
        apiKey: SAVED_KEY,
      }),
    );
    expect(created.status).toBe(200);
    expect(created.headers.get("Cache-Control")).toBe("no-store");
    const createdBody = await bodyOf(created);
    expect(createdBody).toMatchObject({
      provider: "openai-compatible",
      source: "settings",
      available: true,
      model: "saved-route-model",
      baseUrl: "https://provider.example/v1",
      hasApiKey: true,
      savedOverridesEnv: true,
    });
    expect(JSON.stringify(createdBody)).not.toContain(SAVED_KEY);
    expect(JSON.stringify(createdBody)).not.toContain(ENV_KEY);
    expect(storedSettings()).toContain(SAVED_KEY);

    const edited = await putSettings(
      jsonRequest("PUT", {
        provider: "openai-compatible",
        baseUrl: "https://provider.example/v1",
        model: "edited-route-model",
      }),
    );
    expect(edited.status).toBe(200);
    const editedBody = await bodyOf(edited);
    expect(editedBody).toMatchObject({
      source: "settings",
      model: "edited-route-model",
      hasApiKey: true,
    });
    expect(JSON.stringify(editedBody)).not.toContain(SAVED_KEY);
    const stored = storedSettings();
    expect(stored).toContain(SAVED_KEY);
    expect(stored).toContain("edited-route-model");
  });

  it("saves OpenCode without accepting or retaining a manual key, and DELETE falls back to environment", async () => {
    process.env.DAW_OPENCODE_BIN = fakeCli();
    clearOpenCodeCache();

    const rejected = await putSettings(
      jsonRequest("PUT", { provider: "opencode", model: "kimi-k3", apiKey: SAVED_KEY }),
    );
    expect(rejected.status).toBe(400);
    expect(await bodyOf(rejected)).toMatchObject({
      code: "VALIDATION_ERROR",
      fields: { apiKey: "OpenCode uses the local CLI login; do not send an API key." },
    });

    const saved = await putSettings(
      jsonRequest("PUT", { provider: "opencode", model: "kimi-k3" }),
    );
    expect(saved.status).toBe(200);
    const savedBody = await bodyOf(saved);
    expect(savedBody).toMatchObject({
      provider: "opencode",
      source: "settings",
      available: true,
      model: "kimi-k3",
      baseUrl: null,
      hasApiKey: false,
      savedOverridesEnv: true,
      opencode: { cliAvailable: true, connected: true, label: "OpenCode Go" },
    });
    expect(JSON.stringify(savedBody)).not.toContain(OPENCODE_KEY);
    expect(storedSettings()).toBe('{"provider":"opencode","model":"kimi-k3"}');

    const cleared = await deleteSettings();
    expect(cleared.status).toBe(200);
    const clearedBody = await bodyOf(cleared);
    expect(clearedBody).toMatchObject({
      provider: "openai-compatible",
      source: "environment",
      model: "environment-route-model",
      savedOverridesEnv: false,
    });
    expect(storedSettings()).toBe("");
  });

  it("returns the OpenCode CLI connection and models without exposing the credential", async () => {
    process.env.DAW_OPENCODE_BIN = fakeCli();
    clearOpenCodeCache();
    const response = await getOpenCode();
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    const body = await bodyOf(response);
    expect(body).toEqual({
      cliAvailable: true,
      connected: true,
      label: "OpenCode Go",
      models: ["kimi-k3", "glm-5.3"],
    });
    expect(JSON.stringify(body)).not.toContain(OPENCODE_KEY);
  });

  it("rejects unsupported methods with the shared 405 body", async () => {
    for (const response of [await postSettings(), await patchSettings()]) {
      expect(response.status).toBe(405);
      expect(response.headers.get("Cache-Control")).toBe("no-store");
      expect(await bodyOf(response)).toEqual({
        code: "METHOD_NOT_ALLOWED",
        message: "Method not allowed. Use GET, PUT, DELETE.",
      });
    }
    const opencode = await postOpenCode();
    expect(opencode.status).toBe(405);
    expect(await bodyOf(opencode)).toEqual({
      code: "METHOD_NOT_ALLOWED",
      message: "Method not allowed. Use GET.",
    });
  });
});
