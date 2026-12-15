import { spawn, type ChildProcess } from "node:child_process";
import { closeSync, existsSync, openSync, readFileSync } from "node:fs";
import { createServer } from "node:net";
import { join, resolve } from "node:path";

export interface DedicatedApp {
  name: string;
  url: string;
  port: number;
  databasePath: string;
  logPath: string;
  stop(): Promise<void>;
  logTail(): string;
}

/** Asks the operating system for an unused localhost port. */
export async function findFreePort(): Promise<number> {
  return new Promise<number>((resolvePort, reject) => {
    const server = createServer();
    server.unref();
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      if (!address || typeof address !== "object") {
        server.close();
        reject(new Error("Could not determine a free port."));
        return;
      }
      const { port } = address;
      server.close((error) => {
        if (error) {
          reject(error);
          return;
        }
        resolvePort(port);
      });
    });
  });
}

function readLogTail(logPath: string, maxLines = 40): string {
  try {
    return readFileSync(logPath, "utf8").split(/\r?\n/).slice(-maxLines).join("\n");
  } catch {
    return "";
  }
}

function waitForExit(child: ChildProcess, timeoutMs: number): Promise<boolean> {
  if (child.exitCode !== null || child.signalCode !== null) {
    return Promise.resolve(true);
  }
  return new Promise<boolean>((resolveExit) => {
    const timer = setTimeout(() => {
      child.off("exit", onExit);
      resolveExit(false);
    }, timeoutMs);
    function onExit() {
      clearTimeout(timer);
      resolveExit(true);
    }
    child.once("exit", onExit);
  });
}

async function waitForHttp(url: string, child: ChildProcess, logPath: string, timeoutMs = 60_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error(
        `Dedicated app exited early with code ${child.exitCode}.\n${readLogTail(logPath)}`,
      );
    }
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(1500) });
      if (response.ok) {
        return;
      }
    } catch {
      // Not listening yet.
    }
    await new Promise((resolveDelay) => setTimeout(resolveDelay, 150));
  }
  throw new Error(`Dedicated app did not become ready at ${url}.\n${readLogTail(logPath)}`);
}

/**
 * Spawns an isolated production `next start` server against its own SQLite file
 * and port, independent of the shared Playwright fixture servers. Used by the
 * restart-persistence test so stopping/restarting does not disturb other specs.
 */
export async function startDedicatedApp(options: {
  name: string;
  databasePath: string;
  logDirectory: string;
  environment?: Record<string, string>;
}): Promise<DedicatedApp> {
  const root = process.cwd();
  const buildIdPath = resolve(root, ".next", "BUILD_ID");
  if (!existsSync(buildIdPath)) {
    throw new Error(
      "A production build is required for the dedicated persistence server. Run `npm run build` first.",
    );
  }
  const nextBin = resolve(root, "node_modules", "next", "dist", "bin", "next");
  const port = await findFreePort();
  const logPath = join(options.logDirectory, `${options.name}.log`);
  const logFd = openSync(logPath, "a");
  const child = spawn(
    process.execPath,
    [nextBin, "start", "--hostname", "127.0.0.1", "--port", String(port)],
    {
      cwd: root,
      env: {
        ...process.env,
        NODE_ENV: "production",
        DATABASE_PATH: options.databasePath,
        AI_BASE_URL: "",
        AI_API_KEY: "",
        AI_MODEL: "",
        ...options.environment,
      },
      stdio: ["ignore", logFd, logFd],
    },
  );
  closeSync(logFd);
  const url = `http://127.0.0.1:${port}`;
  try {
    if (child.pid === undefined) {
      throw new Error(`Failed to spawn ${options.name}.`);
    }
    await waitForHttp(url, child, logPath);
  } catch (error) {
    if (child.exitCode === null) {
      child.kill("SIGKILL");
    }
    throw error;
  }

  let stopped = false;
  return {
    name: options.name,
    url,
    port,
    databasePath: options.databasePath,
    logPath,
    logTail: () => readLogTail(logPath),
    async stop() {
      if (stopped) {
        return;
      }
      stopped = true;
      if (child.exitCode === null && child.signalCode === null) {
        child.kill("SIGTERM");
        const exited = await waitForExit(child, 5000);
        if (!exited) {
          child.kill("SIGKILL");
          await waitForExit(child, 2000);
        }
      }
      // Wait until the port no longer accepts connections so the next server on
      // the same database is not racing a lingering process.
      const deadline = Date.now() + 5000;
      while (Date.now() < deadline) {
        try {
          await fetch(url, { signal: AbortSignal.timeout(300) });
        } catch {
          return;
        }
        await new Promise((resolveDelay) => setTimeout(resolveDelay, 100));
      }
    },
  };
}
