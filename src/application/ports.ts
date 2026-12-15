import type { FactorScores } from "@/domain/scoring";
import type { Tier, TierOverride } from "@/domain/tier";
import type {
  AiTailoringMetadata,
  ArtifactSnapshot,
  AuditEvent,
  AuditEventType,
  RevisionDetail,
  RevisionSource,
  RevisionSummary,
  TaskSummary,
} from "@/domain/types";

/** Supplies the current time as an ISO 8601 UTC string. */
export interface Clock {
  now(): string;
}

/** Supplies unique IDs for new Tasks and Revisions. */
export interface IdSource {
  next(): string;
}

/**
 * Server-only AI Provider configuration for one request-scoped client. The API
 * key is never exposed to the browser; only the model name is surfaced through
 * AI status. Optional extra headers are added only by providers that need them
 * (for example OpenCode session headers).
 */
export interface AiConfig {
  baseUrl: string;
  apiKey: string;
  model: string;
  headers?: Record<string, string>;
}

export type AiProvider = "openai-compatible" | "opencode";

/** Saved local AI settings for a manual OpenAI-compatible endpoint. */
export interface OpenAiCompatibleAiSettings {
  provider: "openai-compatible";
  baseUrl: string;
  apiKey: string;
  model: string;
}

/**
 * Saved local AI settings for OpenCode. No API key is stored: the credential
 * is resolved from the local OpenCode CLI login at request time.
 */
export interface OpenCodeAiSettings {
  provider: "opencode";
  model: string;
}

export type SavedAiSettings = OpenAiCompatibleAiSettings | OpenCodeAiSettings;

/**
 * Persistence port for local, server-only application settings stored as JSON
 * values keyed by name. Values may contain credentials and must never be
 * returned to the browser without redaction.
 */
export interface SettingsRepository {
  get<T = unknown>(key: string): T | null;
  set(key: string, value: unknown, updatedAt: string): void;
  delete(key: string): void;
}

/** Port for one Chat Completions call to the AI Provider. Throws on any failure. */
export interface AiClient {
  complete(request: { system: string; user: string }): Promise<string>;
}

export interface TaskRecord {
  id: string;
  title: string;
  rawRequest: string;
  desiredOutcome: string | null;
  requester: string | null;
  affectedSystems: string[];
  constraints: string | null;
  factorScores: FactorScores;
  totalScore: number;
  tierRecommendation: Tier;
  tierOverride: TierOverride | null;
  effectiveTier: Tier;
  createdAt: string;
  updatedAt: string;
}

export interface RevisionRecord {
  id: string;
  taskId: string;
  number: number;
  source: RevisionSource;
  baseRevisionNumber: number | null;
  packTier: Tier;
  createdAt: string;
  aiTailoring: AiTailoringMetadata;
}

export interface AuditEventRecord {
  taskId: string;
  type: AuditEventType;
  timestamp: string;
  revisionNumber: number | null;
  details: Record<string, unknown>;
}

export interface TaskTierUpdate {
  tierOverride: TierOverride | null;
  effectiveTier: Tier;
  updatedAt: string;
}

/**
 * Persistence port for Tasks, Revisions, and Audit Trail events.
 * Revisions, Revision Artifact snapshots, and Audit Trail events are insert-only.
 */
export interface TaskRepository {
  runInTransaction<T>(work: () => T): T;
  insertTask(task: TaskRecord): void;
  updateTaskTier(taskId: string, update: TaskTierUpdate): void;
  touchTaskUpdatedAt(taskId: string, updatedAt: string): void;
  getTask(taskId: string): TaskRecord | null;
  listTaskSummaries(): TaskSummary[];
  insertRevision(revision: RevisionRecord, artifacts: readonly ArtifactSnapshot[]): void;
  getRevisionWithArtifacts(taskId: string, number: number): RevisionDetail | null;
  getLatestRevisionWithArtifacts(taskId: string): RevisionDetail | null;
  listRevisionSummaries(taskId: string): RevisionSummary[];
  getNextRevisionNumber(taskId: string): number;
  insertAuditEvent(event: AuditEventRecord): void;
  listAuditEvents(taskId: string): AuditEvent[];
}
