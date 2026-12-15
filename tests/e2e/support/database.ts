import { DatabaseSync } from "node:sqlite";

import { SCHEMA_STATEMENTS } from "../../../src/persistence/sqlite/schema";

/**
 * Test-only access to the temporary SQLite databases started for the Playwright
 * run, used to reset state between tests. The apps expose no test endpoints;
 * Revisions and Audit Trail events are created through the real APIs.
 */
export function e2eDatabasePath(): string {
  const databasePath = process.env.DAW_E2E_DATABASE_PATH;
  if (!databasePath) {
    throw new Error("DAW_E2E_DATABASE_PATH is not set for the Playwright run.");
  }
  return databasePath;
}

/** Database path of the AI-configured app instance. */
export function aiE2eDatabasePath(): string {
  const databasePath = process.env.DAW_E2E_AI_DATABASE_PATH;
  if (!databasePath) {
    throw new Error("DAW_E2E_AI_DATABASE_PATH is not set for the Playwright run.");
  }
  return databasePath;
}

function withE2eDatabase<T>(databasePath: string, work: (db: DatabaseSync) => T): T {
  const db = new DatabaseSync(databasePath);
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
export function resetE2eDatabase(databasePath: string = e2eDatabasePath()): void {
  withE2eDatabase(databasePath, (db) => {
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
        "DELETE FROM app_settings; DELETE FROM audit_events; DELETE FROM revision_artifacts; DELETE FROM revisions; DELETE FROM tasks;",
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

/** Removes all Tasks, Revisions, and Audit Trail events from the AI instance database. */
export function resetAiE2eDatabase(): void {
  resetE2eDatabase(aiE2eDatabasePath());
}

export interface TaskMutationSnapshot {
  revisions: number;
  auditEvents: number;
  updatedAt: string;
}

/**
 * Read-only persistence snapshot for the Task Report's spec-mandated
 * read-only/no-mutation checks, compared alongside public API verification.
 * This is the single SQL helper for that purpose; tests themselves never issue
 * internal SQL.
 */
export function readTaskMutationSnapshot(
  taskId: string,
  databasePath: string = e2eDatabasePath(),
): TaskMutationSnapshot {
  return withE2eDatabase(databasePath, (db) => {
    const revisions = db
      .prepare("SELECT COUNT(*) AS count FROM revisions WHERE task_id = ?")
      .get(taskId) as { count: number };
    const auditEvents = db
      .prepare("SELECT COUNT(*) AS count FROM audit_events WHERE task_id = ?")
      .get(taskId) as { count: number };
    const task = db.prepare("SELECT updated_at FROM tasks WHERE id = ?").get(taskId) as {
      updated_at: string;
    };
    return {
      revisions: Number(revisions.count),
      auditEvents: Number(auditEvents.count),
      updatedAt: task.updated_at,
    };
  });
}
