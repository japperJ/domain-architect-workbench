/**
 * Idempotent SQLite schema for local application settings, Tasks, Revisions,
 * ordered Revision Artifact snapshots, and Audit Trail events. Every statement
 * is safe to run on each startup.
 */
export const SCHEMA_STATEMENTS: readonly string[] = [
  `CREATE TABLE IF NOT EXISTS app_settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS tasks (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    raw_request TEXT NOT NULL,
    desired_outcome TEXT,
    requester TEXT,
    constraints TEXT,
    affected_systems TEXT NOT NULL,
    factor_scores TEXT NOT NULL,
    total_score INTEGER NOT NULL,
    tier_recommendation TEXT NOT NULL,
    override_tier TEXT,
    override_justification TEXT,
    override_decided_at TEXT,
    effective_tier TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS revisions (
    id TEXT PRIMARY KEY,
    task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE RESTRICT,
    number INTEGER NOT NULL,
    source TEXT NOT NULL CHECK (source IN ('generated', 'regenerated', 'edited', 'restored')),
    base_revision_number INTEGER,
    pack_tier TEXT NOT NULL,
    created_at TEXT NOT NULL,
    ai_requested INTEGER NOT NULL DEFAULT 0,
    ai_outcome TEXT NOT NULL DEFAULT 'not_requested',
    ai_model TEXT,
    ai_tailored_keys TEXT NOT NULL DEFAULT '[]',
    ai_fallen_back_keys TEXT NOT NULL DEFAULT '[]',
    ai_message TEXT,
    UNIQUE (task_id, number)
  )`,
  `CREATE TABLE IF NOT EXISTS revision_artifacts (
    revision_id TEXT NOT NULL REFERENCES revisions(id) ON DELETE RESTRICT,
    position INTEGER NOT NULL,
    artifact_key TEXT NOT NULL,
    title TEXT NOT NULL,
    artifact_group TEXT NOT NULL,
    markdown TEXT NOT NULL,
    PRIMARY KEY (revision_id, artifact_key),
    UNIQUE (revision_id, position)
  )`,
  `CREATE TABLE IF NOT EXISTS audit_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE RESTRICT,
    type TEXT NOT NULL,
    timestamp TEXT NOT NULL,
    revision_number INTEGER,
    details TEXT NOT NULL DEFAULT '{}'
  )`,
  `CREATE INDEX IF NOT EXISTS idx_revisions_task ON revisions (task_id, number DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_tasks_updated ON tasks (updated_at DESC, created_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_audit_task ON audit_events (task_id, id)`,
  `CREATE TRIGGER IF NOT EXISTS revisions_immutable_update
    BEFORE UPDATE ON revisions
    BEGIN
      SELECT RAISE(ABORT, 'Revisions are immutable');
    END`,
  `CREATE TRIGGER IF NOT EXISTS revisions_immutable_delete
    BEFORE DELETE ON revisions
    BEGIN
      SELECT RAISE(ABORT, 'Revisions are immutable');
    END`,
  `CREATE TRIGGER IF NOT EXISTS revision_artifacts_immutable_update
    BEFORE UPDATE ON revision_artifacts
    BEGIN
      SELECT RAISE(ABORT, 'Revision Artifacts are immutable');
    END`,
  `CREATE TRIGGER IF NOT EXISTS revision_artifacts_immutable_delete
    BEFORE DELETE ON revision_artifacts
    BEGIN
      SELECT RAISE(ABORT, 'Revision Artifacts are immutable');
    END`,
  `CREATE TRIGGER IF NOT EXISTS audit_events_immutable_update
    BEFORE UPDATE ON audit_events
    BEGIN
      SELECT RAISE(ABORT, 'Audit Trail events are append-only');
    END`,
  `CREATE TRIGGER IF NOT EXISTS audit_events_immutable_delete
    BEFORE DELETE ON audit_events
    BEGIN
      SELECT RAISE(ABORT, 'Audit Trail events are append-only');
    END`,
];
