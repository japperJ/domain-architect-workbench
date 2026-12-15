import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { ApiError } from "@/application/errors";
import { notRequestedAiTailoring, type AiTailoringMetadata } from "@/domain/types";
import { SqliteTaskRepository } from "@/persistence/sqlite/task-repository";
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
    idSource: sequenceIds("rev"),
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

describe("Revision history and read-only Revision snapshots", () => {
  it("lists Revisions newest first with full metadata and returns the full read-only snapshot for any Revision", async () => {
    const created = await workbench.services.loadSeedExample("standard-change");
    const rowsBefore = rowCounts(workbench.db);

    const originalSnapshot = await workbench.services.getRevision(created.id, 1);
    expect(originalSnapshot).toEqual(created.latestRevision);
    expect(originalSnapshot.taskId).toBe(created.id);
    expect(originalSnapshot.artifacts).toHaveLength(17);

    const editedOnce = await workbench.services.editArtifact(created.id, "task-brief", {
      markdown: "# Task Brief\n\n## Edited Summary\n\nRevision 2 content.\n",
    });
    const editedTwice = await workbench.services.editArtifact(created.id, "adr", {
      markdown: "# Architecture Decision Record\n\n## Decision\n\nRevision 3 content.",
    });
    const detail = await workbench.services.getTaskDetail(created.id);

    expect(detail.revisions).toEqual([
      {
        number: 3,
        source: "edited",
        baseRevisionNumber: 2,
        packTier: "standard-change",
        createdAt: "2026-01-01T00:00:02.000Z",
        aiTailoring: notRequestedAiTailoring(),
      },
      {
        number: 2,
        source: "edited",
        baseRevisionNumber: 1,
        packTier: "standard-change",
        createdAt: "2026-01-01T00:00:01.000Z",
        aiTailoring: notRequestedAiTailoring(),
      },
      {
        number: 1,
        source: "generated",
        baseRevisionNumber: null,
        packTier: "standard-change",
        createdAt: "2026-01-01T00:00:00.000Z",
        aiTailoring: notRequestedAiTailoring(),
      },
    ]);

    // Numeric and canonical string numbers both address the same Revision.
    await expect(workbench.services.getRevision(created.id, 2)).resolves.toEqual(
      editedOnce.latestRevision,
    );
    await expect(workbench.services.getRevision(created.id, "2")).resolves.toEqual(
      editedOnce.latestRevision,
    );
    await expect(workbench.services.getRevision(created.id, "3")).resolves.toEqual(
      editedTwice.latestRevision,
    );

    const revisionOne = await workbench.services.getRevision(created.id, 1);
    expect(revisionOne).toEqual(created.latestRevision);
    expect(revisionOne.artifacts[0].markdown).toBe(
      created.latestRevision.artifacts[0].markdown,
    );
    expect(
      revisionOne.artifacts.find((artifact) => artifact.key === "task-brief")?.markdown,
    ).toBe(
      created.latestRevision.artifacts.find((artifact) => artifact.key === "task-brief")
        ?.markdown,
    );

    const revisionTwo = await workbench.services.getRevision(created.id, "2");
    expect(revisionTwo).toMatchObject({
      taskId: created.id,
      number: 2,
      source: "edited",
      baseRevisionNumber: 1,
      packTier: "standard-change",
      createdAt: "2026-01-01T00:00:01.000Z",
      aiTailoring: notRequestedAiTailoring(),
    });
    expect(revisionTwo.artifacts).toHaveLength(17);
    expect(
      revisionTwo.artifacts.find((artifact) => artifact.key === "task-brief")?.markdown,
    ).toBe("# Task Brief\n\n## Edited Summary\n\nRevision 2 content.");
    expect(
      revisionTwo.artifacts.find((artifact) => artifact.key === "adr")?.markdown,
    ).toBe(created.latestRevision.artifacts.find((artifact) => artifact.key === "adr")?.markdown);

    const revisionThree = await workbench.services.getRevision(created.id, 3);
    expect(revisionThree).toEqual(editedTwice.latestRevision);
    expect(revisionThree.artifacts.find((artifact) => artifact.key === "adr")?.markdown).toBe(
      "# Architecture Decision Record\n\n## Decision\n\nRevision 3 content.",
    );

    // Reading earlier Revisions is strictly read-only: no Revision, Artifact, or Audit Trail writes.
    // (The two edits above wrote rows, so compare against the state after them.)
    const rowsAfterEdits = rowCounts(workbench.db);
    await workbench.services.getRevision(created.id, 1);
    await workbench.services.getRevision(created.id, 3);
    expect(rowCounts(workbench.db)).toEqual(rowsAfterEdits);
    expect(rowsBefore.revisions).toBe(1);
    await expect(workbench.services.getTaskDetail(created.id)).resolves.toEqual(detail);
  });

  it("returns 404 NOT_FOUND for an unknown Task, an unknown Revision, or a non-integer Revision number", async () => {
    const created = await workbench.services.loadSeedExample("quick-change");
    await workbench.services.editArtifact(created.id, "task-brief", {
      markdown: "# Task Brief\n\nEdited.",
    });
    const rowsBefore = rowCounts(workbench.db);
    const detailBefore = await workbench.services.getTaskDetail(created.id);

    for (const candidate of [0, -1, 3, 1.5, "1.5", "abc", "", " 1", "1 ", "1e0", "0", "-1", "2.0"]) {
      const error = await expectApiError(
        workbench.services.getRevision(created.id, candidate),
        { status: 404, code: "NOT_FOUND" },
      );
      expect(error.fields, `candidate ${String(candidate)}`).toBeUndefined();
    }

    for (const candidate of [1, "abc"]) {
      const error = await expectApiError(
        workbench.services.getRevision("missing-task", candidate),
        { status: 404, code: "NOT_FOUND" },
      );
      expect(error.fields).toBeUndefined();
    }

    expect(rowCounts(workbench.db)).toEqual(rowsBefore);
    await expect(workbench.services.getTaskDetail(created.id)).resolves.toEqual(detailBefore);
  });
});

describe("Restoring an earlier Revision", () => {
  it("appends a restored Revision copying the source snapshot, pack Tier, and AI Tailoring metadata verbatim while leaving Intake, effective Tier, and Tier Override unchanged", async () => {
    const created = await workbench.services.loadSeedExample("standard-change");
    const repository = new SqliteTaskRepository(workbench.db);

    const seededAiTailoring: AiTailoringMetadata = {
      requested: true,
      outcome: "partial_fallback",
      model: "architect-large-1",
      tailoredKeys: ["task-brief", "sizing-rationale"],
      fallenBackKeys: ["impact-checklist"],
      message: "2 of 3 Artifacts tailored; 1 fell back to deterministic content.",
    };
    const seededArtifacts = created.latestRevision.artifacts.map((artifact) => {
      if (artifact.key === "decision-note") {
        return {
          ...artifact,
          title: "Decision Note (Archived Snapshot Title)",
          group: "major" as const,
        };
      }
      if (artifact.key === "task-brief") {
        // Exact whitespace must survive the Restore byte-for-byte.
        return {
          ...artifact,
          markdown: "  # Task Brief  \n\nTrailing spaces and blank lines  \n\n\n",
        };
      }
      return { ...artifact };
    });
    repository.runInTransaction(() => {
      repository.insertRevision(
        {
          id: "seeded-ai-revision-2",
          taskId: created.id,
          number: 2,
          source: "regenerated",
          baseRevisionNumber: null,
          packTier: "major-implementation",
          createdAt: "2026-01-01T00:00:00.500Z",
          aiTailoring: seededAiTailoring,
        },
        seededArtifacts,
      );
      repository.touchTaskUpdatedAt(created.id, "2026-01-01T00:00:00.500Z");
    });

    // Revision 3 is a human edit that inherits the seeded AI metadata and pack Tier.
    const edited = await workbench.services.editArtifact(created.id, "task-brief", {
      markdown: "# Task Brief\n\nHuman edit after AI Tailoring.",
    });
    expect(edited.latestRevisionNumber).toBe(3);
    expect(edited.latestRevision.aiTailoring).toEqual(seededAiTailoring);

    const overridden = await workbench.services.changeTier(created.id, {
      tier: "quick-change",
      justification: "Keep delivery on Quick Change for the pilot.",
    });
    expect(overridden.effectiveTier).toBe("quick-change");
    expect(overridden.tierOverride).not.toBeNull();
    const detailBeforeRestore = await workbench.services.getTaskDetail(created.id);
    const rowsBefore = rowCounts(workbench.db);

    const restored = await workbench.services.restoreRevision(created.id, 2);

    // Task identity, Intake, scoring, Tier Recommendation, Tier Override, and effective Tier are untouched.
    expect(restored).toMatchObject({
      id: created.id,
      title: created.title,
      rawRequest: created.rawRequest,
      desiredOutcome: created.desiredOutcome,
      requester: created.requester,
      affectedSystems: created.affectedSystems,
      constraints: created.constraints,
      factorScores: created.factorScores,
      totalScore: created.totalScore,
      tierRecommendation: created.tierRecommendation,
      tierOverride: overridden.tierOverride,
      effectiveTier: "quick-change",
      createdAt: created.createdAt,
    });

    expect(restored.updatedAt).toBe("2026-01-01T00:00:03.000Z");
    expect(restored.latestRevisionNumber).toBe(4);
    expect(restored.packTierMismatch).toBe(true);

    const restoredRevision = restored.latestRevision;
    expect(restoredRevision).toMatchObject({
      taskId: created.id,
      number: 4,
      source: "restored",
      baseRevisionNumber: 2,
      packTier: "major-implementation",
      createdAt: "2026-01-01T00:00:03.000Z",
    });
    // Full AI Tailoring metadata is copied verbatim, including a non-not_requested outcome.
    expect(restoredRevision.aiTailoring).toEqual(seededAiTailoring);
    expect(restoredRevision.aiTailoring).not.toBe(seededAiTailoring);

    // The full Artifact snapshot is copied byte-identically, including historical title/group/position.
    expect(restoredRevision.artifacts).toEqual(seededArtifacts);
    expect(restoredRevision.artifacts).toHaveLength(seededArtifacts.length);
    for (const [index, artifact] of restoredRevision.artifacts.entries()) {
      const source = seededArtifacts[index];
      expect(artifact.key).toBe(source.key);
      expect(artifact.title).toBe(source.title);
      expect(artifact.group).toBe(source.group);
      expect(artifact.position).toBe(source.position);
      expect(artifact.markdown).toBe(source.markdown);
    }
    expect(
      restoredRevision.artifacts.find((artifact) => artifact.key === "task-brief")?.markdown,
    ).toBe(
      seededArtifacts.find((artifact) => artifact.key === "task-brief")?.markdown,
    );
    expect(restoredRevision.artifacts.find((artifact) => artifact.key === "decision-note")).toMatchObject({
      title: "Decision Note (Archived Snapshot Title)",
      group: "major",
    });

    // Revisions stay newest first; the new restored Revision is current and all earlier summaries are intact.
    expect(restored.revisions.map((revision) => revision.number)).toEqual([4, 3, 2, 1]);
    expect(restored.revisions.map((revision) => revision.source)).toEqual([
      "restored",
      "edited",
      "regenerated",
      "generated",
    ]);
    expect(restored.revisions[0]).toEqual({
      number: 4,
      source: "restored",
      baseRevisionNumber: 2,
      packTier: "major-implementation",
      createdAt: "2026-01-01T00:00:03.000Z",
      aiTailoring: seededAiTailoring,
    });
    expect(restored.revisions.slice(1)).toEqual(detailBeforeRestore.revisions);

    // Audit Trail appends revision_restored with the source Revision, new Revision number, and pack Tier.
    expect(restored.auditTrail.map((event) => event.type)).toEqual([
      "task_created",
      "pack_generated",
      "artifact_edited",
      "tier_overridden",
      "revision_restored",
    ]);
    expect(restored.auditTrail.slice(0, -1)).toEqual(detailBeforeRestore.auditTrail);
    const lastEvent = restored.auditTrail.at(-1);
    expect(lastEvent).toEqual({
      id: (detailBeforeRestore.auditTrail.at(-1)?.id ?? 0) + 1,
      taskId: created.id,
      type: "revision_restored",
      timestamp: "2026-01-01T00:00:03.000Z",
      revisionNumber: 4,
      details: {
        sourceRevisionNumber: 2,
        revisionNumber: 4,
        packTier: "major-implementation",
      },
    });

    // Exactly one Revision, one full Artifact snapshot, and one Audit Trail event were appended.
    expect(rowCounts(workbench.db)).toEqual({
      tasks: rowsBefore.tasks,
      revisions: rowsBefore.revisions + 1,
      revisionArtifacts: rowsBefore.revisionArtifacts + seededArtifacts.length,
      auditEvents: rowsBefore.auditEvents + 1,
    });

    // Earlier Revisions remain byte-identical and the new Revision reads back as a snapshot.
    await expect(workbench.services.getRevision(created.id, 1)).resolves.toEqual(
      created.latestRevision,
    );
    await expect(workbench.services.getRevision(created.id, 2)).resolves.toEqual({
      taskId: created.id,
      number: 2,
      source: "regenerated",
      baseRevisionNumber: null,
      packTier: "major-implementation",
      createdAt: "2026-01-01T00:00:00.500Z",
      aiTailoring: seededAiTailoring,
      artifacts: seededArtifacts,
    });
    await expect(workbench.services.getRevision(created.id, 3)).resolves.toEqual(
      detailBeforeRestore.latestRevision,
    );
    await expect(workbench.services.getRevision(created.id, 4)).resolves.toEqual(
      restored.latestRevision,
    );

    const summaries = await workbench.services.listTasks();
    expect(summaries).toEqual([
      {
        id: created.id,
        title: created.title,
        effectiveTier: "quick-change",
        tierRecommendation: "standard-change",
        hasOverride: true,
        latestRevisionNumber: 4,
        packTier: "major-implementation",
        updatedAt: "2026-01-01T00:00:03.000Z",
      },
    ]);

    // A reopen against the same SQLite file keeps the restored Revision and its metadata.
    workbench.close();
    const reopened = openTestWorkbench(temp.dbPath, {
      clock: sequenceClock("2026-03-01T00:00:00.000Z"),
      idSource: sequenceIds("reopen"),
    });
    workbench = reopened;
    await expect(reopened.services.getTaskDetail(created.id)).resolves.toEqual(restored);
    await expect(reopened.services.getRevision(created.id, 4)).resolves.toEqual(
      restored.latestRevision,
    );
  });

  it("rejects restoring the latest Revision with 409 REVISION_IS_CURRENT, writes nothing, and consumes no clock tick", async () => {
    const created = await workbench.services.loadSeedExample("quick-change");
    const edited = await workbench.services.editArtifact(created.id, "task-brief", {
      markdown: "# Task Brief\n\nEdit before rejected Restore.",
    });
    expect(edited.latestRevisionNumber).toBe(2);
    const detailBefore = await workbench.services.getTaskDetail(created.id);
    const rowsBefore = rowCounts(workbench.db);

    const error = await expectApiError(
      workbench.services.restoreRevision(created.id, 2),
      { status: 409, code: "REVISION_IS_CURRENT" },
    );
    expect(error.fields).toBeUndefined();

    expect(rowCounts(workbench.db)).toEqual(rowsBefore);
    await expect(workbench.services.getTaskDetail(created.id)).resolves.toEqual(detailBefore);

    // The failed attempt did not consume clock time: the next real Restore gets the next second.
    const restored = await workbench.services.restoreRevision(created.id, 1);
    expect(restored.latestRevisionNumber).toBe(3);
    expect(restored.latestRevision).toMatchObject({
      number: 3,
      source: "restored",
      baseRevisionNumber: 1,
      createdAt: "2026-01-01T00:00:02.000Z",
    });
    expect(restored.updatedAt).toBe("2026-01-01T00:00:02.000Z");
    expect(restored.auditTrail.at(-1)).toMatchObject({
      type: "revision_restored",
      revisionNumber: 3,
      timestamp: "2026-01-01T00:00:02.000Z",
      details: { sourceRevisionNumber: 1, revisionNumber: 3, packTier: "quick-change" },
    });
  });

  it("returns 404 NOT_FOUND for an unknown Task, an unknown Revision, or a non-integer Revision number without writing", async () => {
    const created = await workbench.services.loadSeedExample("quick-change");
    await workbench.services.editArtifact(created.id, "task-brief", {
      markdown: "# Task Brief\n\nEdited once.",
    });
    const detailBefore = await workbench.services.getTaskDetail(created.id);
    const rowsBefore = rowCounts(workbench.db);

    for (const candidate of [3, 0, -1, 1.5, "1.5", "abc", "", " 1", "2.0", "3", null, undefined, 99]) {
      const error = await expectApiError(
        workbench.services.restoreRevision(created.id, candidate),
        { status: 404, code: "NOT_FOUND" },
      );
      expect(error.fields, `candidate ${String(candidate)}`).toBeUndefined();
    }

    for (const candidate of [1, 2, "abc"]) {
      const error = await expectApiError(
        workbench.services.restoreRevision("missing-task", candidate),
        { status: 404, code: "NOT_FOUND" },
      );
      expect(error.fields).toBeUndefined();
    }

    expect(rowCounts(workbench.db)).toEqual(rowsBefore);
    await expect(workbench.services.getTaskDetail(created.id)).resolves.toEqual(detailBefore);

    // Invalid attempts consumed no clock tick; a canonical string number restores successfully.
    const restored = await workbench.services.restoreRevision(created.id, "1");
    expect(restored.latestRevisionNumber).toBe(3);
    expect(restored.updatedAt).toBe("2026-01-01T00:00:02.000Z");
    expect(restored.latestRevision).toMatchObject({
      number: 3,
      source: "restored",
      baseRevisionNumber: 1,
      packTier: "quick-change",
    });
  });

  it("numbers Revisions sequentially without gaps across edits and Restores, and derives mismatch from the copied pack Tier versus the unchanged effective Tier", async () => {
    const created = await workbench.services.loadSeedExample("quick-change");
    const repository = new SqliteTaskRepository(workbench.db);

    const overridden = await workbench.services.changeTier(created.id, {
      tier: "standard-change",
      justification: "Cross-team partner contract needs the Standard Artifacts.",
    });
    expect(overridden.effectiveTier).toBe("standard-change");
    expect(overridden.packTierMismatch).toBe(true);

    const edited = await workbench.services.editArtifact(created.id, "task-brief", {
      markdown: "# Task Brief\n\nEdit under the Tier Override.",
    });
    expect(edited.latestRevision).toMatchObject({
      number: 2,
      source: "edited",
      baseRevisionNumber: 1,
      packTier: "quick-change",
    });
    expect(edited.packTierMismatch).toBe(true);

    // Seed Revision 3 as a standard-change pack (as a Regeneration under the override would produce).
    repository.runInTransaction(() => {
      repository.insertRevision(
        {
          id: "seeded-standard-revision-3",
          taskId: created.id,
          number: 3,
          source: "regenerated",
          baseRevisionNumber: null,
          packTier: "standard-change",
          createdAt: "2026-01-01T00:00:02.500Z",
          aiTailoring: notRequestedAiTailoring(),
        },
        created.latestRevision.artifacts,
      );
      repository.touchTaskUpdatedAt(created.id, "2026-01-01T00:00:02.500Z");
    });
    const withStandardPack = await workbench.services.getTaskDetail(created.id);
    expect(withStandardPack.latestRevision.packTier).toBe("standard-change");
    expect(withStandardPack.packTierMismatch).toBe(false);

    // Restoring the Quick Change Revision brings back a mismatch against the Standard effective Tier.
    const restoredQuick = await workbench.services.restoreRevision(created.id, 1);
    expect(restoredQuick.latestRevisionNumber).toBe(4);
    expect(restoredQuick.latestRevision).toMatchObject({
      number: 4,
      source: "restored",
      baseRevisionNumber: 1,
      packTier: "quick-change",
      createdAt: "2026-01-01T00:00:03.000Z",
    });
    expect(restoredQuick.effectiveTier).toBe("standard-change");
    expect(restoredQuick.tierOverride).toEqual(overridden.tierOverride);
    expect(restoredQuick.packTierMismatch).toBe(true);
    expect(restoredQuick.updatedAt).toBe("2026-01-01T00:00:03.000Z");
    expect(restoredQuick.latestRevision.artifacts).toEqual(created.latestRevision.artifacts);
    expect(restoredQuick.auditTrail.at(-1)).toMatchObject({
      type: "revision_restored",
      revisionNumber: 4,
      details: { sourceRevisionNumber: 1, revisionNumber: 4, packTier: "quick-change" },
    });

    // Restoring the Standard Change pack Revision clears the mismatch again.
    const restoredStandard = await workbench.services.restoreRevision(created.id, 3);
    expect(restoredStandard.latestRevisionNumber).toBe(5);
    expect(restoredStandard.latestRevision).toMatchObject({
      number: 5,
      source: "restored",
      baseRevisionNumber: 3,
      packTier: "standard-change",
      createdAt: "2026-01-01T00:00:04.000Z",
    });
    expect(restoredStandard.effectiveTier).toBe("standard-change");
    expect(restoredStandard.tierOverride).toEqual(overridden.tierOverride);
    expect(restoredStandard.packTierMismatch).toBe(false);
    expect(restoredStandard.updatedAt).toBe("2026-01-01T00:00:04.000Z");
    expect(restoredStandard.auditTrail.at(-1)).toMatchObject({
      type: "revision_restored",
      revisionNumber: 5,
      details: { sourceRevisionNumber: 3, revisionNumber: 5, packTier: "standard-change" },
    });

    // Sequential numbering has no gaps across generations, edits, and Restores.
    expect(restoredStandard.revisions.map((revision) => revision.number)).toEqual([5, 4, 3, 2, 1]);
    expect(restoredStandard.revisions.map((revision) => revision.source)).toEqual([
      "restored",
      "restored",
      "regenerated",
      "edited",
      "generated",
    ]);
    expect(
      restoredStandard.revisions
        .map((revision) => revision.number)
        .slice()
        .reverse(),
    ).toEqual([1, 2, 3, 4, 5]);
    // Every earlier Revision stays byte-identical.
    await expect(workbench.services.getRevision(created.id, 1)).resolves.toEqual(
      created.latestRevision,
    );
    await expect(workbench.services.getRevision(created.id, 2)).resolves.toEqual(
      edited.latestRevision,
    );
    await expect(workbench.services.getRevision(created.id, 3)).resolves.toEqual(
      withStandardPack.latestRevision,
    );
    await expect(workbench.services.getRevision(created.id, 4)).resolves.toEqual(
      restoredQuick.latestRevision,
    );
    expect(restoredStandard.factorScores).toEqual(created.factorScores);
    expect(restoredStandard.rawRequest).toBe(created.rawRequest);
  });
});
