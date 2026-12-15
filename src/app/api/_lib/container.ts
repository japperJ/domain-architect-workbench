import { isAbsolute, resolve } from "node:path";
import type { DatabaseSync } from "node:sqlite";

import { resolveAiConfig } from "@/ai/config";
import { createOpenAiClient } from "@/ai/openai-client";
import {
  clearOpenCodeCache,
  getOpenCodeEndpointInfo,
  type OpenCodeEndpointInfo,
} from "@/ai/opencode";
import {
  AI_SETTINGS_KEY,
  buildAiSettingsView,
  readStoredAiSettings,
  type AiSettingsView,
} from "@/ai/settings";
import { parseAiSettingsInput } from "@/application/requests";
import type { SettingsRepository } from "@/application/ports";
import { createWorkbenchServices, type WorkbenchServices } from "@/application/services";
import { openDatabase } from "@/persistence/sqlite/db";
import { SqliteSettingsRepository } from "@/persistence/sqlite/settings-repository";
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

export interface AiRuntimeOptions {
  /** Test-only injection so status/settings reads need not open SQLite. */
  settingsRepository?: SettingsRepository;
}

function settingsRepository(
  env: ServerEnv,
  options: AiRuntimeOptions,
  db?: DatabaseSync,
): SettingsRepository {
  if (options.settingsRepository) {
    return options.settingsRepository;
  }
  return new SqliteSettingsRepository(db ?? getDatabase(resolveDatabasePath(env)));
}

/**
 * Builds the request-scoped application services. Saved AI settings and the AI
 * Provider client are composed fresh for each request so settings or
 * environment changes take effect without a restart, and AI calls never happen
 * inside SQLite transactions.
 */
export function getServices(
  env: ServerEnv = process.env,
  options: AiRuntimeOptions = {},
): WorkbenchServices {
  const db = getDatabase(resolveDatabasePath(env));
  const saved = readStoredAiSettings(settingsRepository(env, options, db));
  const resolved = resolveAiConfig(saved, env);
  const ai = resolved.config;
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
 * the base URL are never included. Saved settings override the environment and
 * both this status and actual generation resolve through the same function.
 */
export function getAiStatus(
  env: ServerEnv = process.env,
  options: AiRuntimeOptions = {},
): AiStatus {
  const repository = settingsRepository(env, options);
  const saved = readStoredAiSettings(repository);
  const resolved = resolveAiConfig(saved, env);
  return resolved.config
    ? { available: true, model: resolved.config.model }
    : { available: false, model: null };
}

/**
 * Returns the safe AI settings view: provider/source, model, editable manual
 * base URL, whether a key exists, saved-overrides-env, OpenCode CLI connection
 * state, and read-only environment summary. Never includes an API key.
 */
export function getAiSettings(
  env: ServerEnv = process.env,
  options: AiRuntimeOptions = {},
): AiSettingsView {
  const repository = settingsRepository(env, options);
  const saved = readStoredAiSettings(repository);
  const resolved = resolveAiConfig(saved, env);
  return buildAiSettingsView({
    resolved,
    saved,
    env,
    databasePath: resolveDatabasePath(env),
  });
}

/** Validates, saves, and returns the updated safe AI settings view. */
export function saveAiSettings(
  input: unknown,
  env: ServerEnv = process.env,
  options: AiRuntimeOptions = {},
): AiSettingsView {
  const repository = settingsRepository(env, options);
  const existing = readStoredAiSettings(repository);
  const parsed = parseAiSettingsInput(input, existing);
  repository.set(AI_SETTINGS_KEY, parsed.settings, new Date().toISOString());
  clearOpenCodeCache();
  return getAiSettings(env, { ...options, settingsRepository: repository });
}

/** Clears saved AI settings, falling back to the environment, and returns the view. */
export function clearAiSettings(
  env: ServerEnv = process.env,
  options: AiRuntimeOptions = {},
): AiSettingsView {
  const repository = settingsRepository(env, options);
  repository.delete(AI_SETTINGS_KEY);
  clearOpenCodeCache();
  return getAiSettings(env, { ...options, settingsRepository: repository });
}

/** Safe OpenCode CLI connection and model suggestions for the settings form. */
export function getOpenCodeSettings(env: ServerEnv = process.env): OpenCodeEndpointInfo {
  return getOpenCodeEndpointInfo(env);
}
