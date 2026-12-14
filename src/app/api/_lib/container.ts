import { isAbsolute, resolve } from "node:path";
import type { DatabaseSync } from "node:sqlite";

import { createWorkbenchServices, type WorkbenchServices } from "@/application/services";
import { openDatabase } from "@/persistence/sqlite/db";
import { SqliteTaskRepository } from "@/persistence/sqlite/task-repository";

/**
 * Resolves the SQLite file location from optional DATABASE_PATH, defaulting to
 * ./data/workbench.sqlite relative to the working directory.
 */
export function resolveDatabasePath(
  env: Record<string, string | undefined> = process.env,
  cwd: string = process.cwd(),
): string {
  const configured = env.DATABASE_PATH?.trim();
  if (configured) {
    return isAbsolute(configured) ? configured : resolve(cwd, configured);
  }
  return resolve(cwd, "data", "workbench.sqlite");
}

interface WorkbenchGlobal {
  __dawDatabases?: Map<string, DatabaseSync>;
}

const globalStore = globalThis as typeof globalThis & WorkbenchGlobal;

/**
 * Opens the SQLite database lazily on first use and caches the connection per
 * resolved path on globalThis so dev HMR and concurrent route handlers share it.
 */
export function getDatabase(databasePath: string = resolveDatabasePath()): DatabaseSync {
  const cache = (globalStore.__dawDatabases ??= new Map<string, DatabaseSync>());
  const existing = cache.get(databasePath);
  if (existing) {
    return existing;
  }
  const db = openDatabase(databasePath);
  cache.set(databasePath, db);
  return db;
}

export function getServices(): WorkbenchServices {
  const db = getDatabase();
  return createWorkbenchServices({ repository: new SqliteTaskRepository(db) });
}

export interface AiStatus {
  available: boolean;
  model: string | null;
}

/**
 * Placeholder for the AI Provider status. Reading the server-side AI Provider
 * configuration arrives with the AI Tailoring slice; no credentials are read
 * or exposed here.
 */
export function getAiStatus(): AiStatus {
  return { available: false, model: null };
}
