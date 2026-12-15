import { isAbsolute, resolve } from "node:path";
import type { DatabaseSync } from "node:sqlite";

import { readAiConfig } from "@/ai/config";
import { createOpenAiClient } from "@/ai/openai-client";
import { createWorkbenchServices, type WorkbenchServices } from "@/application/services";
import { openDatabase } from "@/persistence/sqlite/db";
import { SqliteTaskRepository } from "@/persistence/sqlite/task-repository";

export type ServerEnv = Record<string, string | undefined>;

/**
 * Resolves the SQLite file location from optional DATABASE_PATH, defaulting to
 * ./data/workbench.sqlite relative to the working directory.
 */
export function resolveDatabasePath(
  env: ServerEnv = process.env,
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

/**
 * Builds the request-scoped application services. AI configuration and the AI
 * Provider client are composed fresh for each request so environment changes
 * take effect without a restart, and AI calls never happen inside SQLite
 * transactions.
 */
export function getServices(env: ServerEnv = process.env): WorkbenchServices {
  const db = getDatabase(resolveDatabasePath(env));
  const ai = readAiConfig(env);
  const aiClient = ai ? createOpenAiClient(ai) : null;
  return createWorkbenchServices({
    repository: new SqliteTaskRepository(db),
    ai,
    aiClient,
  });
}

export interface AiStatus {
  available: boolean;
  model: string | null;
}

/**
 * Returns only AI availability and the configured model name. Credentials and
 * the base URL are never included. The environment is read on every call.
 */
export function getAiStatus(env: ServerEnv = process.env): AiStatus {
  const config = readAiConfig(env);
  return config ? { available: true, model: config.model } : { available: false, model: null };
}
