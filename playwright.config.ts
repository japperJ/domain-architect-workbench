import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { defineConfig, devices } from "@playwright/test";

const noAiPort = Number(process.env.DAW_E2E_PORT ?? "3210");
const aiPort = Number(process.env.DAW_E2E_AI_PORT ?? String(noAiPort + 1));
const fakeAiPort = Number(process.env.DAW_E2E_FAKE_AI_PORT ?? String(noAiPort + 2));

// Each run gets fresh temporary SQLite databases and an ephemeral run directory
// for process logs and cleanup. No external env vars are required. Workers
// inherit DAW_E2E_RUN_DIR from the main config evaluation, so reusing it here
// prevents each worker from creating an extra temporary directory.
const runDirectory = process.env.DAW_E2E_RUN_DIR ?? mkdtempSync(join(tmpdir(), "daw-e2e-"));
const databasePath = process.env.DAW_E2E_DATABASE_PATH ?? join(runDirectory, "workbench.sqlite");
const aiDatabasePath =
  process.env.DAW_E2E_AI_DATABASE_PATH ?? join(runDirectory, "workbench-ai.sqlite");
const aiModel = process.env.DAW_E2E_AI_MODEL ?? "architect-e2e-model";
const aiApiKey = process.env.DAW_E2E_AI_API_KEY ?? "fake-e2e-secret-key";
const opencodeModel = process.env.DAW_E2E_OPENCODE_MODEL ?? "kimi-k3";
const opencodeKey = process.env.DAW_E2E_OPENCODE_KEY ?? "fake-opencode-e2e-key";

const noAiBaseUrl = `http://127.0.0.1:${noAiPort}`;
const aiBaseUrl = `http://127.0.0.1:${aiPort}`;
const fakeAiBaseUrl = `http://127.0.0.1:${fakeAiPort}`;

process.env.DAW_E2E_RUN_DIR = runDirectory;
process.env.DAW_E2E_DATABASE_PATH = databasePath;
process.env.DAW_E2E_AI_DATABASE_PATH = aiDatabasePath;
process.env.DAW_E2E_NO_AI_PORT = String(noAiPort);
process.env.DAW_E2E_AI_PORT = String(aiPort);
process.env.DAW_E2E_FAKE_AI_PORT = String(fakeAiPort);
process.env.DAW_E2E_NO_AI_BASE_URL = noAiBaseUrl;
process.env.DAW_E2E_AI_BASE_URL = aiBaseUrl;
process.env.DAW_E2E_FAKE_AI_BASE_URL = fakeAiBaseUrl;
process.env.DAW_E2E_AI_MODEL = aiModel;
process.env.DAW_E2E_AI_API_KEY = aiApiKey;
process.env.DAW_E2E_OPENCODE_MODEL = opencodeModel;
process.env.DAW_E2E_OPENCODE_KEY = opencodeKey;

export default defineConfig({
  testDir: "./tests/e2e",
  globalSetup: "./tests/e2e/global-setup.ts",
  globalTeardown: "./tests/e2e/global-teardown.ts",
  fullyParallel: false,
  forbidOnly: Boolean(process.env.CI),
  // Each app instance shares one temporary SQLite database across tests in the
  // run, so retries would see mutated state; fail fast instead.
  retries: 0,
  workers: 1,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: {
    // Default to the no-AI app instance; AI specs opt into the AI instance.
    baseURL: noAiBaseUrl,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
  ],
});
