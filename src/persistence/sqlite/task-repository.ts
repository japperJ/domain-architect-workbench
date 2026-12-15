import type { DatabaseSync } from "node:sqlite";

import type {
  AuditEventRecord,
  RevisionRecord,
  TaskRecord,
  TaskRepository,
  TaskTierUpdate,
} from "@/application/ports";
import type { FactorScores } from "@/domain/scoring";
import type { Tier, TierOverride } from "@/domain/tier";
import type {
  AiOutcome,
  AiTailoringMetadata,
  ArtifactGroup,
  ArtifactSnapshot,
  AuditEvent,
  AuditEventType,
  RevisionDetail,
  RevisionSource,
  RevisionSummary,
  TaskSummary,
} from "@/domain/types";
import { withTransaction } from "./db";

interface TaskRow {
  id: string;
  title: string;
  raw_request: string;
  desired_outcome: string | null;
  requester: string | null;
  constraints: string | null;
  affected_systems: string;
  factor_scores: string;
  total_score: number;
  tier_recommendation: string;
  override_tier: string | null;
  override_justification: string | null;
  override_decided_at: string | null;
  effective_tier: string;
  created_at: string;
  updated_at: string;
}

interface TaskSummaryRow {
  id: string;
  title: string;
  effective_tier: string;
  tier_recommendation: string;
  has_override: number;
  latest_revision_number: number;
  pack_tier: string;
  updated_at: string;
}

interface RevisionRow {
  id: string;
  task_id: string;
  number: number;
  source: string;
  base_revision_number: number | null;
  pack_tier: string;
  created_at: string;
  ai_requested: number;
  ai_outcome: string;
  ai_model: string | null;
  ai_tailored_keys: string;
  ai_fallen_back_keys: string;
  ai_message: string | null;
}

interface ArtifactRow {
  position: number;
  artifact_key: string;
  title: string;
  artifact_group: string;
  markdown: string;
}

interface AuditEventRow {
  id: number;
  task_id: string;
  type: string;
  timestamp: string;
  revision_number: number | null;
  details: string;
}

function parseJsonArray(value: string): string[] {
  const parsed: unknown = JSON.parse(value);
  return Array.isArray(parsed) ? parsed.map((item) => String(item)) : [];
}

function mapTaskRow(row: TaskRow): TaskRecord {
  const tierOverride: TierOverride | null =
    row.override_tier !== null
      ? {
          tier: row.override_tier as Tier,
          justification: row.override_justification ?? "",
          decidedAt: row.override_decided_at ?? "",
        }
      : null;
  return {
    id: row.id,
    title: row.title,
    rawRequest: row.raw_request,
    desiredOutcome: row.desired_outcome,
    requester: row.requester,
    affectedSystems: parseJsonArray(row.affected_systems),
    constraints: row.constraints,
    factorScores: JSON.parse(row.factor_scores) as FactorScores,
    totalScore: Number(row.total_score),
    tierRecommendation: row.tier_recommendation as Tier,
    tierOverride,
    effectiveTier: row.effective_tier as Tier,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapAiTailoring(row: RevisionRow): AiTailoringMetadata {
  return {
    requested: Number(row.ai_requested) === 1,
    outcome: row.ai_outcome as AiOutcome,
    model: row.ai_model,
    tailoredKeys: parseJsonArray(row.ai_tailored_keys),
    fallenBackKeys: parseJsonArray(row.ai_fallen_back_keys),
    message: row.ai_message,
  };
}

function mapRevisionSummary(row: RevisionRow): RevisionSummary {
  return {
    number: Number(row.number),
    source: row.source as RevisionSource,
    baseRevisionNumber:
      row.base_revision_number === null ? null : Number(row.base_revision_number),
    packTier: row.pack_tier as Tier,
    createdAt: row.created_at,
    aiTailoring: mapAiTailoring(row),
  };
}

function mapArtifactRow(row: ArtifactRow): ArtifactSnapshot {
  return {
    key: row.artifact_key,
    title: row.title,
    group: row.artifact_group as ArtifactGroup,
    position: Number(row.position),
    markdown: row.markdown,
  };
}

export class SqliteTaskRepository implements TaskRepository {
  constructor(private readonly db: DatabaseSync) {}

  runInTransaction<T>(work: () => T): T {
    return withTransaction(this.db, work);
  }

  insertTask(task: TaskRecord): void {
    this.db
      .prepare(
        `INSERT INTO tasks (
          id, title, raw_request, desired_outcome, requester, constraints,
          affected_systems, factor_scores, total_score, tier_recommendation,
          override_tier, override_justification, override_decided_at,
          effective_tier, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        task.id,
        task.title,
        task.rawRequest,
        task.desiredOutcome,
        task.requester,
        task.constraints,
        JSON.stringify(task.affectedSystems),
        JSON.stringify(task.factorScores),
        task.totalScore,
        task.tierRecommendation,
        task.tierOverride?.tier ?? null,
        task.tierOverride?.justification ?? null,
        task.tierOverride?.decidedAt ?? null,
        task.effectiveTier,
        task.createdAt,
        task.updatedAt,
      );
  }

  updateTaskTier(taskId: string, update: TaskTierUpdate): void {
    this.db
      .prepare(
        `UPDATE tasks
         SET override_tier = ?, override_justification = ?, override_decided_at = ?,
             effective_tier = ?, updated_at = ?
         WHERE id = ?`,
      )
      .run(
        update.tierOverride?.tier ?? null,
        update.tierOverride?.justification ?? null,
        update.tierOverride?.decidedAt ?? null,
        update.effectiveTier,
        update.updatedAt,
        taskId,
      );
  }

  touchTaskUpdatedAt(taskId: string, updatedAt: string): void {
    this.db.prepare("UPDATE tasks SET updated_at = ? WHERE id = ?").run(updatedAt, taskId);
  }

  getTask(taskId: string): TaskRecord | null {
    const row = this.db.prepare("SELECT * FROM tasks WHERE id = ?").get(taskId) as
      | TaskRow
      | undefined;
    return row ? mapTaskRow(row) : null;
  }

  listTaskSummaries(): TaskSummary[] {
    const rows = this.db
      .prepare(
        `SELECT
           t.id AS id,
           t.title AS title,
           t.effective_tier AS effective_tier,
           t.tier_recommendation AS tier_recommendation,
           CASE WHEN t.override_tier IS NULL THEN 0 ELSE 1 END AS has_override,
           r.number AS latest_revision_number,
           r.pack_tier AS pack_tier,
           t.updated_at AS updated_at
         FROM tasks t
         JOIN revisions r
           ON r.task_id = t.id
          AND r.number = (SELECT MAX(number) FROM revisions WHERE task_id = t.id)
         ORDER BY t.updated_at DESC, t.created_at DESC, t.rowid DESC`,
      )
      .all() as unknown as TaskSummaryRow[];
    return rows.map((row) => ({
      id: row.id,
      title: row.title,
      effectiveTier: row.effective_tier as Tier,
      tierRecommendation: row.tier_recommendation as Tier,
      hasOverride: Number(row.has_override) === 1,
      latestRevisionNumber: Number(row.latest_revision_number),
      packTier: row.pack_tier as Tier,
      updatedAt: row.updated_at,
    }));
  }

  insertRevision(revision: RevisionRecord, artifacts: readonly ArtifactSnapshot[]): void {
    this.db
      .prepare(
        `INSERT INTO revisions (
          id, task_id, number, source, base_revision_number, pack_tier, created_at,
          ai_requested, ai_outcome, ai_model, ai_tailored_keys, ai_fallen_back_keys, ai_message
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        revision.id,
        revision.taskId,
        revision.number,
        revision.source,
        revision.baseRevisionNumber,
        revision.packTier,
        revision.createdAt,
        revision.aiTailoring.requested ? 1 : 0,
        revision.aiTailoring.outcome,
        revision.aiTailoring.model,
        JSON.stringify(revision.aiTailoring.tailoredKeys),
        JSON.stringify(revision.aiTailoring.fallenBackKeys),
        revision.aiTailoring.message,
      );

    const insertArtifact = this.db.prepare(
      `INSERT INTO revision_artifacts (
        revision_id, position, artifact_key, title, artifact_group, markdown
      ) VALUES (?, ?, ?, ?, ?, ?)`,
    );
    for (const artifact of artifacts) {
      insertArtifact.run(
        revision.id,
        artifact.position,
        artifact.key,
        artifact.title,
        artifact.group,
        artifact.markdown,
      );
    }
  }

  private getRevisionRow(taskId: string, number: number): RevisionRow | undefined {
    return this.db
      .prepare("SELECT * FROM revisions WHERE task_id = ? AND number = ?")
      .get(taskId, number) as RevisionRow | undefined;
  }

  private getArtifactRows(revisionId: string): ArtifactRow[] {
    return this.db
      .prepare("SELECT * FROM revision_artifacts WHERE revision_id = ? ORDER BY position ASC")
      .all(revisionId) as unknown as ArtifactRow[];
  }

  private toRevisionDetail(row: RevisionRow): RevisionDetail {
    return {
      taskId: row.task_id,
      ...mapRevisionSummary(row),
      artifacts: this.getArtifactRows(row.id).map(mapArtifactRow),
    };
  }

  getRevisionWithArtifacts(taskId: string, number: number): RevisionDetail | null {
    const row = this.getRevisionRow(taskId, number);
    return row ? this.toRevisionDetail(row) : null;
  }

  getLatestRevisionWithArtifacts(taskId: string): RevisionDetail | null {
    const row = this.db
      .prepare("SELECT * FROM revisions WHERE task_id = ? ORDER BY number DESC LIMIT 1")
      .get(taskId) as RevisionRow | undefined;
    return row ? this.toRevisionDetail(row) : null;
  }

  listRevisionSummaries(taskId: string): RevisionSummary[] {
    const rows = this.db
      .prepare("SELECT * FROM revisions WHERE task_id = ? ORDER BY number DESC")
      .all(taskId) as unknown as RevisionRow[];
    return rows.map(mapRevisionSummary);
  }

  getNextRevisionNumber(taskId: string): number {
    const row = this.db
      .prepare("SELECT COALESCE(MAX(number), 0) + 1 AS next FROM revisions WHERE task_id = ?")
      .get(taskId) as { next: number } | undefined;
    return row ? Number(row.next) : 1;
  }

  insertAuditEvent(event: AuditEventRecord): void {
    this.db
      .prepare(
        `INSERT INTO audit_events (task_id, type, timestamp, revision_number, details)
         VALUES (?, ?, ?, ?, ?)`,
      )
      .run(
        event.taskId,
        event.type,
        event.timestamp,
        event.revisionNumber,
        JSON.stringify(event.details),
      );
  }

  listAuditEvents(taskId: string): AuditEvent[] {
    const rows = this.db
      .prepare("SELECT * FROM audit_events WHERE task_id = ? ORDER BY id ASC")
      .all(taskId) as unknown as AuditEventRow[];
    return rows.map((row) => ({
      id: Number(row.id),
      taskId: row.task_id,
      type: row.type as AuditEventType,
      timestamp: row.timestamp,
      revisionNumber: row.revision_number === null ? null : Number(row.revision_number),
      details: JSON.parse(row.details) as Record<string, unknown>,
    }));
  }
}
