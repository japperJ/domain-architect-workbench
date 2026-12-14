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
  it("lists the Quick Change Seed Example with key, title, Tier, and total score", async () => {
    await expect(workbench.services.listExamples()).resolves.toEqual([
      {
        key: "quick-change",
        title: "Add delivery-window to click-and-collect confirmation email",
        tier: "quick-change",
        totalScore: 2,
      },
    ]);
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
    await expect(reopened.services.listExamples()).resolves.toHaveLength(1);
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
});
