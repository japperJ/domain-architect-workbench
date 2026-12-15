import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { ApiError } from "@/application/errors";
import {
  createTempDatabasePath,
  openTestWorkbench,
  sequenceClock,
  sequenceIds,
  type TempDatabase,
  type TestWorkbench,
} from "../support/temp-db";

function rowCounts(db: TestWorkbench["db"]): Record<string, number> {
  const count = (table: string) =>
    Number((db.prepare(`SELECT COUNT(*) AS count FROM ${table}`).get() as { count: number }).count);
  return {
    tasks: count("tasks"),
    revisions: count("revisions"),
    revisionArtifacts: count("revision_artifacts"),
    auditEvents: count("audit_events"),
  };
}

async function expectApiError(
  promise: Promise<unknown>,
  expected: { status: number; code: string },
): Promise<ApiError> {
  let caught: unknown;
  try {
    await promise;
  } catch (error) {
    caught = error;
  }
  expect(caught).toBeInstanceOf(ApiError);
  const apiError = caught as ApiError;
  expect(apiError.status).toBe(expected.status);
  expect(apiError.code).toBe(expected.code);
  return apiError;
}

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

describe("changing the effective Tier after creation", () => {
  it("sets a Tier Override with a trimmed justification, records tier_overridden, bumps updatedAt, flags mismatch, and leaves the Output Pack and Intake untouched", async () => {
    const created = await workbench.services.loadSeedExample("quick-change");
    expect(created.updatedAt).toBe("2026-01-01T00:00:00.000Z");
    expect(created.packTierMismatch).toBe(false);
    const rowsBefore = rowCounts(workbench.db);

    const updated = await workbench.services.changeTier(created.id, {
      tier: "standard-change",
      justification: "  Cross-team partner contract needs the Standard Artifacts.  ",
    });

    expect(updated.id).toBe(created.id);
    expect(updated.tierRecommendation).toBe("quick-change");
    expect(updated.tierOverride).toEqual({
      tier: "standard-change",
      justification: "Cross-team partner contract needs the Standard Artifacts.",
      decidedAt: "2026-01-01T00:00:01.000Z",
    });
    expect(updated.effectiveTier).toBe("standard-change");
    expect(updated.updatedAt).toBe("2026-01-01T00:00:01.000Z");
    expect(updated.createdAt).toBe(created.createdAt);
    expect(updated.packTierMismatch).toBe(true);
    expect(updated.latestRevisionNumber).toBe(1);
    expect(updated.latestRevision).toEqual(created.latestRevision);
    expect(updated.latestRevision.packTier).toBe("quick-change");
    expect(updated.latestRevision.artifacts).toHaveLength(8);
    expect(updated.revisions).toEqual(created.revisions);

    // Intake and scoring stay untouched.
    expect(updated.title).toBe(created.title);
    expect(updated.rawRequest).toBe(created.rawRequest);
    expect(updated.desiredOutcome).toBe(created.desiredOutcome);
    expect(updated.requester).toBe(created.requester);
    expect(updated.affectedSystems).toEqual(created.affectedSystems);
    expect(updated.constraints).toBe(created.constraints);
    expect(updated.factorScores).toEqual(created.factorScores);
    expect(updated.totalScore).toBe(created.totalScore);

    expect(updated.auditTrail).toHaveLength(3);
    expect(updated.auditTrail.map((event) => event.type)).toEqual([
      "task_created",
      "pack_generated",
      "tier_overridden",
    ]);
    const event = updated.auditTrail[2];
    expect(event).toMatchObject({
      taskId: created.id,
      type: "tier_overridden",
      timestamp: "2026-01-01T00:00:01.000Z",
      revisionNumber: null,
      details: {
        fromTier: "quick-change",
        toTier: "standard-change",
        justification: "Cross-team partner contract needs the Standard Artifacts.",
      },
    });

    // No Revision, Revision Artifact, or Task row was added.
    expect(rowCounts(workbench.db)).toEqual({ ...rowsBefore, auditEvents: rowsBefore.auditEvents + 1 });
  });

  it("rejects a missing or whitespace-only justification for a different Tier with 400 field details and writes nothing", async () => {
    const created = await workbench.services.loadSeedExample("quick-change");
    const rowsBefore = rowCounts(workbench.db);

    for (const body of [
      { tier: "standard-change" },
      { tier: "standard-change", justification: "   \n\t " },
      { tier: "major-implementation", justification: "" },
    ]) {
      const error = await expectApiError(workbench.services.changeTier(created.id, body), {
        status: 400,
        code: "VALIDATION_ERROR",
      });
      expect(Object.keys(error.fields ?? {})).toEqual(["justification"]);
      expect(error.fields?.justification).toBeTruthy();
    }

    expect(rowCounts(workbench.db)).toEqual(rowsBefore);
    await expect(workbench.services.getTaskDetail(created.id)).resolves.toEqual(created);
  });
});

describe("clearing a Tier Override and the pack/Tier mismatch flag", () => {
  it("clears an override when the Tier Recommendation is selected, records tier_override_cleared, creates no Revision, and tracks mismatch true/false as the effective Tier matches the pack Tier again", async () => {
    const created = await workbench.services.createTask({
      title: "Override then clear",
      rawRequest: "A request right-sized as Standard Change but initially overridden to Major Implementation.",
      factorScores: {
        blastRadius: 1,
        reversibility: 1,
        dataContractImpact: 1,
        nfrSecurityCompliance: 1,
        uncertaintyNovelty: 1,
        dependencyCoordination: 1,
        investmentStrategicImpact: 0,
      },
      override: { tier: "major-implementation", justification: "Regulatory scope needs full governance." },
    });
    expect(created.tierRecommendation).toBe("standard-change");
    expect(created.effectiveTier).toBe("major-implementation");
    expect(created.packTierMismatch).toBe(false);
    expect(created.latestRevision.packTier).toBe("major-implementation");
    expect(created.createdAt).toBe("2026-01-01T00:00:00.000Z");
    expect(created.updatedAt).toBe("2026-01-01T00:00:00.000Z");
    const rowsBefore = rowCounts(workbench.db);

    const cleared = await workbench.services.changeTier(created.id, {
      tier: "standard-change",
      justification: "   ",
    });

    expect(cleared.tierOverride).toBeNull();
    expect(cleared.effectiveTier).toBe("standard-change");
    expect(cleared.updatedAt).toBe("2026-01-01T00:00:01.000Z");
    expect(cleared.packTierMismatch).toBe(true);
    expect(cleared.latestRevision).toEqual(created.latestRevision);
    expect(cleared.latestRevision.packTier).toBe("major-implementation");
    expect(cleared.latestRevision.artifacts).toHaveLength(25);
    expect(cleared.revisions).toEqual(created.revisions);
    expect(cleared.auditTrail.map((event) => event.type)).toEqual([
      "task_created",
      "pack_generated",
      "tier_override_cleared",
    ]);
    expect(cleared.auditTrail[2]).toMatchObject({
      taskId: created.id,
      timestamp: "2026-01-01T00:00:01.000Z",
      revisionNumber: null,
      details: { fromTier: "major-implementation", toTier: "standard-change" },
    });
    expect(rowCounts(workbench.db)).toEqual({ ...rowsBefore, auditEvents: rowsBefore.auditEvents + 1 });

    const restored = await workbench.services.changeTier(created.id, {
      tier: "major-implementation",
      justification: "  Regulatory scope confirmed.  ",
    });

    expect(restored.tierOverride).toEqual({
      tier: "major-implementation",
      justification: "Regulatory scope confirmed.",
      decidedAt: "2026-01-01T00:00:02.000Z",
    });
    expect(restored.effectiveTier).toBe("major-implementation");
    expect(restored.updatedAt).toBe("2026-01-01T00:00:02.000Z");
    expect(restored.packTierMismatch).toBe(false);
    expect(restored.latestRevision).toEqual(created.latestRevision);
    expect(restored.auditTrail.map((event) => event.type)).toEqual([
      "task_created",
      "pack_generated",
      "tier_override_cleared",
      "tier_overridden",
    ]);
    expect(restored.auditTrail[3]).toMatchObject({
      timestamp: "2026-01-01T00:00:02.000Z",
      revisionNumber: null,
      details: {
        fromTier: "standard-change",
        toTier: "major-implementation",
        justification: "Regulatory scope confirmed.",
      },
    });
    expect(rowCounts(workbench.db)).toEqual({ ...rowsBefore, auditEvents: rowsBefore.auditEvents + 2 });
  });

  it("is a true no-op when there is no Tier Override and the Tier Recommendation is sent, consuming no clock time and leaving updatedAt unchanged", async () => {
    const created = await workbench.services.loadSeedExample("quick-change");
    const rowsBefore = rowCounts(workbench.db);

    const noop = await workbench.services.changeTier(created.id, { tier: "quick-change" });
    expect(noop).toEqual(created);
    expect(noop.updatedAt).toBe("2026-01-01T00:00:00.000Z");
    expect(noop.auditTrail).toHaveLength(2);
    expect(noop.revisions).toHaveLength(1);
    expect(rowCounts(workbench.db)).toEqual(rowsBefore);

    const noopWithJustification = await workbench.services.changeTier(created.id, {
      tier: "quick-change",
      justification: "  Ignored for the recommendation.  ",
    });
    expect(noopWithJustification).toEqual(created);
    expect(rowCounts(workbench.db)).toEqual(rowsBefore);

    // The no-op did not consume a clock tick: the next real change gets 1s later.
    const changed = await workbench.services.changeTier(created.id, {
      tier: "standard-change",
      justification: "Cross-team contract.",
    });
    expect(changed.tierOverride?.decidedAt).toBe("2026-01-01T00:00:01.000Z");
    expect(changed.updatedAt).toBe("2026-01-01T00:00:01.000Z");
  });

  it("treats re-sending the identical Tier Override state as a no-op, while a different justification is a real update", async () => {
    const created = await workbench.services.loadSeedExample("quick-change");
    const overridden = await workbench.services.changeTier(created.id, {
      tier: "standard-change",
      justification: "Cross-team partner contract.",
    });
    expect(overridden.updatedAt).toBe("2026-01-01T00:00:01.000Z");
    const rowsBefore = rowCounts(workbench.db);

    const identical = await workbench.services.changeTier(created.id, {
      tier: "standard-change",
      justification: "  Cross-team partner contract.  ",
    });
    expect(identical).toEqual(overridden);
    expect(identical.updatedAt).toBe("2026-01-01T00:00:01.000Z");
    expect(identical.auditTrail).toHaveLength(3);
    expect(rowCounts(workbench.db)).toEqual(rowsBefore);

    const revised = await workbench.services.changeTier(created.id, {
      tier: "standard-change",
      justification: "Cross-team partner contract and shared API surface.",
    });
    expect(revised.tierOverride).toEqual({
      tier: "standard-change",
      justification: "Cross-team partner contract and shared API surface.",
      decidedAt: "2026-01-01T00:00:02.000Z",
    });
    expect(revised.updatedAt).toBe("2026-01-01T00:00:02.000Z");
    expect(revised.effectiveTier).toBe("standard-change");
    expect(revised.packTierMismatch).toBe(true);
    expect(revised.revisions).toEqual(created.revisions);
    expect(revised.latestRevision).toEqual(created.latestRevision);
    expect(revised.auditTrail.map((event) => event.type)).toEqual([
      "task_created",
      "pack_generated",
      "tier_overridden",
      "tier_overridden",
    ]);
    expect(revised.auditTrail[3]).toMatchObject({
      timestamp: "2026-01-01T00:00:02.000Z",
      revisionNumber: null,
      details: {
        fromTier: "standard-change",
        toTier: "standard-change",
        justification: "Cross-team partner contract and shared API surface.",
      },
    });
    expect(rowCounts(workbench.db)).toEqual({ ...rowsBefore, auditEvents: rowsBefore.auditEvents + 1 });
  });

  it("reports a mismatch when switching to a third Tier and clears it when the override matches the latest pack Tier", async () => {
    const created = await workbench.services.createTask({
      title: "Third Tier override",
      rawRequest: "Change the override between the two non-recommended Tiers.",
      factorScores: {
        blastRadius: 0,
        reversibility: 0,
        dataContractImpact: 0,
        nfrSecurityCompliance: 0,
        uncertaintyNovelty: 0,
        dependencyCoordination: 0,
        investmentStrategicImpact: 0,
      },
    });
    expect(created.latestRevision.packTier).toBe("quick-change");

    const toStandard = await workbench.services.changeTier(created.id, {
      tier: "standard-change",
      justification: "Needs cross-team design.",
    });
    expect(toStandard.packTierMismatch).toBe(true);
    expect(toStandard.latestRevision.packTier).toBe("quick-change");
    expect(toStandard.auditTrail.at(-1)?.details).toEqual({
      fromTier: "quick-change",
      toTier: "standard-change",
      justification: "Needs cross-team design.",
    });

    const toMajor = await workbench.services.changeTier(created.id, {
      tier: "major-implementation",
      justification: "Needs full governance.",
    });
    expect(toMajor.packTierMismatch).toBe(true);
    expect(toMajor.effectiveTier).toBe("major-implementation");
    expect(toMajor.auditTrail.at(-1)?.details).toEqual({
      fromTier: "standard-change",
      toTier: "major-implementation",
      justification: "Needs full governance.",
    });

    const toQuickRecommendation = await workbench.services.changeTier(created.id, {
      tier: "quick-change",
    });
    expect(toQuickRecommendation.tierOverride).toBeNull();
    expect(toQuickRecommendation.effectiveTier).toBe("quick-change");
    expect(toQuickRecommendation.packTierMismatch).toBe(false);
    expect(toQuickRecommendation.latestRevision).toEqual(created.latestRevision);
    expect(toQuickRecommendation.revisions).toEqual(created.revisions);
    expect(toQuickRecommendation.auditTrail.at(-1)?.details).toEqual({
      fromTier: "major-implementation",
      toTier: "quick-change",
    });
  });
});

describe("Tier change validation and unknown Tasks", () => {
  it("validates the transport shape strictly with structured 400 field details and writes nothing", async () => {
    const created = await workbench.services.loadSeedExample("quick-change");
    const rowsBefore = rowCounts(workbench.db);

    const invalidCases: Array<{ name: string; body: unknown; fields: string[] }> = [
      { name: "missing tier", body: {}, fields: ["tier"] },
      { name: "invalid tier slug", body: { tier: "enterprise" }, fields: ["tier"] },
      { name: "non-string tier", body: { tier: 2, justification: "Scope." }, fields: ["tier"] },
      {
        name: "non-string justification",
        body: { tier: "standard-change", justification: 42 },
        fields: ["justification"],
      },
      {
        name: "unknown field",
        body: { tier: "standard-change", justification: "Scope.", priority: "high" },
        fields: ["priority"],
      },
      {
        name: "aggregated failures",
        body: { justification: false, note: "extra" },
        fields: ["tier", "justification", "note"],
      },
      {
        name: "unknown field even when selecting the recommendation",
        body: { tier: "quick-change", extra: "nope" },
        fields: ["extra"],
      },
    ];

    for (const testCase of invalidCases) {
      const error = await expectApiError(workbench.services.changeTier(created.id, testCase.body), {
        status: 400,
        code: "VALIDATION_ERROR",
      });
      expect(Object.keys(error.fields ?? {}).sort(), testCase.name).toEqual([...testCase.fields].sort());
      for (const field of testCase.fields) {
        expect(error.fields?.[field], `${testCase.name} → ${field}`).toBeTruthy();
      }
    }

    for (const body of [null, [], "standard-change", 42, true]) {
      const error = await expectApiError(workbench.services.changeTier(created.id, body), {
        status: 400,
        code: "VALIDATION_ERROR",
      });
      expect(Object.keys(error.fields ?? {})).toEqual(["body"]);
    }

    expect(rowCounts(workbench.db)).toEqual(rowsBefore);
    await expect(workbench.services.getTaskDetail(created.id)).resolves.toEqual(created);
  });

  it("returns 404 NOT_FOUND for an unknown Task with a valid Tier change and writes nothing", async () => {
    const existing = await workbench.services.loadSeedExample("quick-change");
    const rowsBefore = rowCounts(workbench.db);

    const error = await expectApiError(
      workbench.services.changeTier("missing-task", {
        tier: "standard-change",
        justification: "Cross-team scope.",
      }),
      { status: 404, code: "NOT_FOUND" },
    );
    expect(error.fields).toBeUndefined();

    await expectApiError(workbench.services.changeTier("missing-task", { tier: "quick-change" }), {
      status: 404,
      code: "NOT_FOUND",
    });

    expect(rowCounts(workbench.db)).toEqual(rowsBefore);
    await expect(workbench.services.getTaskDetail(existing.id)).resolves.toEqual(existing);
  });
});

describe("Task list after Tier changes", () => {
  it("re-sorts Tasks by updatedAt descending and keeps the latest Revision pack Tier in summaries", async () => {
    const first = await workbench.services.loadSeedExample("quick-change");
    const second = await workbench.services.loadSeedExample("standard-change");
    const third = await workbench.services.loadSeedExample("major-implementation");
    expect((await workbench.services.listTasks()).map((task) => task.id)).toEqual([
      third.id,
      second.id,
      first.id,
    ]);

    const overridden = await workbench.services.changeTier(first.id, {
      tier: "standard-change",
      justification: "Cross-team partner contract.",
    });
    expect(overridden.updatedAt).toBe("2026-01-01T00:00:03.000Z");

    let tasks = await workbench.services.listTasks();
    expect(tasks.map((task) => task.id)).toEqual([first.id, third.id, second.id]);
    expect(tasks[0]).toEqual({
      id: first.id,
      title: first.title,
      effectiveTier: "standard-change",
      tierRecommendation: "quick-change",
      hasOverride: true,
      latestRevisionNumber: 1,
      packTier: "quick-change",
      updatedAt: "2026-01-01T00:00:03.000Z",
    });

    // A no-op does not move a Task or change its summary.
    const noop = await workbench.services.changeTier(third.id, { tier: "major-implementation" });
    expect(noop.updatedAt).toBe(third.updatedAt);
    tasks = await workbench.services.listTasks();
    expect(tasks.map((task) => task.id)).toEqual([first.id, third.id, second.id]);
    expect(tasks[1].updatedAt).toBe("2026-01-01T00:00:02.000Z");

    const cleared = await workbench.services.changeTier(first.id, { tier: "quick-change" });
    expect(cleared.updatedAt).toBe("2026-01-01T00:00:04.000Z");
    tasks = await workbench.services.listTasks();
    expect(tasks.map((task) => task.id)).toEqual([first.id, third.id, second.id]);
    expect(tasks[0]).toMatchObject({
      effectiveTier: "quick-change",
      tierRecommendation: "quick-change",
      hasOverride: false,
      latestRevisionNumber: 1,
      packTier: "quick-change",
      updatedAt: "2026-01-01T00:00:04.000Z",
    });
  });

  it("persists Tier changes, Audit Trail events, and mismatch state after reopening the same SQLite database file", async () => {
    const created = await workbench.services.loadSeedExample("standard-change");
    const changed = await workbench.services.changeTier(created.id, {
      tier: "major-implementation",
      justification: "Regulatory scope discovered during review.",
    });
    expect(changed.packTierMismatch).toBe(true);
    workbench.close();

    const reopened = openTestWorkbench(temp.dbPath, {
      clock: sequenceClock("2026-02-01T00:00:00.000Z"),
      idSource: sequenceIds("restart"),
    });
    workbench = reopened;

    await expect(reopened.services.getTaskDetail(created.id)).resolves.toEqual(changed);
    const tasks = await reopened.services.listTasks();
    expect(tasks).toEqual([
      {
        id: created.id,
        title: created.title,
        effectiveTier: "major-implementation",
        tierRecommendation: "standard-change",
        hasOverride: true,
        latestRevisionNumber: 1,
        packTier: "standard-change",
        updatedAt: changed.updatedAt,
      },
    ]);

    const cleared = await reopened.services.changeTier(created.id, { tier: "standard-change" });
    expect(cleared.tierOverride).toBeNull();
    expect(cleared.packTierMismatch).toBe(false);
    expect(cleared.auditTrail.map((event) => event.type)).toEqual([
      "task_created",
      "pack_generated",
      "tier_overridden",
      "tier_override_cleared",
    ]);
  });
});
