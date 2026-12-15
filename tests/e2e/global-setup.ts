import { resolve } from "node:path";

import {
  readLogTail,
  spawnManagedProcess,
  writeProcessRecord,
  type ManagedProcess,
} from "./support/processes";

async function waitForHttp(url: string, process: ManagedProcess, timeoutMs = 120_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (process.child.exitCode !== null) {
      throw new Error(
        `${process.name} exited early with code ${process.child.exitCode}.\n${readLogTail(process.logPath)}`,
      );
    }
    try {
      await fetch(url, { signal: AbortSignal.timeout(1500) });
      return;
    } catch {
      await new Promise((resolveDelay) => setTimeout(resolveDelay, 200));
    }
  }
  throw new Error(`${process.name} did not become ready at ${url}.\n${readLogTail(process.logPath)}`);
}

function stopManagedProcess(process: ManagedProcess): void {
  if (process.child.exitCode === null) {
    process.child.kill("SIGTERM");
  }
}

/**
 * Launches the controllable fake AI Provider and two production `next start`
 * instances (AI-configured and no-AI) against separate temporary SQLite files.
 * PIDs are recorded so global teardown can stop every process and remove the
 * run directory even though setup and teardown run in separate processes.
 */
export default async function globalSetup(): Promise<void> {
  const runDirectory = process.env.DAW_E2E_RUN_DIR;
  const noAiPort = process.env.DAW_E2E_NO_AI_PORT;
  const aiPort = process.env.DAW_E2E_AI_PORT;
  const fakeAiPort = process.env.DAW_E2E_FAKE_AI_PORT;
  const noAiDatabasePath = process.env.DAW_E2E_DATABASE_PATH;
  const aiDatabasePath = process.env.DAW_E2E_AI_DATABASE_PATH;
  const fakeAiUrl = process.env.DAW_E2E_FAKE_AI_BASE_URL;
  const noAiUrl = process.env.DAW_E2E_NO_AI_BASE_URL;
  const aiUrl = process.env.DAW_E2E_AI_BASE_URL;
  const aiModel = process.env.DAW_E2E_AI_MODEL;
  const aiApiKey = process.env.DAW_E2E_AI_API_KEY;
  const opencodeKey = process.env.DAW_E2E_OPENCODE_KEY;

  if (
    !runDirectory ||
    !noAiPort ||
    !aiPort ||
    !fakeAiPort ||
    !noAiDatabasePath ||
    !aiDatabasePath ||
    !fakeAiUrl ||
    !noAiUrl ||
    !aiUrl ||
    !aiModel ||
    !aiApiKey ||
    !opencodeKey
  ) {
    throw new Error("E2E runtime environment is incomplete; check playwright.config.ts.");
  }

  const root = process.cwd();
  const nextBin = resolve(root, "node_modules", "next", "dist", "bin", "next");
  const fakeServerScript = resolve(root, "tests", "e2e", "support", "fake-ai-server.mjs");
  const fakeOpencodeScript = resolve(root, "tests", "e2e", "support", "fake-opencode.mjs");
  const started: ManagedProcess[] = [];

  try {
    const fakeAi = spawnManagedProcess(
      "fake-ai",
      process.execPath,
      [fakeServerScript, "--port", fakeAiPort],
      { cwd: root, env: { ...process.env, FAKE_AI_PORT: fakeAiPort }, logDirectory: runDirectory },
    );
    started.push(fakeAi);
    await waitForHttp(`${fakeAiUrl}/health`, fakeAi, 30_000);

    const noAi = spawnManagedProcess(
      "next-no-ai",
      process.execPath,
      [nextBin, "start", "--hostname", "127.0.0.1", "--port", noAiPort],
      {
        cwd: root,
        env: {
          ...process.env,
          NODE_ENV: "production",
          DATABASE_PATH: noAiDatabasePath,
          AI_BASE_URL: "",
          AI_API_KEY: "",
          AI_MODEL: "",
          DAW_OPENCODE_BIN: fakeOpencodeScript,
          DAW_OPENCODE_BASE_URL: `${fakeAiUrl}/v1`,
          FAKE_OPENCODE_KEY: opencodeKey,
        },
        logDirectory: runDirectory,
      },
    );
    started.push(noAi);

    const ai = spawnManagedProcess(
      "next-ai",
      process.execPath,
      [nextBin, "start", "--hostname", "127.0.0.1", "--port", aiPort],
      {
        cwd: root,
        env: {
          ...process.env,
          NODE_ENV: "production",
          DATABASE_PATH: aiDatabasePath,
          AI_BASE_URL: `${fakeAiUrl}/v1`,
          AI_API_KEY: aiApiKey,
          AI_MODEL: aiModel,
          // Deterministic "CLI not installed" state on the env-configured instance.
          DAW_OPENCODE_BIN: resolve(runDirectory, "missing-opencode-cli"),
        },
        logDirectory: runDirectory,
      },
    );
    started.push(ai);

    writeProcessRecord(runDirectory, started);
    await Promise.all([
      waitForHttp(noAiUrl, noAi),
      waitForHttp(aiUrl, ai),
    ]);
  } catch (error) {
    for (const process of started) {
      stopManagedProcess(process);
    }
    throw error;
  }
}
