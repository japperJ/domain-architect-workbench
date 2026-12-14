import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";

import { SCHEMA_STATEMENTS } from "../../../src/persistence/sqlite/schema";

/**
 * Test-only access to the temporary SQLite database started for the Playwright
 * run. Used to reset state between spec files and to append an edited Revision
 * fixture for the broken-Mermaid test; the app itself exposes no test endpoints.
 */
export function e2eDatabasePath(): string {
  const databasePath = process.env.DAW_E2E_DATABASE_PATH;
  if (!databasePath) {
    throw new Error("DAW_E2E_DATABASE_PATH is not set for the Playwright run.");
  }
  return databasePath;
}

function withE2eDatabase<T>(work: (db: DatabaseSync) => T): T {
  const db = new DatabaseSync(e2eDatabasePath());
  try {
    db.exec("PRAGMA busy_timeout = 5000;");
    return work(db);
  } finally {
    db.close();
  }
}

const IMMUTABILITY_TRIGGERS = [
  "revisions_immutable_update",
  "revisions_immutable_delete",
  "revision_artifacts_immutable_update",
  "revision_artifacts_immutable_delete",
  "audit_events_immutable_update",
  "audit_events_immutable_delete",
];

/** Removes all Tasks, Revisions, and Audit Trail events from the temporary E2E database. */
export function resetE2eDatabase(): void {
  withE2eDatabase((db) => {
    // The server opens SQLite lazily, so apply the idempotent schema before
    // clearing data in case this helper runs before the first API request.
    for (const statement of SCHEMA_STATEMENTS) {
      db.exec(statement);
    }
    db.exec("PRAGMA foreign_keys = OFF;");
    for (const trigger of IMMUTABILITY_TRIGGERS) {
      db.exec(`DROP TRIGGER IF EXISTS ${trigger}`);
    }
    db.exec("BEGIN IMMEDIATE;");
    try {
      db.exec(
        "DELETE FROM audit_events; DELETE FROM revision_artifacts; DELETE FROM revisions; DELETE FROM tasks;",
      );
      db.exec("COMMIT;");
    } catch (error) {
      db.exec("ROLLBACK;");
      throw error;
    }
    for (const statement of SCHEMA_STATEMENTS) {
      if (statement.includes("CREATE TRIGGER")) {
        db.exec(statement);
      }
    }
    db.exec("PRAGMA foreign_keys = ON;");
  });
}

interface LatestRevisionRow {
  id: string;
  number: number;
  pack_tier: string;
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

/**
 * Appends an edited Revision that replaces one Artifact's Markdown, mirroring
 * what the future edit use case writes. Returns the new Revision number.
 */
export function appendEditedRevision(input: {
  taskId: string;
  artifactKey: string;
  markdown: string;
}): number {
  return withE2eDatabase((db) => {
    const latest = db
      .prepare(
        `SELECT id, number, pack_tier, ai_requested, ai_outcome, ai_model,
                ai_tailored_keys, ai_fallen_back_keys, ai_message
         FROM revisions WHERE task_id = ? ORDER BY number DESC LIMIT 1`,
      )
      .get(input.taskId) as unknown as LatestRevisionRow | undefined;
    if (!latest) {
      throw new Error(`Task ${input.taskId} has no Revision.`);
    }
    const artifacts = db
      .prepare(
        `SELECT position, artifact_key, title, artifact_group, markdown
         FROM revision_artifacts WHERE revision_id = ? ORDER BY position ASC`,
      )
      .all(latest.id) as unknown as ArtifactRow[];
    if (!artifacts.some((artifact) => artifact.artifact_key === input.artifactKey)) {
      throw new Error(`Artifact ${input.artifactKey} is not in the latest Revision.`);
    }

    const nextNumber = Number(latest.number) + 1;
    const revisionId = randomUUID();
    const timestamp = new Date().toISOString();

    db.exec("BEGIN IMMEDIATE;");
    try {
      db.prepare(
        `INSERT INTO revisions (
           id, task_id, number, source, base_revision_number, pack_tier, created_at,
           ai_requested, ai_outcome, ai_model, ai_tailored_keys, ai_fallen_back_keys, ai_message
         ) VALUES (?, ?, ?, 'edited', ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        revisionId,
        input.taskId,
        nextNumber,
        Number(latest.number),
        latest.pack_tier,
        timestamp,
        latest.ai_requested,
        latest.ai_outcome,
        latest.ai_model,
        latest.ai_tailored_keys,
        latest.ai_fallen_back_keys,
        latest.ai_message,
      );
      const insertArtifact = db.prepare(
        `INSERT INTO revision_artifacts (
           revision_id, position, artifact_key, title, artifact_group, markdown
         ) VALUES (?, ?, ?, ?, ?, ?)`,
      );
      for (const artifact of artifacts) {
        insertArtifact.run(
          revisionId,
          artifact.position,
          artifact.artifact_key,
          artifact.title,
          artifact.artifact_group,
          artifact.artifact_key === input.artifactKey ? input.markdown : artifact.markdown,
        );
      }
      db.prepare(
        `INSERT INTO audit_events (task_id, type, timestamp, revision_number, details)
         VALUES (?, 'artifact_edited', ?, ?, ?)`,
      ).run(
        input.taskId,
        timestamp,
        nextNumber,
        JSON.stringify({
          artifactKey: input.artifactKey,
          baseRevisionNumber: Number(latest.number),
          revisionNumber: nextNumber,
        }),
      );
      db.prepare("UPDATE tasks SET updated_at = ? WHERE id = ?").run(timestamp, input.taskId);
      db.exec("COMMIT;");
    } catch (error) {
      db.exec("ROLLBACK;");
      throw error;
    }
    return nextNumber;
  });
}
