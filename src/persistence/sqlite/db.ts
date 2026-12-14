import { mkdirSync } from "node:fs";
import { dirname, isAbsolute, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";

import { SCHEMA_STATEMENTS } from "./schema";

export function normalizeDatabasePath(databasePath: string, cwd: string = process.cwd()): string {
  if (databasePath === ":memory:") {
    return databasePath;
  }
  return isAbsolute(databasePath) ? databasePath : resolve(cwd, databasePath);
}

function applySchema(db: DatabaseSync): void {
  db.exec("BEGIN IMMEDIATE");
  try {
    for (const statement of SCHEMA_STATEMENTS) {
      db.exec(statement);
    }
    db.exec("COMMIT");
  } catch (error) {
    try {
      db.exec("ROLLBACK");
    } catch {
      // Preserve the original schema failure.
    }
    throw error;
  }
}

/**
 * Opens (creating the parent directory when needed) and migrates the SQLite
 * database. Schema setup is idempotent so reopening an existing file is safe.
 */
export function openDatabase(databasePath: string): DatabaseSync {
  const filePath = normalizeDatabasePath(databasePath);
  if (filePath !== ":memory:") {
    mkdirSync(dirname(filePath), { recursive: true });
  }
  const db = new DatabaseSync(filePath);
  db.exec("PRAGMA foreign_keys = ON;");
  db.exec("PRAGMA busy_timeout = 5000;");
  if (filePath !== ":memory:") {
    db.exec("PRAGMA journal_mode = WAL;");
  }
  applySchema(db);
  return db;
}

/**
 * Runs synchronous work inside one SQLite write transaction. Callers must never
 * await inside `work`: DatabaseSync uses a single shared connection.
 */
export function withTransaction<T>(db: DatabaseSync, work: () => T): T {
  db.exec("BEGIN IMMEDIATE");
  try {
    const result = work();
    db.exec("COMMIT");
    return result;
  } catch (error) {
    try {
      db.exec("ROLLBACK");
    } catch {
      // Preserve the original failure.
    }
    throw error;
  }
}
