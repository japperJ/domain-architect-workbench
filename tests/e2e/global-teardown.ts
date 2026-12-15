import { rmSync } from "node:fs";

import { readProcessRecord } from "./support/processes";

async function waitForExit(pid: number, timeoutMs: number): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      process.kill(pid, 0);
    } catch {
      return true;
    }
    await new Promise((resolveDelay) => setTimeout(resolveDelay, 100));
  }
  return false;
}

/**
 * Stops the fake AI Provider and both Next app instances started by global
 * setup, then removes the temporary run directory (SQLite files, logs, PIDs).
 */
export default async function globalTeardown(): Promise<void> {
  const runDirectory = process.env.DAW_E2E_RUN_DIR;
  if (!runDirectory) {
    return;
  }

  const processes = readProcessRecord(runDirectory);
  for (const processRecord of processes) {
    try {
      globalThis.process.kill(processRecord.pid, "SIGTERM");
    } catch {
      // Already exited.
    }
  }
  for (const processRecord of processes) {
    const exited = await waitForExit(processRecord.pid, 3000);
    if (!exited) {
      try {
        globalThis.process.kill(processRecord.pid, "SIGKILL");
      } catch {
        // Already exited.
      }
      await waitForExit(processRecord.pid, 1000);
    }
  }

  rmSync(runDirectory, { recursive: true, force: true });
}
