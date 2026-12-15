import type { DatabaseSync } from "node:sqlite";

import type { SettingsRepository } from "@/application/ports";

interface SettingRow {
  value: string;
}

/**
 * SQLite-backed local application settings. Values are stored as JSON text and
 * are server-only; callers are responsible for redacting secrets before any
 * value is returned to a browser.
 */
export class SqliteSettingsRepository implements SettingsRepository {
  constructor(private readonly db: DatabaseSync) {}

  get<T = unknown>(key: string): T | null {
    const row = this.db
      .prepare("SELECT value FROM app_settings WHERE key = ?")
      .get(key) as SettingRow | undefined;
    if (!row) {
      return null;
    }
    try {
      return JSON.parse(row.value) as T;
    } catch {
      // A corrupt local value is treated as absent rather than crashing requests.
      return null;
    }
  }

  set(key: string, value: unknown, updatedAt: string): void {
    this.db
      .prepare(
        `INSERT INTO app_settings (key, value, updated_at)
         VALUES (?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
      )
      .run(key, JSON.stringify(value), updatedAt);
  }

  delete(key: string): void {
    this.db.prepare("DELETE FROM app_settings WHERE key = ?").run(key);
  }
}
