import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { defineConfig, devices } from "@playwright/test";

const port = Number(process.env.DAW_E2E_PORT ?? "3210");
const baseURL = `http://127.0.0.1:${port}`;

// Each run gets a fresh temporary SQLite database; no external env vars are required.
const runDirectory = mkdtempSync(join(tmpdir(), "daw-e2e-"));
const databasePath = process.env.DAW_E2E_DATABASE_PATH ?? join(runDirectory, "workbench.sqlite");
process.env.DAW_E2E_DATABASE_PATH = databasePath;

export default defineConfig({
  testDir: "./tests/e2e",
  fullyParallel: false,
  forbidOnly: Boolean(process.env.CI),
  // The browser suite shares one temporary SQLite database per run, so retries
  // would see mutated state; fail fast instead of retrying against stale data.
  retries: 0,
  workers: 1,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
  ],
  webServer: {
    command: `npm run start -- --hostname 127.0.0.1 --port ${port}`,
    url: baseURL,
    reuseExistingServer: false,
    timeout: 120_000,
    env: {
      ...process.env,
      DATABASE_PATH: databasePath,
      AI_BASE_URL: "",
      AI_API_KEY: "",
      AI_MODEL: "",
    },
  },
});
