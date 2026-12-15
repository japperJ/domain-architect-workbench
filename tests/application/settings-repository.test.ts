import type { DatabaseSync } from "node:sqlite";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { openDatabase } from "@/persistence/sqlite/db";
import { SqliteSettingsRepository } from "@/persistence/sqlite/settings-repository";
import { createTempDatabasePath, type TempDatabase } from "../support/temp-db";

let temp: TempDatabase;
let db: DatabaseSync;

beforeEach(() => {
  temp = createTempDatabasePath();
  db = openDatabase(temp.dbPath);
});

afterEach(() => {
  db.close();
  temp.cleanup();
});

describe("SqliteSettingsRepository", () => {
  it("stores JSON values, updates them in place, and deletes them", () => {
    const repository = new SqliteSettingsRepository(db);
    expect(repository.get("ai")).toBeNull();

    repository.set("ai", { provider: "opencode", model: "kimi-k3" }, "2026-01-01T00:00:00.000Z");
    expect(repository.get("ai")).toEqual({ provider: "opencode", model: "kimi-k3" });
    const first = db
      .prepare("SELECT value, updated_at FROM app_settings WHERE key = ?")
      .get("ai") as { value: string; updated_at: string };
    expect(JSON.parse(first.value)).toEqual({ provider: "opencode", model: "kimi-k3" });
    expect(first.updated_at).toBe("2026-01-01T00:00:00.000Z");

    repository.set("ai", { provider: "opencode", model: "glm-5.3" }, "2026-01-02T00:00:00.000Z");
    expect(repository.get("ai")).toEqual({ provider: "opencode", model: "glm-5.3" });
    const second = db
      .prepare("SELECT value, updated_at FROM app_settings WHERE key = ?")
      .get("ai") as { value: string; updated_at: string };
    expect(second.updated_at).toBe("2026-01-02T00:00:00.000Z");
    expect(
      db.prepare("SELECT COUNT(*) AS count FROM app_settings WHERE key = ?").get("ai"),
    ).toEqual({ count: 1 });

    repository.delete("ai");
    expect(repository.get("ai")).toBeNull();
    expect(db.prepare("SELECT COUNT(*) AS count FROM app_settings").get()).toEqual({ count: 0 });
  });

  it("persists settings across reopening the same SQLite file", () => {
    const repository = new SqliteSettingsRepository(db);
    repository.set(
      "ai",
      { provider: "openai-compatible", baseUrl: "https://provider.example/v1", apiKey: "saved-key", model: "model-a" },
      "2026-02-01T00:00:00.000Z",
    );
    db.close();

    db = openDatabase(temp.dbPath);
    const reopened = new SqliteSettingsRepository(db);
    expect(reopened.get("ai")).toEqual({
      provider: "openai-compatible",
      baseUrl: "https://provider.example/v1",
      apiKey: "saved-key",
      model: "model-a",
    });
  });

  it("treats malformed stored JSON as absent rather than crashing", () => {
    db.prepare(
      "INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, ?)",
    ).run("ai", "{ not valid json", "2026-01-01T00:00:00.000Z");
    const repository = new SqliteSettingsRepository(db);
    expect(repository.get("ai")).toBeNull();
  });

  it("creates the app_settings table idempotently and leaves other data intact", () => {
    const repository = new SqliteSettingsRepository(db);
    repository.set("ai", { provider: "opencode", model: "kimi-k3" }, "2026-01-01T00:00:00.000Z");
    db.close();

    db = openDatabase(temp.dbPath);
    db.close();
    db = openDatabase(temp.dbPath);
    const reopened = new SqliteSettingsRepository(db);
    expect(reopened.get("ai")).toEqual({ provider: "opencode", model: "kimi-k3" });
    expect(
      db
        .prepare(
          "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'app_settings'",
        )
        .get(),
    ).toEqual({ name: "app_settings" });
  });
});
