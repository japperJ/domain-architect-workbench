import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { ApiError } from "@/application/errors";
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
    idSource: sequenceIds("edit"),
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

describe("editing an Artifact in the latest Revision", () => {
  it("appends a new edited Revision with only the target Artifact changed, a full snapshot copied from the base Revision, and an artifact_edited Audit Trail event", async () => {
    const created = await workbench.services.loadSeedExample("quick-change");
    expect(created.latestRevisionNumber).toBe(1);
    expect(created.latestRevision.baseRevisionNumber).toBeNull();
    expect(created.updatedAt).toBe("2026-01-01T00:00:00.000Z");
    const rowsBefore = rowCounts(workbench.db);

    const edited = await workbench.services.editArtifact(created.id, "task-brief", {
      markdown: "  # Task Brief\n\n## Edited Summary\n\nArchitect-written context.  \n",
    });

    // The Task keeps its identity and Intake while its latest Revision and updatedAt advance.
    expect(edited.id).toBe(created.id);
    expect(edited.title).toBe(created.title);
    expect(edited.rawRequest).toBe(created.rawRequest);
    expect(edited.effectiveTier).toBe(created.effectiveTier);
    expect(edited.tierOverride).toBe(created.tierOverride);
    expect(edited.factorScores).toEqual(created.factorScores);
    expect(edited.createdAt).toBe(created.createdAt);
    expect(edited.updatedAt).toBe("2026-01-01T00:00:01.000Z");
    expect(edited.latestRevisionNumber).toBe(2);
    expect(edited.packTierMismatch).toBe(false);

    const revision = edited.latestRevision;
    expect(revision).toMatchObject({
      taskId: created.id,
      number: 2,
      source: "edited",
      baseRevisionNumber: 1,
      packTier: created.latestRevision.packTier,
      createdAt: "2026-01-01T00:00:01.000Z",
      aiTailoring: created.latestRevision.aiTailoring,
    });

    // The new Revision is a full snapshot in catalog order: only the target Markdown changes.
    expect(revision.artifacts.map((artifact) => artifact.key)).toEqual(
      created.latestRevision.artifacts.map((artifact) => artifact.key),
    );
    for (const [index, artifact] of revision.artifacts.entries()) {
      const base = created.latestRevision.artifacts[index];
      expect(artifact.key).toBe(base.key);
      expect(artifact.title).toBe(base.title);
      expect(artifact.group).toBe(base.group);
      expect(artifact.position).toBe(base.position);
      if (artifact.key === "task-brief") {
        expect(artifact.markdown).toBe(
          "# Task Brief\n\n## Edited Summary\n\nArchitect-written context.",
        );
      } else {
        expect(artifact.markdown).toBe(base.markdown);
      }
    }

    // Earlier Revisions are untouched.
    expect(edited.revisions.map((entry) => entry.number)).toEqual([2, 1]);
    expect(edited.revisions[0]).toEqual({
      number: 2,
      source: "edited",
      baseRevisionNumber: 1,
      packTier: created.latestRevision.packTier,
      createdAt: "2026-01-01T00:00:01.000Z",
      aiTailoring: created.latestRevision.aiTailoring,
    });
    expect(edited.revisions[1]).toEqual(created.revisions[0]);

    // Audit Trail records the Artifact key, base Revision, and new Revision number.
    expect(edited.auditTrail.map((event) => event.type)).toEqual([
      "task_created",
      "pack_generated",
      "artifact_edited",
    ]);
    const editEvent = edited.auditTrail[2];
    expect(editEvent).toMatchObject({
      taskId: created.id,
      type: "artifact_edited",
      timestamp: "2026-01-01T00:00:01.000Z",
      revisionNumber: 2,
      details: {
        artifactKey: "task-brief",
        baseRevisionNumber: 1,
        revisionNumber: 2,
      },
    });

    // Exactly one Revision, one full Artifact snapshot, and one Audit Trail event were added.
    expect(rowCounts(workbench.db)).toEqual({
      tasks: rowsBefore.tasks,
      revisions: rowsBefore.revisions + 1,
      revisionArtifacts: rowsBefore.revisionArtifacts + created.latestRevision.artifacts.length,
      auditEvents: rowsBefore.auditEvents + 1,
    });
  });

  it("accepts free-form manual Markdown without Structure Validation and numbers sequential edits without gaps while earlier Revisions stay byte-identical", async () => {
    const created = await workbench.services.loadSeedExample("quick-change");
    const originalRevision = await workbench.services.getTaskDetail(created.id);

    const first = await workbench.services.editArtifact(created.id, "task-brief", {
      markdown: "Free-form notes only, with no title or required headings.",
    });
    expect(first.latestRevision.artifacts.find((artifact) => artifact.key === "task-brief")?.markdown).toBe(
      "Free-form notes only, with no title or required headings.",
    );
    expect(first.latestRevisionNumber).toBe(2);
    expect(first.updatedAt).toBe("2026-01-01T00:00:01.000Z");

    const second = await workbench.services.editArtifact(created.id, "acceptance-criteria", {
      markdown: "# Acceptance Criteria\n\n- [x] Custom checkbox item\n- [ ] Another item\n",
    });
    expect(second.latestRevisionNumber).toBe(3);
    expect(second.latestRevision).toMatchObject({
      number: 3,
      source: "edited",
      baseRevisionNumber: 2,
      createdAt: "2026-01-01T00:00:02.000Z",
    });
    expect(second.updatedAt).toBe("2026-01-01T00:00:02.000Z");
    expect(second.revisions.map((entry) => entry.number)).toEqual([3, 2, 1]);
    expect(second.revisions.map((entry) => entry.source)).toEqual(["edited", "edited", "generated"]);

    // Revision 3 carries Revision 2's edit forward and changes only its own target.
    const secondArtifacts = second.latestRevision.artifacts;
    const firstArtifacts = first.latestRevision.artifacts;
    expect(secondArtifacts).toHaveLength(firstArtifacts.length);
    for (const [index, artifact] of secondArtifacts.entries()) {
      const previous = firstArtifacts[index];
      expect(artifact.key).toBe(previous.key);
      expect(artifact.title).toBe(previous.title);
      expect(artifact.group).toBe(previous.group);
      expect(artifact.position).toBe(previous.position);
      if (artifact.key === "acceptance-criteria") {
        expect(artifact.markdown).toBe(
          "# Acceptance Criteria\n\n- [x] Custom checkbox item\n- [ ] Another item",
        );
      } else {
        expect(artifact.markdown).toBe(previous.markdown);
      }
    }

    // Earlier Revisions read back byte-identical to what they contained before later edits.
    await expect(workbench.services.getTaskDetail(created.id)).resolves.toEqual(second);
    const storedRevisionOne = new SqliteTaskRepository(workbench.db).getRevisionWithArtifacts(
      created.id,
      1,
    );
    expect(storedRevisionOne).toEqual(originalRevision.latestRevision);
    expect(
      new SqliteTaskRepository(workbench.db).getRevisionWithArtifacts(created.id, 2),
    ).toEqual(first.latestRevision);
    expect(second.auditTrail.map((event) => event.type)).toEqual([
      "task_created",
      "pack_generated",
      "artifact_edited",
      "artifact_edited",
    ]);
    expect(second.auditTrail[2].details).toEqual({
      artifactKey: "task-brief",
      baseRevisionNumber: 1,
      revisionNumber: 2,
    });
    expect(second.auditTrail[3].details).toEqual({
      artifactKey: "acceptance-criteria",
      baseRevisionNumber: 2,
      revisionNumber: 3,
    });

    const summaries = await workbench.services.listTasks();
    expect(summaries).toEqual([
      {
        id: created.id,
        title: created.title,
        effectiveTier: created.effectiveTier,
        tierRecommendation: created.tierRecommendation,
        hasOverride: false,
        latestRevisionNumber: 3,
        packTier: created.latestRevision.packTier,
        updatedAt: "2026-01-01T00:00:02.000Z",
      },
    ]);

    // A reopen against the same SQLite file sees the same Revisions and Artifacts.
    workbench.close();
    const reopened = openTestWorkbench(temp.dbPath, {
      clock: sequenceClock("2026-03-01T00:00:00.000Z"),
      idSource: sequenceIds("reopen"),
    });
    workbench = reopened;
    await expect(reopened.services.getTaskDetail(created.id)).resolves.toEqual(second);
    const reopenedRepository = new SqliteTaskRepository(reopened.db);
    expect(reopenedRepository.getRevisionWithArtifacts(created.id, 1)).toEqual(
      originalRevision.latestRevision,
    );
    const reopenedRevisionOne = reopened.db
      .prepare("SELECT number FROM revisions WHERE task_id = ? ORDER BY number ASC")
      .all(created.id) as Array<{ number: number }>;
    expect(reopenedRevisionOne.map((row) => Number(row.number))).toEqual([1, 2, 3]);
    // Revision 1 still holds its generated content.
    expect(originalRevision.latestRevision.artifacts[0].markdown).toContain("# Task Brief");
  });

  it("inherits the base Revision's full AI Tailoring metadata and snapshot title, group, and position verbatim", async () => {
    const created = await workbench.services.loadSeedExample("standard-change");
    const baseArtifacts = created.latestRevision.artifacts;
    const repository = new SqliteTaskRepository(workbench.db);

    // Seed a base Revision carrying non-default AI Tailoring metadata and
    // snapshot metadata that no longer matches the Artifact Catalog.
    const seededAiTailoring = {
      requested: true,
      outcome: "partial_fallback" as const,
      model: "architect-large-1",
      tailoredKeys: ["task-brief", "sizing-rationale"],
      fallenBackKeys: ["impact-checklist"],
      message: "2 of 3 Artifacts tailored; 1 fell back to deterministic content.",
    };
    const seededArtifacts = baseArtifacts.map((artifact) =>
      artifact.key === "decision-note"
        ? {
            ...artifact,
            title: "Decision Note (Archived Snapshot Title)",
            group: "major" as const,
          }
        : { ...artifact },
    );
    repository.runInTransaction(() => {
      repository.insertRevision(
        {
          id: "seeded-ai-revision-2",
          taskId: created.id,
          number: 2,
          source: "regenerated",
          baseRevisionNumber: null,
          packTier: "standard-change",
          createdAt: "2026-01-01T00:00:00.500Z",
          aiTailoring: seededAiTailoring,
        },
        seededArtifacts,
      );
      repository.touchTaskUpdatedAt(created.id, "2026-01-01T00:00:00.500Z");
    });

    const edited = await workbench.services.editArtifact(created.id, "task-brief", {
      markdown: "# Task Brief\n\nHuman edit after AI Tailoring.",
    });

    expect(edited.latestRevisionNumber).toBe(3);
    expect(edited.latestRevision).toMatchObject({
      number: 3,
      source: "edited",
      baseRevisionNumber: 2,
      packTier: "standard-change",
      createdAt: "2026-01-01T00:00:01.000Z",
      aiTailoring: seededAiTailoring,
    });
    expect(edited.latestRevision.aiTailoring).toEqual(seededAiTailoring);
    expect(edited.latestRevision.aiTailoring.tailoredKeys).toEqual([
      "task-brief",
      "sizing-rationale",
    ]);
    expect(edited.latestRevision.aiTailoring.fallenBackKeys).toEqual(["impact-checklist"]);

    // Every Artifact keeps its base snapshot fields; only the target Markdown changes.
    expect(edited.latestRevision.artifacts).toHaveLength(seededArtifacts.length);
    for (const [index, artifact] of edited.latestRevision.artifacts.entries()) {
      const base = seededArtifacts[index];
      expect(artifact.key).toBe(base.key);
      expect(artifact.title).toBe(base.title);
      expect(artifact.group).toBe(base.group);
      expect(artifact.position).toBe(base.position);
      expect(artifact.markdown).toBe(
        artifact.key === "task-brief" ? "# Task Brief\n\nHuman edit after AI Tailoring." : base.markdown,
      );
    }
    const decisionNote = edited.latestRevision.artifacts.find(
      (artifact) => artifact.key === "decision-note",
    );
    expect(decisionNote).toMatchObject({
      title: "Decision Note (Archived Snapshot Title)",
      group: "major",
    });
    expect(edited.revisions.map((entry) => entry.number)).toEqual([3, 2, 1]);
    expect(edited.revisions[1].aiTailoring).toEqual(seededAiTailoring);
  });

  it("edits the latest Revision's pack Tier while leaving the Task's effective Tier, Tier Override, and mismatch state unchanged", async () => {
    const created = await workbench.services.loadSeedExample("quick-change");
    const overridden = await workbench.services.changeTier(created.id, {
      tier: "standard-change",
      justification: "Cross-team partner contract needs the Standard Artifacts.",
    });
    expect(overridden.packTierMismatch).toBe(true);
    expect(overridden.latestRevision.packTier).toBe("quick-change");

    const edited = await workbench.services.editArtifact(created.id, "review-checklist", {
      markdown: "# PR & Review Checklist\n\n- [ ] Reviewer confirmed delivery window.",
    });

    expect(edited.effectiveTier).toBe("standard-change");
    expect(edited.tierOverride).toEqual(overridden.tierOverride);
    expect(edited.latestRevision.packTier).toBe("quick-change");
    expect(edited.latestRevision.artifacts).toHaveLength(8);
    expect(edited.packTierMismatch).toBe(true);
    expect(edited.updatedAt).toBe("2026-01-01T00:00:02.000Z");
    expect(edited.auditTrail.map((event) => event.type)).toEqual([
      "task_created",
      "pack_generated",
      "tier_overridden",
      "artifact_edited",
    ]);
    const editEvent = edited.auditTrail.at(-1);
    expect(editEvent).toMatchObject({
      type: "artifact_edited",
      revisionNumber: 2,
      details: {
        artifactKey: "review-checklist",
        baseRevisionNumber: 1,
        revisionNumber: 2,
      },
    });
  });
});

describe("Artifact edit validation and unknown resources", () => {
  it("rejects empty and whitespace-only Markdown with 400 field details, writes nothing, and consumes no clock or ID", async () => {
    const created = await workbench.services.loadSeedExample("quick-change");
    const rowsBefore = rowCounts(workbench.db);

    for (const markdown of ["", "   ", "\n\t  \r\n "]) {
      const error = await expectApiError(
        workbench.services.editArtifact(created.id, "task-brief", { markdown }),
        { status: 400, code: "VALIDATION_ERROR" },
      );
      expect(Object.keys(error.fields ?? {})).toEqual(["markdown"]);
      expect(error.fields?.markdown).toBeTruthy();
    }

    expect(rowCounts(workbench.db)).toEqual(rowsBefore);
    await expect(workbench.services.getTaskDetail(created.id)).resolves.toEqual(created);

    // Failed attempts did not consume a clock tick; the first real edit gets the next second.
    const edited = await workbench.services.editArtifact(created.id, "task-brief", {
      markdown: "Valid content.",
    });
    expect(edited.latestRevision.createdAt).toBe("2026-01-01T00:00:01.000Z");
    expect(edited.updatedAt).toBe("2026-01-01T00:00:01.000Z");
  });

  it("strictly validates the body shape with 400 VALIDATION_ERROR field details and writes nothing", async () => {
    const created = await workbench.services.loadSeedExample("quick-change");
    const rowsBefore = rowCounts(workbench.db);

    const invalidCases: Array<{ name: string; body: unknown; fields: string[] }> = [
      { name: "missing markdown", body: {}, fields: ["markdown"] },
      { name: "null markdown", body: { markdown: null }, fields: ["markdown"] },
      { name: "non-string markdown", body: { markdown: 42 }, fields: ["markdown"] },
      { name: "array markdown", body: { markdown: ["# Title"] }, fields: ["markdown"] },
      {
        name: "unknown field",
        body: { markdown: "Valid content.", artifactKey: "task-brief" },
        fields: ["artifactKey"],
      },
      {
        name: "aggregated failures",
        body: { markdown: false, extra: "nope" },
        fields: ["markdown", "extra"],
      },
    ];

    for (const testCase of invalidCases) {
      const error = await expectApiError(
        workbench.services.editArtifact(created.id, "task-brief", testCase.body),
        { status: 400, code: "VALIDATION_ERROR" },
      );
      expect(Object.keys(error.fields ?? {}).sort(), testCase.name).toEqual(
        [...testCase.fields].sort(),
      );
      for (const field of testCase.fields) {
        expect(error.fields?.[field], `${testCase.name} → ${field}`).toBeTruthy();
      }
    }

    for (const body of [null, [], "markdown", 7, true]) {
      const error = await expectApiError(
        workbench.services.editArtifact(created.id, "task-brief", body),
        { status: 400, code: "VALIDATION_ERROR" },
      );
      expect(Object.keys(error.fields ?? {})).toEqual(["body"]);
    }

    // Transport shape validation runs before resource lookup.
    await expectApiError(workbench.services.editArtifact("missing-task", "task-brief", {}), {
      status: 400,
      code: "VALIDATION_ERROR",
    });

    expect(rowCounts(workbench.db)).toEqual(rowsBefore);
    await expect(workbench.services.getTaskDetail(created.id)).resolves.toEqual(created);
  });

  it("returns 404 NOT_FOUND for an unknown Task or an Artifact key missing from the latest Revision, writing nothing", async () => {
    const created = await workbench.services.loadSeedExample("quick-change");
    const rowsBefore = rowCounts(workbench.db);

    const unknownTaskError = await expectApiError(
      workbench.services.editArtifact("missing-task", "task-brief", {
        markdown: "# Task Brief\n\nContent.",
      }),
      { status: 404, code: "NOT_FOUND" },
    );
    expect(unknownTaskError.fields).toBeUndefined();

    for (const key of ["not-a-real-artifact", "domain-context", "as-is-to-be"]) {
      const error = await expectApiError(
        workbench.services.editArtifact(created.id, key, { markdown: "Valid content." }),
        { status: 404, code: "NOT_FOUND" },
      );
      expect(error.fields).toBeUndefined();
    }

    // The Artifact key is checked against the latest Revision before trimmed content.
    await expectApiError(workbench.services.editArtifact(created.id, "unknown-key", { markdown: "   " }), {
      status: 404,
      code: "NOT_FOUND",
    });

    expect(rowCounts(workbench.db)).toEqual(rowsBefore);
    await expect(workbench.services.getTaskDetail(created.id)).resolves.toEqual(created);
  });
});
