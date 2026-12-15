import { spawn, type ChildProcess } from "node:child_process";
import { closeSync, openSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export interface ManagedProcess {
  name: string;
  pid: number;
  child: ChildProcess;
  logPath: string;
}

export function readLogTail(logPath: string, maxLines = 40): string {
  try {
    const text = readFileSync(logPath, "utf8");
    return text.split(/\r?\n/).slice(-maxLines).join("\n");
  } catch {
    return "";
  }
}

/** Spawns a process whose stdout/stderr are captured to a per-run log file. */
export function spawnManagedProcess(
  name: string,
  command: string,
  args: string[],
  options: { cwd: string; env: NodeJS.ProcessEnv; logDirectory: string },
): ManagedProcess {
  const logPath = join(options.logDirectory, `${name}.log`);
  const logFd = openSync(logPath, "a");
  const child = spawn(command, args, {
    cwd: options.cwd,
    env: options.env,
    stdio: ["ignore", logFd, logFd],
  });
  closeSync(logFd);
  if (child.pid === undefined) {
    throw new Error(`Failed to start ${name}.`);
  }
  return { name, pid: child.pid, child, logPath };
}

export function writeProcessRecord(directory: string, processes: ManagedProcess[]): void {
  const record = processes.map((process) => ({ name: process.name, pid: process.pid }));
  writeFileSync(join(directory, "processes.json"), JSON.stringify(record, null, 2));
}

export function readProcessRecord(directory: string): Array<{ name: string; pid: number }> {
  try {
    return JSON.parse(readFileSync(join(directory, "processes.json"), "utf8")) as Array<{
      name: string;
      pid: number;
    }>;
  } catch {
    return [];
  }
}
