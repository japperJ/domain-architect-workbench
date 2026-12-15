import { existsSync } from "node:fs";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { ApiError } from "@/application/errors";
import { ARTIFACT_CATALOG, getArtifactDefinition } from "@/domain/artifacts/catalog";
import { validateStructure } from "@/domain/artifacts/structure";
import { getSeedExample } from "@/domain/examples";
import { openDatabase } from "@/persistence/sqlite/db";
import {
  createTempDatabasePath,
  openTestWorkbench,
  sequenceClock,
  sequenceIds,
  type TempDatabase,
  type TestWorkbench,
} from "../support/temp-db";

const CORE_KEYS = [
  "task-brief",
  "sizing-rationale",
  "impact-checklist",
  "affected-components-owners",
  "acceptance-criteria",
  "implementation-checklist",
  "decision-note",
  "review-checklist",
];

const STANDARD_KEYS = [
  "domain-context",
  "as-is-to-be",
  "options-tradeoffs",
  "adr",
  "interface-data-contracts",
  "nfr-checklist",
  "risks-dependencies",
  "delivery-slices",
  "validation-plan",
];

const MAJOR_KEYS = [
  "stakeholder-capability-map",
  "context-map",
  "target-architecture",
  "transition-plan",
  "business-case",
  "phased-roadmap",
  "governance-operability-security",
  "outcome-review-plan",
];

let temp: TempDatabase;
let workbench: TestWorkbench;

beforeEach(() => {
  temp = createTempDatabasePath();
  workbench = openTestWorkbench(temp.dbPath, {
    clock: sequenceClock(),
    idSource: sequenceIds("task"),
  });
});

afterEach(() => {
  try {
    workbench.close();
  } catch {
    // already closed by a test
  }
  temp.cleanup();
});

describe("Seed Examples query", () => {
  it("lists all three Seed Examples with key, title, Tier, and total score", async () => {
    await expect(workbench.services.listExamples()).resolves.toEqual([
      {
        key: "quick-change",
        title: "Add delivery-window to click-and-collect confirmation email",
        tier: "quick-change",
        totalScore: 2,
      },
      {
        key: "standard-change",
        title: "Expose real-time stock availability to partner marketplace API",
        tier: "standard-change",
        totalScore: 11,
      },
      {
        key: "major-implementation",
        title: "Launch usage-based subscription billing in a new region",
        tier: "major-implementation",
        totalScore: 20,
      },
    ]);
  });
});

describe("loading the Standard Change and Major Implementation Seed Examples", () => {
  const cases = [
    {
      key: "standard-change",
      title: "Expose real-time stock availability to partner marketplace API",
      totalScore: 11,
      tier: "standard-change",
      keys: [...CORE_KEYS, ...STANDARD_KEYS],
      groupCounts: { core: 8, standard: 9, major: 0 },
    },
    {
      key: "major-implementation",
      title: "Launch usage-based subscription billing in a new region",
      totalScore: 20,
      tier: "major-implementation",
      keys: [...CORE_KEYS, ...STANDARD_KEYS, ...MAJOR_KEYS],
      groupCounts: { core: 8, standard: 9, major: 8 },
    },
  ] as const;

  for (const testCase of cases) {
    it(`loads the ${testCase.key} Seed Example as a persisted Task with deterministic Revision 1, full Artifact membership, and no AI Tailoring`, async () => {
      const example = getSeedExample(testCase.key);
      expect(example).toBeDefined();
      if (!example) return;

      const detail = await workbench.services.loadSeedExample(testCase.key);

      expect(detail.title).toBe(testCase.title);
      expect(detail.rawRequest).toBe(example.intake.rawRequest);
      expect(detail.desiredOutcome).toBe(example.intake.desiredOutcome);
      expect(detail.requester).toBe(example.intake.requester);
      expect(detail.affectedSystems).toEqual(example.intake.affectedSystems);
      expect(detail.constraints).toBe(example.intake.constraints);
      expect(detail.factorScores).toEqual(example.intake.factorScores);
      expect(detail.totalScore).toBe(testCase.totalScore);
      expect(detail.tierRecommendation).toBe(testCase.tier);
      expect(detail.tierOverride).toBeNull();
      expect(detail.effectiveTier).toBe(testCase.tier);
      expect(detail.packTierMismatch).toBe(false);
      expect(detail.latestRevisionNumber).toBe(1);

      const revision = detail.latestRevision;
      expect(revision.number).toBe(1);
      expect(revision.source).toBe("generated");
      expect(revision.baseRevisionNumber).toBeNull();
      expect(revision.packTier).toBe(testCase.tier);
      expect(revision.aiTailoring).toEqual({
        requested: false,
        outcome: "not_requested",
        model: null,
        tailoredKeys: [],
        fallenBackKeys: [],
        message: null,
      });

      expect(revision.artifacts.map((artifact) => artifact.key)).toEqual(testCase.keys);
      expect(revision.artifacts.map((artifact) => artifact.position)).toEqual(
        testCase.keys.map((_, index) => index + 1),
      );
      expect(revision.artifacts).toHaveLength(testCase.keys.length);
      for (const group of ["core", "standard", "major"] as const) {
        expect(revision.artifacts.filter((artifact) => artifact.group === group)).toHaveLength(
          testCase.groupCounts[group],
        );
      }
      for (const [index, snapshot] of revision.artifacts.entries()) {
        const catalogEntry = ARTIFACT_CATALOG[index];
        expect(snapshot.key).toBe(catalogEntry.key);
        expect(snapshot.title).toBe(catalogEntry.title);
        expect(snapshot.group).toBe(catalogEntry.group);
        expect(snapshot.position).toBe(catalogEntry.position);
        const definition = getArtifactDefinition(snapshot.key);
        expect(definition).toBeDefined();
        if (definition) {
          expect(validateStructure(snapshot.markdown, definition).ok, snapshot.key).toBe(true);
        }
        expect(snapshot.markdown).not.toMatch(/\bRevision\s+\d+\b/i);
      }

      expect(detail.revisions).toHaveLength(1);
      expect(detail.revisions[0].packTier).toBe(testCase.tier);
      expect(detail.auditTrail.map((event) => event.type)).toEqual([
        "task_created",
        "pack_generated",
      ]);
      expect(detail.auditTrail[0].details).toMatchObject({
        effectiveTier: testCase.tier,
        tierRecommendation: testCase.tier,
        totalScore: testCase.totalScore,
        override: null,
      });
    });
  }

  it("creates a separate persisted Task with identical deterministic Artifacts each time any Seed Example is loaded", async () => {
    const loaded = [];
    for (const key of ["quick-change", "standard-change", "major-implementation", "standard-change"]) {
      loaded.push(await workbench.services.loadSeedExample(key));
    }
    expect(new Set(loaded.map((detail) => detail.id)).size).toBe(4);
    expect(loaded[1].id).not.toBe(loaded[3].id);
    expect(loaded[3].latestRevision.artifacts).toEqual(loaded[1].latestRevision.artifacts);
    expect(loaded[0].latestRevision.artifacts).toHaveLength(8);
    expect(loaded[1].latestRevision.artifacts).toHaveLength(17);
    expect(loaded[2].latestRevision.artifacts).toHaveLength(25);

    const tasks = await workbench.services.listTasks();
    expect(tasks).toHaveLength(4);
    expect(new Set(tasks.map((task) => task.id))).toEqual(new Set(loaded.map((detail) => detail.id)));
  });
});

describe("loading the Quick Change Seed Example", () => {
  it("creates a persisted Task with Revision 1, pack Tier Quick Change, and the eight Core Artifacts in catalog order", async () => {
    const detail = await workbench.services.loadSeedExample("quick-change");
    const example = getSeedExample("quick-change");
    expect(example).toBeDefined();

    expect(detail.title).toBe("Add delivery-window to click-and-collect confirmation email");
    expect(detail.rawRequest).toBe(example?.intake.rawRequest);
    expect(detail.desiredOutcome).toBe(example?.intake.desiredOutcome);
    expect(detail.requester).toBe(example?.intake.requester);
    expect(detail.affectedSystems).toEqual(example?.intake.affectedSystems);
    expect(detail.constraints).toBe(example?.intake.constraints);
    expect(detail.factorScores).toEqual(example?.intake.factorScores);
    expect(detail.totalScore).toBe(2);
    expect(detail.tierRecommendation).toBe("quick-change");
    expect(detail.tierOverride).toBeNull();
    expect(detail.effectiveTier).toBe("quick-change");
    expect(detail.packTierMismatch).toBe(false);
    expect(detail.latestRevisionNumber).toBe(1);
    expect(detail.createdAt).toBe("2026-01-01T00:00:00.000Z");
    expect(detail.updatedAt).toBe("2026-01-01T00:00:00.000Z");

    const revision = detail.latestRevision;
    expect(revision.taskId).toBe(detail.id);
    expect(revision.number).toBe(1);
    expect(revision.source).toBe("generated");
    expect(revision.baseRevisionNumber).toBeNull();
    expect(revision.packTier).toBe("quick-change");
    expect(revision.createdAt).toBe("2026-01-01T00:00:00.000Z");
    expect(revision.aiTailoring).toEqual({
      requested: false,
      outcome: "not_requested",
      model: null,
      tailoredKeys: [],
      fallenBackKeys: [],
      message: null,
    });

    expect(revision.artifacts).toHaveLength(8);
    expect(revision.artifacts.map((artifact) => artifact.key)).toEqual(CORE_KEYS);
    expect(revision.artifacts.map((artifact) => artifact.position)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(revision.artifacts.every((artifact) => artifact.group === "core")).toBe(true);
    for (const [index, snapshot] of revision.artifacts.entries()) {
      const catalogEntry = ARTIFACT_CATALOG[index];
      expect(snapshot.title).toBe(catalogEntry.title);
      expect(snapshot.group).toBe(catalogEntry.group);
      expect(snapshot.position).toBe(catalogEntry.position);
      const definition = getArtifactDefinition(snapshot.key);
      expect(definition).toBeDefined();
      if (definition) {
        expect(validateStructure(snapshot.markdown, definition).ok, snapshot.key).toBe(true);
      }
    }

    expect(detail.revisions).toHaveLength(1);
    expect(detail.revisions[0]).toEqual({
      number: 1,
      source: "generated",
      baseRevisionNumber: null,
      packTier: "quick-change",
      createdAt: "2026-01-01T00:00:00.000Z",
      aiTailoring: revision.aiTailoring,
    });

    expect(detail.auditTrail).toHaveLength(2);
    expect(detail.auditTrail.map((event) => event.type)).toEqual(["task_created", "pack_generated"]);
    for (const event of detail.auditTrail) {
      expect(event.taskId).toBe(detail.id);
      expect(event.revisionNumber).toBe(1);
      expect(event.timestamp).toBe("2026-01-01T00:00:00.000Z");
    }
    expect(detail.auditTrail[0].details).toEqual({
      revisionNumber: 1,
      effectiveTier: "quick-change",
      tierRecommendation: "quick-change",
      totalScore: 2,
      override: null,
    });
    expect(detail.auditTrail[1].details).toEqual({
      revisionNumber: 1,
      packTier: "quick-change",
      source: "generated",
      aiOutcome: "not_requested",
    });
  });

  it("creates a separate Task each time the same Seed Example is loaded", async () => {
    const first = await workbench.services.loadSeedExample("quick-change");
    const second = await workbench.services.loadSeedExample("quick-change");
    expect(first.id).not.toBe(second.id);
    expect(second.latestRevision.artifacts).toEqual(first.latestRevision.artifacts);
    const tasks = await workbench.services.listTasks();
    expect(tasks).toHaveLength(2);
    expect(new Set(tasks.map((task) => task.id))).toEqual(new Set([first.id, second.id]));
  });

  it("returns 404 NOT_FOUND for an unknown Seed Example without writing a Task", async () => {
    await expect(workbench.services.loadSeedExample("unknown-example")).rejects.toMatchObject({
      status: 404,
      code: "NOT_FOUND",
    });
    await expect(workbench.services.loadSeedExample("unknown-example")).rejects.toBeInstanceOf(ApiError);
    await expect(workbench.services.listTasks()).resolves.toEqual([]);
  });
});

describe("Task list and Task detail", () => {
  it("lists Task summaries with every summary field, ordered by updatedAt descending", async () => {
    const first = await workbench.services.loadSeedExample("quick-change");
    const second = await workbench.services.loadSeedExample("quick-change");
    const third = await workbench.services.loadSeedExample("quick-change");

    const tasks = await workbench.services.listTasks();
    expect(tasks.map((task) => task.id)).toEqual([third.id, second.id, first.id]);
    expect(tasks[0]).toEqual({
      id: third.id,
      title: "Add delivery-window to click-and-collect confirmation email",
      effectiveTier: "quick-change",
      tierRecommendation: "quick-change",
      hasOverride: false,
      latestRevisionNumber: 1,
      packTier: "quick-change",
      updatedAt: third.updatedAt,
    });
    const timestamps = tasks.map((task) => task.updatedAt);
    expect([...timestamps].sort().reverse()).toEqual(timestamps);
  });

  it("returns Task detail and rejects an unknown Task with 404 NOT_FOUND", async () => {
    const created = await workbench.services.loadSeedExample("quick-change");
    const detail = await workbench.services.getTaskDetail(created.id);
    expect(detail).toEqual(created);
    expect(detail.latestRevision.artifacts).toHaveLength(8);
    expect(detail.latestRevisionNumber).toBe(1);

    await expect(workbench.services.getTaskDetail("missing-task")).rejects.toMatchObject({
      status: 404,
      code: "NOT_FOUND",
    });
  });

  it("keeps Tasks, Revisions, and Audit Trail after reopening the same SQLite database file", async () => {
    const created = await workbench.services.loadSeedExample("quick-change");
    workbench.close();

    const reopened = openTestWorkbench(temp.dbPath, {
      clock: sequenceClock("2026-02-01T00:00:00.000Z"),
      idSource: sequenceIds("restart"),
    });
    workbench = reopened;

    const tasks = await reopened.services.listTasks();
    expect(tasks.map((task) => task.id)).toEqual([created.id]);
    const detail = await reopened.services.getTaskDetail(created.id);
    expect(detail).toEqual(created);
    await expect(reopened.services.listExamples()).resolves.toHaveLength(3);
  });
});

describe("SQLite database setup", () => {
  it("creates missing parent directories when opening the SQLite database", async () => {
    const nestedPath = join(temp.dir, "nested", "deeper", "workbench.sqlite");
    expect(existsSync(join(temp.dir, "nested"))).toBe(false);
    const db = openDatabase(nestedPath);
    expect(existsSync(nestedPath)).toBe(true);
    db.close();
  });

  it("applies an idempotent schema across repeated opens and preserves data", async () => {
    const created = await workbench.services.loadSeedExample("quick-change");
    workbench.close();

    const firstReopen = openDatabase(temp.dbPath);
    firstReopen.close();
    const secondReopen = openTestWorkbench(temp.dbPath);
    workbench = secondReopen;
    const detail = await secondReopen.services.getTaskDetail(created.id);
    expect(detail.latestRevision.artifacts).toHaveLength(8);
  });

  it("keeps connection PRAGMAs outside schema transactions and applies the schema once per open", () => {
    const db = openDatabase(temp.dbPath);
    try {
      expect(db.prepare("PRAGMA foreign_keys").get()).toEqual({ foreign_keys: 1 });
      expect(db.prepare("PRAGMA journal_mode").get()).toEqual({ journal_mode: "wal" });
      const before = db
        .prepare("SELECT COUNT(*) AS count FROM sqlite_master WHERE type IN ('table', 'index', 'trigger')")
        .get() as { count: number };
      expect(Number(before.count)).toBeGreaterThan(0);
    } finally {
      db.close();
    }

    const reopened = openDatabase(temp.dbPath);
    try {
      expect(reopened.prepare("PRAGMA foreign_keys").get()).toEqual({ foreign_keys: 1 });
      expect(reopened.prepare("PRAGMA journal_mode").get()).toEqual({ journal_mode: "wal" });
      const schema = reopened
        .prepare(
          "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name",
        )
        .all() as Array<{ name: string }>;
      expect(schema.map((row) => row.name)).toEqual([
        "app_settings",
        "audit_events",
        "revision_artifacts",
        "revisions",
        "tasks",
      ]);
    } finally {
      reopened.close();
    }
  });
});
