import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { createWorkbenchServices, type WorkbenchServices } from "@/application/services";
import type { AiClient, AiConfig, Clock, IdSource } from "@/application/ports";
import { openDatabase } from "@/persistence/sqlite/db";
import { SqliteTaskRepository } from "@/persistence/sqlite/task-repository";
import type { DatabaseSync } from "node:sqlite";

export interface TempDatabase {
  dir: string;
  dbPath: string;
  cleanup(): void;
}

export function createTempDatabasePath(): TempDatabase {
  const dir = mkdtempSync(join(tmpdir(), "daw-test-"));
  return {
    dir,
    dbPath: join(dir, "workbench.sqlite"),
    cleanup() {
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

export interface TestWorkbenchOptions {
  now?: () => string;
  ids?: () => string;
  clock?: Clock;
  idSource?: IdSource;
  ai?: AiConfig | null;
  aiClient?: AiClient | null;
}

export interface TestWorkbench {
  db: DatabaseSync;
  services: WorkbenchServices;
  close(): void;
}

export function openTestWorkbench(dbPath: string, options: TestWorkbenchOptions = {}): TestWorkbench {
  const db = openDatabase(dbPath);
  const clock: Clock = options.clock ?? (options.now ? { now: options.now } : { now: () => new Date().toISOString() });
  const ids: IdSource = options.idSource ?? (options.ids ? { next: options.ids } : { next: () => crypto.randomUUID() });
  const repository = new SqliteTaskRepository(db);
  const services = createWorkbenchServices({
    repository,
    clock,
    ids,
    ai: options.ai ?? null,
    aiClient: options.aiClient ?? null,
  });
  return {
    db,
    services,
    close() {
      db.close();
    },
  };
}

/** Deterministic advancing clock: each call returns a distinct ISO timestamp. */
export function sequenceClock(start = "2026-01-01T00:00:00.000Z", stepMs = 1000): Clock {
  let current = Date.parse(start);
  return {
    now() {
      const value = new Date(current).toISOString();
      current += stepMs;
      return value;
    },
  };
}

/** Deterministic ID source: returns `${prefix}-1`, `${prefix}-2`, ... */
export function sequenceIds(prefix = "id"): IdSource {
  let next = 0;
  return {
    next() {
      next += 1;
      return `${prefix}-${next}`;
    },
  };
}
