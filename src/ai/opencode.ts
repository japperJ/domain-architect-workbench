import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";

type EnvRecord = Record<string, string | undefined>;

/** Fixed OpenAI-compatible Chat Completions base URL for OpenCode Go. */
export const OPENCODE_GO_BASE_URL = "https://opencode.ai/inference/go/openai/v1";
export const OPENCODE_SESSION_HEADER = "x-opencode-session";

const OPENCODE_INTEGRATION_ID = "opencode-go";
const OPENCODE_LABEL = "OpenCode Go";
const DEFAULT_EXECUTABLE = "opencode";
const CLI_TIMEOUT_MS = 3_000;
const CLI_MAX_BUFFER = 64 * 1024;
const CACHE_TTL_MS = 60_000;
const MAX_MODELS = 200;

export const OPENCODE_FALLBACK_MODELS: readonly string[] = ["kimi-k3", "glm-5.3"];

export type OpenCodeFailureReason = "cli_missing" | "not_connected" | "export_failed" | "timeout";

export type OpenCodeCredentialResult =
  | { ok: true; apiKey: string; label: string }
  | { ok: false; reason: OpenCodeFailureReason };

export interface OpenCodeConnectionInfo {
  cliAvailable: boolean;
  connected: boolean;
  label: string | null;
}

export interface OpenCodeEndpointInfo extends OpenCodeConnectionInfo {
  models: string[];
}

type CliRunResult =
  | { ok: true; stdout: string }
  | { ok: false; reason: OpenCodeFailureReason };

interface CacheEntry<T> {
  expiresAt: number;
  value: T;
}

const credentialCache = new Map<string, CacheEntry<OpenCodeCredentialResult>>();
const modelsCache = new Map<string, CacheEntry<string[]>>();

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function nonEmpty(value: string | undefined): string | null {
  if (typeof value !== "string") {
    return null;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function executableFor(env: EnvRecord): string {
  return nonEmpty(env.DAW_OPENCODE_BIN) ?? DEFAULT_EXECUTABLE;
}

/**
 * OpenCode's endpoint is fixed. The env override exists only so automated tests
 * can point it at a local fake provider; users never edit it in the app.
 */
export function opencodeBaseUrl(env: EnvRecord = process.env as EnvRecord): string {
  const override = nonEmpty(env.DAW_OPENCODE_BASE_URL);
  if (!override) {
    return OPENCODE_GO_BASE_URL;
  }
  const normalized = override.replace(/\/+$/, "");
  return normalized.length > 0 ? normalized : OPENCODE_GO_BASE_URL;
}

/** Generates one stable session id per request-scoped OpenCode client. */
export function createOpenCodeSessionId(): string {
  return `ses_${randomUUID()}`;
}

function cacheKey(executable: string): string {
  return `${executable}\u0000${process.env.PATH ?? ""}`;
}

/**
 * Runs the local OpenCode CLI without a shell, with a timeout and a bounded
 * stdout/stderr buffer. Raw stdout, stderr, and thrown errors are discarded at
 * this boundary so credentials and CLI output never escape into logs or errors.
 */
function runOpencode(executable: string, args: readonly string[]): CliRunResult {
  try {
    const stdout = execFileSync(executable, [...args], {
      encoding: "utf8",
      timeout: CLI_TIMEOUT_MS,
      maxBuffer: CLI_MAX_BUFFER,
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
    });
    return { ok: true, stdout: typeof stdout === "string" ? stdout : "" };
  } catch (error) {
    const failure = error as {
      code?: unknown;
      status?: unknown;
      signal?: unknown;
      killed?: unknown;
    };
    if (
      failure.code === "ENOENT" ||
      failure.code === "EACCES" ||
      failure.code === "ENOTDIR"
    ) {
      return { ok: false, reason: "cli_missing" };
    }
    if (
      failure.code === "ETIMEDOUT" ||
      failure.code === "ABORT_ERR" ||
      failure.signal === "SIGTERM" ||
      failure.killed === true
    ) {
      return { ok: false, reason: "timeout" };
    }
    if (typeof failure.status === "number" && failure.status !== 0) {
      return { ok: false, reason: "export_failed" };
    }
    return { ok: false, reason: "export_failed" };
  }
}

function parseCredentialExport(raw: string): OpenCodeCredentialResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw) as unknown;
  } catch {
    return { ok: false, reason: "not_connected" };
  }
  if (!Array.isArray(parsed)) {
    return { ok: false, reason: "not_connected" };
  }
  const entry = parsed
    .filter(isRecord)
    .find((candidate) => {
      if (candidate.integrationID !== OPENCODE_INTEGRATION_ID || candidate.active !== true) {
        return false;
      }
      const value = candidate.value;
      return (
        isRecord(value) &&
        value.type === "key" &&
        typeof value.key === "string" &&
        value.key.trim().length > 0
      );
    });
  if (!entry) {
    return { ok: false, reason: "not_connected" };
  }
  const value = entry.value as Record<string, unknown>;
  const apiKey = (value.key as string).trim();
  const label =
    typeof entry.label === "string" && entry.label.trim().length > 0
      ? entry.label.trim()
      : OPENCODE_LABEL;
  return { ok: true, apiKey, label };
}

/**
 * Resolves the active OpenCode Go key credential from the local CLI login.
 * Successful and failed resolutions are briefly cached. Raw output is never
 * returned, logged, or included in a failure reason.
 */
export function resolveOpenCodeCredential(
  env: EnvRecord = process.env as EnvRecord,
  options: { bypassCache?: boolean } = {},
): OpenCodeCredentialResult {
  const executable = executableFor(env);
  const key = cacheKey(executable);
  const now = Date.now();
  if (!options.bypassCache) {
    const cached = credentialCache.get(key);
    if (cached && cached.expiresAt > now) {
      return cached.value;
    }
  }

  const run = runOpencode(executable, ["auth", "export", OPENCODE_INTEGRATION_ID]);
  const result: OpenCodeCredentialResult = run.ok
    ? parseCredentialExport(run.stdout)
    : { ok: false, reason: run.reason };

  credentialCache.set(key, { expiresAt: now + CACHE_TTL_MS, value: result });
  return result;
}

export function inspectOpenCodeConnection(
  env: EnvRecord = process.env as EnvRecord,
): OpenCodeConnectionInfo {
  const credential = resolveOpenCodeCredential(env);
  if (credential.ok) {
    return { cliAvailable: true, connected: true, label: credential.label };
  }
  if (credential.reason === "cli_missing") {
    return { cliAvailable: false, connected: false, label: null };
  }
  return { cliAvailable: true, connected: false, label: null };
}

function parseModels(raw: string): string[] {
  const seen = new Set<string>();
  const models: string[] = [];
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    const prefix = `${OPENCODE_INTEGRATION_ID}/`;
    if (!trimmed.startsWith(prefix)) {
      continue;
    }
    const rawId = trimmed.slice(prefix.length);
    if (rawId !== rawId.trim()) {
      continue;
    }
    const id = rawId;
    if (id.length === 0 || id.length > 160 || !/^[A-Za-z0-9][A-Za-z0-9._:-]*$/.test(id)) {
      continue;
    }
    if (!seen.has(id)) {
      seen.add(id);
      models.push(id);
    }
    if (models.length >= MAX_MODELS) {
      break;
    }
  }
  return models;
}

/**
 * Lists OpenCode Go model suggestions from `opencode models`, returning a safe
 * fallback list when the CLI is missing, fails, or lists no OpenCode Go models.
 */
export function listOpenCodeModels(
  env: EnvRecord = process.env as EnvRecord,
  options: { bypassCache?: boolean } = {},
): string[] {
  const executable = executableFor(env);
  const key = cacheKey(executable);
  const now = Date.now();
  if (!options.bypassCache) {
    const cached = modelsCache.get(key);
    if (cached && cached.expiresAt > now) {
      return cached.value;
    }
  }

  const run = runOpencode(executable, ["models"]);
  const parsed = run.ok ? parseModels(run.stdout) : [];
  const models = parsed.length > 0 ? parsed : [...OPENCODE_FALLBACK_MODELS];
  modelsCache.set(key, { expiresAt: now + CACHE_TTL_MS, value: models });
  return models;
}

export function getOpenCodeEndpointInfo(
  env: EnvRecord = process.env as EnvRecord,
): OpenCodeEndpointInfo {
  return {
    ...inspectOpenCodeConnection(env),
    models: listOpenCodeModels(env),
  };
}

/** Clears cached credential and model-list results (used by tests and after settings edits). */
export function clearOpenCodeCache(): void {
  credentialCache.clear();
  modelsCache.clear();
}
