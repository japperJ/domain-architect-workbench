import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { ApiError } from "@/application/errors";
import { ARTIFACT_CATALOG, getArtifactDefinition } from "@/domain/artifacts/catalog";
import { validateStructure } from "@/domain/artifacts/structure";
import { notRequestedAiTailoring, type AiTailoringMetadata, type RevisionDetail } from "@/domain/types";
import { SqliteTaskRepository } from "@/persistence/sqlite/task-repository";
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

const QUICK_KEYS = CORE_KEYS;
const STANDARD_PACK_KEYS = [...CORE_KEYS, ...STANDARD_KEYS];
const MAJOR_PACK_KEYS = [...CORE_KEYS, ...STANDARD_KEYS, ...MAJOR_KEYS];

function expectCatalogPack(
  revision: RevisionDetail,
  expectedKeys: readonly string[],
): void {
  expect(revision.artifacts).toHaveLength(expectedKeys.length);
  expect(revision.artifacts.map((artifact) => artifact.key)).toEqual(expectedKeys);
  expect(revision.artifacts.map((artifact) => artifact.position)).toEqual(
    expectedKeys.map((_, index) => index + 1),
  );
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
  }
}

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
    idSource: sequenceIds("regen"),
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

describe("Regeneration with no Tier change", () => {
  it("appends a regenerated Revision with the complete Deterministic Pack, a pack_generated event, and updated updatedAt", async () => {
    const created = await workbench.services.loadSeedExample("quick-change");
    const rowsBefore = rowCounts(workbench.db);
    expect(created.latestRevisionNumber).toBe(1);
    expect(created.updatedAt).toBe("2026-01-01T00:00:00.000Z");

    const regenerated = await workbench.services.regenerate(created.id, {});

    // The Task keeps its identity, Intake, scoring, and effective Tier.
    expect(regenerated).toMatchObject({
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
      tierOverride: created.tierOverride,
      effectiveTier: created.effectiveTier,
      createdAt: created.createdAt,
      packTierMismatch: false,
    });
    expect(regenerated.updatedAt).toBe("2026-01-01T00:00:01.000Z");
    expect(regenerated.latestRevisionNumber).toBe(2);

    const revision = regenerated.latestRevision;
    expect(revision).toMatchObject({
      taskId: created.id,
      number: 2,
      source: "regenerated",
      baseRevisionNumber: null,
      packTier: "quick-change",
      createdAt: "2026-01-01T00:00:01.000Z",
      aiTailoring: notRequestedAiTailoring(),
    });
    expect(revision.artifacts).toHaveLength(8);
    expect(revision.artifacts.map((artifact) => artifact.key)).toEqual(CORE_KEYS);
    expect(revision.artifacts).toEqual(created.latestRevision.artifacts);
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
    }

    // Revisions stay newest first and earlier summaries are untouched.
    expect(regenerated.revisions.map((entry) => entry.number)).toEqual([2, 1]);
    expect(regenerated.revisions[0]).toEqual({
      number: 2,
      source: "regenerated",
      baseRevisionNumber: null,
      packTier: "quick-change",
      createdAt: "2026-01-01T00:00:01.000Z",
      aiTailoring: notRequestedAiTailoring(),
    });
    expect(regenerated.revisions.slice(1)).toEqual(created.revisions);

    // Audit Trail appends pack_generated for the new Revision without touching earlier events.
    expect(regenerated.auditTrail.map((event) => event.type)).toEqual([
      "task_created",
      "pack_generated",
      "pack_generated",
    ]);
    expect(regenerated.auditTrail.slice(0, 2)).toEqual(created.auditTrail);
    expect(regenerated.auditTrail[2]).toEqual({
      id: (created.auditTrail.at(-1)?.id ?? 0) + 1,
      taskId: created.id,
      type: "pack_generated",
      timestamp: "2026-01-01T00:00:01.000Z",
      revisionNumber: 2,
      details: {
        revisionNumber: 2,
        packTier: "quick-change",
        source: "regenerated",
        aiOutcome: "not_requested",
      },
    });

    // Exactly one Revision, one full Artifact snapshot, and one Audit Trail event were appended.
    expect(rowCounts(workbench.db)).toEqual({
      tasks: rowsBefore.tasks,
      revisions: rowsBefore.revisions + 1,
      revisionArtifacts: rowsBefore.revisionArtifacts + 8,
      auditEvents: rowsBefore.auditEvents + 1,
    });

    // The earlier Revision remains byte-identical and readable.
    await expect(workbench.services.getRevision(created.id, 1)).resolves.toEqual(
      created.latestRevision,
    );
    await expect(workbench.services.getTaskDetail(created.id)).resolves.toEqual(regenerated);

    // Task summaries reflect the new latest Revision and updatedAt.
    await expect(workbench.services.listTasks()).resolves.toEqual([
      {
        id: created.id,
        title: created.title,
        effectiveTier: "quick-change",
        tierRecommendation: "quick-change",
        hasOverride: false,
        latestRevisionNumber: 2,
        packTier: "quick-change",
        updatedAt: "2026-01-01T00:00:01.000Z",
      },
    ]);
  });
});

describe("Regeneration reconciles the Output Pack with the effective Tier", () => {
  it("regenerates for a Tier Override and later cleared override, producing the 8/17/25 Artifact Catalog for the effective Tier and clearing or re-arming the mismatch", async () => {
    const created = await workbench.services.loadSeedExample("quick-change");
    expect(created.effectiveTier).toBe("quick-change");
    expect(created.packTierMismatch).toBe(false);

    // Tier Override upward: the existing Revision 1 stays Quick Change until Regeneration.
    const overriddenStandard = await workbench.services.changeTier(created.id, {
      tier: "standard-change",
      justification: "Cross-team partner contract needs the Standard Change Artifacts.",
    });
    expect(overriddenStandard.effectiveTier).toBe("standard-change");
    expect(overriddenStandard.latestRevision.packTier).toBe("quick-change");
    expect(overriddenStandard.latestRevisionNumber).toBe(1);
    expect(overriddenStandard.packTierMismatch).toBe(true);
    expect(overriddenStandard.updatedAt).toBe("2026-01-01T00:00:01.000Z");

    const regeneratedStandard = await workbench.services.regenerate(created.id);

    expect(regeneratedStandard).toMatchObject({
      id: created.id,
      title: created.title,
      rawRequest: created.rawRequest,
      desiredOutcome: created.desiredOutcome,
      requester: created.requester,
      affectedSystems: created.affectedSystems,
      constraints: created.constraints,
      factorScores: created.factorScores,
      totalScore: created.totalScore,
      tierRecommendation: "quick-change",
      tierOverride: overriddenStandard.tierOverride,
      effectiveTier: "standard-change",
      createdAt: created.createdAt,
      updatedAt: "2026-01-01T00:00:02.000Z",
      latestRevisionNumber: 2,
      packTierMismatch: false,
    });
    expect(regeneratedStandard.latestRevision).toMatchObject({
      taskId: created.id,
      number: 2,
      source: "regenerated",
      baseRevisionNumber: null,
      packTier: "standard-change",
      createdAt: "2026-01-01T00:00:02.000Z",
      aiTailoring: notRequestedAiTailoring(),
    });
    expectCatalogPack(regeneratedStandard.latestRevision, STANDARD_PACK_KEYS);
    expect(regeneratedStandard.latestRevision.artifacts).toHaveLength(17);
    const standardRationale =
      regeneratedStandard.latestRevision.artifacts.find(
        (artifact) => artifact.key === "sizing-rationale",
      )?.markdown ?? "";
    expect(standardRationale).toContain("Tier Recommendation: Quick Change");
    expect(standardRationale).toContain("- Tier Override: Standard Change");
    expect(standardRationale).toContain(
      "- Justification: Cross-team partner contract needs the Standard Change Artifacts.",
    );
    expect(standardRationale).toContain("Effective Tier: Standard Change");

    // Earlier Revision stays byte-identical and the Audit Trail appends pack_generated.
    await expect(workbench.services.getRevision(created.id, 1)).resolves.toEqual(
      created.latestRevision,
    );
    expect(regeneratedStandard.revisions.map((entry) => entry.number)).toEqual([2, 1]);
    expect(regeneratedStandard.revisions.slice(1)).toEqual(created.revisions);
    expect(regeneratedStandard.auditTrail.map((event) => event.type)).toEqual([
      "task_created",
      "pack_generated",
      "tier_overridden",
      "pack_generated",
    ]);
    expect(regeneratedStandard.auditTrail.slice(0, 3)).toEqual(overriddenStandard.auditTrail);
    expect(regeneratedStandard.auditTrail[3]).toMatchObject({
      taskId: created.id,
      type: "pack_generated",
      timestamp: "2026-01-01T00:00:02.000Z",
      revisionNumber: 2,
      details: {
        revisionNumber: 2,
        packTier: "standard-change",
        source: "regenerated",
        aiOutcome: "not_requested",
      },
    });

    // Changing the effective Tier again re-arms the mismatch until the next Regeneration.
    const overriddenMajor = await workbench.services.changeTier(created.id, {
      tier: "major-implementation",
      justification: "Regulatory scope now needs full governance.",
    });
    expect(overriddenMajor.effectiveTier).toBe("major-implementation");
    expect(overriddenMajor.latestRevisionNumber).toBe(2);
    expect(overriddenMajor.latestRevision).toEqual(regeneratedStandard.latestRevision);
    expect(overriddenMajor.packTierMismatch).toBe(true);
    expect(overriddenMajor.updatedAt).toBe("2026-01-01T00:00:03.000Z");

    const regeneratedMajor = await workbench.services.regenerate(created.id);
    expect(regeneratedMajor.effectiveTier).toBe("major-implementation");
    expect(regeneratedMajor.tierOverride).toEqual(overriddenMajor.tierOverride);
    expect(regeneratedMajor.updatedAt).toBe("2026-01-01T00:00:04.000Z");
    expect(regeneratedMajor.latestRevisionNumber).toBe(3);
    expect(regeneratedMajor.packTierMismatch).toBe(false);
    expect(regeneratedMajor.latestRevision).toMatchObject({
      number: 3,
      source: "regenerated",
      baseRevisionNumber: null,
      packTier: "major-implementation",
      createdAt: "2026-01-01T00:00:04.000Z",
      aiTailoring: notRequestedAiTailoring(),
    });
    expectCatalogPack(regeneratedMajor.latestRevision, MAJOR_PACK_KEYS);
    expect(regeneratedMajor.latestRevision.artifacts).toHaveLength(25);

    // Clearing the Tier Override returns to the Tier Recommendation and re-arms the mismatch.
    const cleared = await workbench.services.changeTier(created.id, {
      tier: "quick-change",
    });
    expect(cleared.tierOverride).toBeNull();
    expect(cleared.effectiveTier).toBe("quick-change");
    expect(cleared.latestRevisionNumber).toBe(3);
    expect(cleared.packTierMismatch).toBe(true);
    expect(cleared.updatedAt).toBe("2026-01-01T00:00:05.000Z");

    const regeneratedQuick = await workbench.services.regenerate(created.id);
    expect(regeneratedQuick.effectiveTier).toBe("quick-change");
    expect(regeneratedQuick.tierOverride).toBeNull();
    expect(regeneratedQuick.updatedAt).toBe("2026-01-01T00:00:06.000Z");
    expect(regeneratedQuick.latestRevisionNumber).toBe(4);
    expect(regeneratedQuick.packTierMismatch).toBe(false);
    expect(regeneratedQuick.latestRevision).toMatchObject({
      number: 4,
      source: "regenerated",
      baseRevisionNumber: null,
      packTier: "quick-change",
      createdAt: "2026-01-01T00:00:06.000Z",
      aiTailoring: notRequestedAiTailoring(),
    });
    expectCatalogPack(regeneratedQuick.latestRevision, QUICK_KEYS);
    expect(regeneratedQuick.latestRevision.artifacts).toEqual(
      created.latestRevision.artifacts,
    );
    const quickRationale =
      regeneratedQuick.latestRevision.artifacts.find(
        (artifact) => artifact.key === "sizing-rationale",
      )?.markdown ?? "";
    expect(quickRationale).toContain("Tier Recommendation: Quick Change");
    expect(quickRationale).toContain("No Tier Override");
    expect(quickRationale).toContain("Effective Tier: Quick Change");

    // Numbering stays sequential with no gaps and every earlier Revision is byte-identical.
    expect(regeneratedQuick.revisions.map((entry) => entry.number)).toEqual([4, 3, 2, 1]);
    expect(regeneratedQuick.revisions.map((entry) => entry.source)).toEqual([
      "regenerated",
      "regenerated",
      "regenerated",
      "generated",
    ]);
    await expect(workbench.services.getRevision(created.id, 1)).resolves.toEqual(
      created.latestRevision,
    );
    await expect(workbench.services.getRevision(created.id, 2)).resolves.toEqual(
      regeneratedStandard.latestRevision,
    );
    await expect(workbench.services.getRevision(created.id, 3)).resolves.toEqual(
      regeneratedMajor.latestRevision,
    );
    expect(regeneratedQuick.auditTrail.map((event) => event.type)).toEqual([
      "task_created",
      "pack_generated",
      "tier_overridden",
      "pack_generated",
      "tier_overridden",
      "pack_generated",
      "tier_override_cleared",
      "pack_generated",
    ]);
    expect(regeneratedQuick.auditTrail.at(-1)?.details).toEqual({
      revisionNumber: 4,
      packTier: "quick-change",
      source: "regenerated",
      aiOutcome: "not_requested",
    });
  });

  it("regenerates from a Major Implementation Override back to Standard Change after clearing the override", async () => {
    const created = await workbench.services.loadSeedExample("standard-change");
    expectCatalogPack(created.latestRevision, STANDARD_PACK_KEYS);

    const overriddenMajor = await workbench.services.changeTier(created.id, {
      tier: "major-implementation",
      justification: "Regulatory programme needs full governance.",
    });
    expect(overriddenMajor.effectiveTier).toBe("major-implementation");
    expect(overriddenMajor.latestRevision.packTier).toBe("standard-change");
    expect(overriddenMajor.latestRevisionNumber).toBe(1);
    expect(overriddenMajor.packTierMismatch).toBe(true);

    const regeneratedMajor = await workbench.services.regenerate(created.id, {
      aiTailoring: false,
    });
    expect(regeneratedMajor.effectiveTier).toBe("major-implementation");
    expect(regeneratedMajor.tierOverride).toEqual(overriddenMajor.tierOverride);
    expect(regeneratedMajor.packTierMismatch).toBe(false);
    expect(regeneratedMajor.latestRevisionNumber).toBe(2);
    expect(regeneratedMajor.latestRevision).toMatchObject({
      number: 2,
      source: "regenerated",
      baseRevisionNumber: null,
      packTier: "major-implementation",
      createdAt: "2026-01-01T00:00:02.000Z",
      aiTailoring: notRequestedAiTailoring(),
    });
    expectCatalogPack(regeneratedMajor.latestRevision, MAJOR_PACK_KEYS);
    expect(regeneratedMajor.latestRevision.artifacts).toHaveLength(25);

    const cleared = await workbench.services.changeTier(created.id, {
      tier: "standard-change",
    });
    expect(cleared.tierOverride).toBeNull();
    expect(cleared.effectiveTier).toBe("standard-change");
    expect(cleared.latestRevisionNumber).toBe(2);
    expect(cleared.latestRevision).toEqual(regeneratedMajor.latestRevision);
    expect(cleared.packTierMismatch).toBe(true);
    expect(cleared.updatedAt).toBe("2026-01-01T00:00:03.000Z");

    const regeneratedStandard = await workbench.services.regenerate(created.id);
    expect(regeneratedStandard).toMatchObject({
      id: created.id,
      title: created.title,
      rawRequest: created.rawRequest,
      factorScores: created.factorScores,
      totalScore: created.totalScore,
      tierRecommendation: "standard-change",
      tierOverride: null,
      effectiveTier: "standard-change",
      updatedAt: "2026-01-01T00:00:04.000Z",
      latestRevisionNumber: 3,
      packTierMismatch: false,
    });
    expect(regeneratedStandard.latestRevision).toMatchObject({
      number: 3,
      source: "regenerated",
      baseRevisionNumber: null,
      packTier: "standard-change",
      createdAt: "2026-01-01T00:00:04.000Z",
      aiTailoring: notRequestedAiTailoring(),
    });
    expectCatalogPack(regeneratedStandard.latestRevision, STANDARD_PACK_KEYS);
    expect(regeneratedStandard.latestRevision.artifacts).toHaveLength(17);
    const rationale =
      regeneratedStandard.latestRevision.artifacts.find(
        (artifact) => artifact.key === "sizing-rationale",
      )?.markdown ?? "";
    expect(rationale).toContain("Tier Recommendation: Standard Change");
    expect(rationale).toContain("No Tier Override");
    expect(rationale).toContain("Effective Tier: Standard Change");

    // Earlier Revisions stay byte-identical.
    await expect(workbench.services.getRevision(created.id, 1)).resolves.toEqual(
      created.latestRevision,
    );
    await expect(workbench.services.getRevision(created.id, 2)).resolves.toEqual(
      regeneratedMajor.latestRevision,
    );
    expect(regeneratedStandard.revisions.map((entry) => entry.number)).toEqual([3, 2, 1]);
    expect(regeneratedStandard.revisions.map((entry) => entry.source)).toEqual([
      "regenerated",
      "regenerated",
      "generated",
    ]);
  });
});

describe("Regeneration appends after earlier history", () => {
  it("appends a regenerated Revision after edits and a Restore without overwriting or modifying earlier Revisions", async () => {
    const created = await workbench.services.loadSeedExample("standard-change");
    const editedBrief = await workbench.services.editArtifact(created.id, "task-brief", {
      markdown: "# Edited Task Brief\n\n## Notes\n\nRevision 2 body.",
    });
    const editedAdr = await workbench.services.editArtifact(created.id, "adr", {
      markdown: "# Edited ADR\n\n## Decision\n\nRevision 3 body.",
    });
    const restored = await workbench.services.restoreRevision(created.id, 1);
    expect(restored.latestRevisionNumber).toBe(4);
    expect(restored.updatedAt).toBe("2026-01-01T00:00:03.000Z");

    const snapshotsBefore = await Promise.all(
      [1, 2, 3, 4].map((number) => workbench.services.getRevision(created.id, number)),
    );
    const detailBefore = await workbench.services.getTaskDetail(created.id);
    const rowsBefore = rowCounts(workbench.db);

    const regenerated = await workbench.services.regenerate(created.id);

    expect(regenerated.latestRevisionNumber).toBe(5);
    expect(regenerated.updatedAt).toBe("2026-01-01T00:00:04.000Z");
    expect(regenerated.packTierMismatch).toBe(false);
    expect(regenerated.latestRevision).toMatchObject({
      taskId: created.id,
      number: 5,
      source: "regenerated",
      baseRevisionNumber: null,
      packTier: "standard-change",
      createdAt: "2026-01-01T00:00:04.000Z",
      aiTailoring: notRequestedAiTailoring(),
    });
    expectCatalogPack(regenerated.latestRevision, STANDARD_PACK_KEYS);
    // Regeneration rebuilds the Deterministic Pack from the Intake, not from edited content.
    expect(regenerated.latestRevision.artifacts).toEqual(created.latestRevision.artifacts);
    await expect(workbench.services.getRevision(created.id, 1)).resolves.toEqual(
      created.latestRevision,
    );
    await expect(workbench.services.getRevision(created.id, 2)).resolves.toEqual(
      editedBrief.latestRevision,
    );
    await expect(workbench.services.getRevision(created.id, 3)).resolves.toEqual(
      editedAdr.latestRevision,
    );
    await expect(workbench.services.getRevision(created.id, 4)).resolves.toEqual(
      restored.latestRevision,
    );
    for (const [index, number] of [1, 2, 3, 4].entries()) {
      await expect(workbench.services.getRevision(created.id, number)).resolves.toEqual(
        snapshotsBefore[index],
      );
    }

    expect(regenerated.revisions.map((entry) => entry.number)).toEqual([5, 4, 3, 2, 1]);
    expect(regenerated.revisions.map((entry) => entry.source)).toEqual([
      "regenerated",
      "restored",
      "edited",
      "edited",
      "generated",
    ]);
    expect(regenerated.revisions.slice(1)).toEqual(detailBefore.revisions);

    expect(regenerated.auditTrail.map((event) => event.type)).toEqual([
      "task_created",
      "pack_generated",
      "artifact_edited",
      "artifact_edited",
      "revision_restored",
      "pack_generated",
    ]);
    expect(regenerated.auditTrail.slice(0, -1)).toEqual(detailBefore.auditTrail);
    expect(regenerated.auditTrail.at(-1)).toEqual({
      id: (detailBefore.auditTrail.at(-1)?.id ?? 0) + 1,
      taskId: created.id,
      type: "pack_generated",
      timestamp: "2026-01-01T00:00:04.000Z",
      revisionNumber: 5,
      details: {
        revisionNumber: 5,
        packTier: "standard-change",
        source: "regenerated",
        aiOutcome: "not_requested",
      },
    });

    expect(rowCounts(workbench.db)).toEqual({
      tasks: rowsBefore.tasks,
      revisions: rowsBefore.revisions + 1,
      revisionArtifacts: rowsBefore.revisionArtifacts + 17,
      auditEvents: rowsBefore.auditEvents + 1,
    });
  });

  it("writes fresh not_requested AI Tailoring metadata instead of inheriting the current Revision's AI metadata", async () => {
    const created = await workbench.services.loadSeedExample("quick-change");
    const repository = new SqliteTaskRepository(workbench.db);
    const seededAiTailoring: AiTailoringMetadata = {
      requested: true,
      outcome: "partial_fallback",
      model: "architect-large-1",
      tailoredKeys: ["task-brief", "sizing-rationale"],
      fallenBackKeys: ["impact-checklist"],
      message: "2 of 3 Artifacts tailored; 1 fell back to deterministic content.",
    };
    repository.runInTransaction(() => {
      repository.insertRevision(
        {
          id: "seeded-ai-revision-2",
          taskId: created.id,
          number: 2,
          source: "regenerated",
          baseRevisionNumber: null,
          packTier: "quick-change",
          createdAt: "2026-01-01T00:00:00.500Z",
          aiTailoring: seededAiTailoring,
        },
        created.latestRevision.artifacts,
      );
      repository.touchTaskUpdatedAt(created.id, "2026-01-01T00:00:00.500Z");
    });
    const withAi = await workbench.services.getTaskDetail(created.id);
    expect(withAi.latestRevision.aiTailoring).toEqual(seededAiTailoring);
    const rowsBefore = rowCounts(workbench.db);

    const regenerated = await workbench.services.regenerate(created.id);

    expect(regenerated.latestRevisionNumber).toBe(3);
    expect(regenerated.latestRevision).toMatchObject({
      number: 3,
      source: "regenerated",
      baseRevisionNumber: null,
      packTier: "quick-change",
      createdAt: "2026-01-01T00:00:01.000Z",
      aiTailoring: notRequestedAiTailoring(),
    });
    expect(regenerated.latestRevision.aiTailoring.requested).toBe(false);
    expect(regenerated.latestRevision.aiTailoring.outcome).toBe("not_requested");
    await expect(workbench.services.getRevision(created.id, 2)).resolves.toEqual(
      withAi.latestRevision,
    );
    expect(regenerated.auditTrail.at(-1)?.details).toEqual({
      revisionNumber: 3,
      packTier: "quick-change",
      source: "regenerated",
      aiOutcome: "not_requested",
    });
    expect(rowCounts(workbench.db)).toEqual({
      tasks: rowsBefore.tasks,
      revisions: rowsBefore.revisions + 1,
      revisionArtifacts: rowsBefore.revisionArtifacts + 8,
      auditEvents: rowsBefore.auditEvents + 1,
    });
  });
});

describe("Regeneration guards, validation, and numbering", () => {
  it("returns 409 AI_UNAVAILABLE for aiTailoring: true, writing nothing and consuming no clock tick or ID", async () => {
    const created = await workbench.services.loadSeedExample("quick-change");
    expect(created.id).toBe("regen-1");
    const rowsBefore = rowCounts(workbench.db);
    const detailBefore = await workbench.services.getTaskDetail(created.id);

    const error = await expectApiError(
      workbench.services.regenerate(created.id, { aiTailoring: true }),
      { status: 409, code: "AI_UNAVAILABLE" },
    );
    expect(error.fields).toBeUndefined();
    expect(error.message.length).toBeGreaterThan(0);

    expect(rowCounts(workbench.db)).toEqual(rowsBefore);
    await expect(workbench.services.getTaskDetail(created.id)).resolves.toEqual(detailBefore);
    await expect(workbench.services.getRevision(created.id, 1)).resolves.toEqual(
      created.latestRevision,
    );

    // The rejected call consumed neither clock time nor an ID: the next real
    // creation gets the next tick and the next ID, and Regeneration follows it.
    const other = await workbench.services.createTask({
      title: "Task created after rejected Regeneration",
      rawRequest: "A valid request to prove ID and clock sequencing.",
      factorScores: {
        blastRadius: 0,
        reversibility: 0,
        dataContractImpact: 1,
        nfrSecurityCompliance: 0,
        uncertaintyNovelty: 0,
        dependencyCoordination: 1,
        investmentStrategicImpact: 0,
      },
    });
    expect(other.id).toBe("regen-3");
    expect(other.createdAt).toBe("2026-01-01T00:00:01.000Z");

    const regenerated = await workbench.services.regenerate(created.id);
    expect(regenerated.latestRevisionNumber).toBe(2);
    expect(regenerated.latestRevision.createdAt).toBe("2026-01-01T00:00:02.000Z");
    expect(regenerated.updatedAt).toBe("2026-01-01T00:00:02.000Z");
  });

  it("validates the request body strictly, checks Task existence before the AI guard, and accepts absent/null/false aiTailoring as deterministic", async () => {
    const created = await workbench.services.loadSeedExample("quick-change");
    const detailBefore = await workbench.services.getTaskDetail(created.id);
    const rowsBefore = rowCounts(workbench.db);

    const invalidCases: Array<{ name: string; body: unknown; fields: string[] }> = [
      { name: "non-boolean string", body: { aiTailoring: "true" }, fields: ["aiTailoring"] },
      { name: "non-boolean number", body: { aiTailoring: 1 }, fields: ["aiTailoring"] },
      { name: "non-boolean array", body: { aiTailoring: [] }, fields: ["aiTailoring"] },
      { name: "non-boolean object", body: { aiTailoring: { value: true } }, fields: ["aiTailoring"] },
      { name: "unknown field", body: { extra: true }, fields: ["extra"] },
      { name: "unknown field with valid aiTailoring", body: { aiTailoring: false, extra: "x" }, fields: ["extra"] },
      {
        name: "aggregated failures",
        body: { aiTailoring: "yes", extra: 1 },
        fields: ["aiTailoring", "extra"],
      },
      {
        name: "AI request with an invalid body is still a 400",
        body: { aiTailoring: true, extra: "x" },
        fields: ["extra"],
      },
    ];

    for (const testCase of invalidCases) {
      const error = await expectApiError(workbench.services.regenerate(created.id, testCase.body), {
        status: 400,
        code: "VALIDATION_ERROR",
      });
      expect(Object.keys(error.fields ?? {}).sort(), testCase.name).toEqual(
        [...testCase.fields].sort(),
      );
      for (const field of testCase.fields) {
        expect(error.fields?.[field], `${testCase.name} → ${field}`).toBeTruthy();
      }
    }

    for (const body of [null, [], "regenerate", 42, true]) {
      const error = await expectApiError(workbench.services.regenerate(created.id, body), {
        status: 400,
        code: "VALIDATION_ERROR",
      });
      expect(Object.keys(error.fields ?? {})).toEqual(["body"]);
    }

    // Body validation runs before Task lookup; Task lookup runs before the AI guard.
    await expectApiError(workbench.services.regenerate("missing-task", { aiTailoring: "yes" }), {
      status: 400,
      code: "VALIDATION_ERROR",
    });
    for (const body of [{}, { aiTailoring: false }, { aiTailoring: true }, { aiTailoring: null }]) {
      const error = await expectApiError(workbench.services.regenerate("missing-task", body), {
        status: 404,
        code: "NOT_FOUND",
      });
      expect(error.fields).toBeUndefined();
    }

    // None of the rejected calls consumed a clock tick or wrote anything.
    expect(rowCounts(workbench.db)).toEqual(rowsBefore);
    await expect(workbench.services.getTaskDetail(created.id)).resolves.toEqual(detailBefore);

    // Absent body, explicit undefined, false, null, and null-valued field all
    // default to deterministic Regeneration with sequential Revision numbers.
    await workbench.services.regenerate(created.id);
    await workbench.services.regenerate(created.id, undefined);
    await workbench.services.regenerate(created.id, {});
    await workbench.services.regenerate(created.id, { aiTailoring: false });
    await workbench.services.regenerate(created.id, { aiTailoring: null });
    const detail = await workbench.services.regenerate(created.id, { aiTailoring: undefined });

    expect(detail.latestRevisionNumber).toBe(7);
    expect(detail.revisions.map((entry) => entry.number)).toEqual([7, 6, 5, 4, 3, 2, 1]);
    expect(detail.revisions.every((entry) => entry.source === "regenerated" || entry.source === "generated")).toBe(true);
    expect(detail.latestRevision.createdAt).toBe("2026-01-01T00:00:06.000Z");
    expect(detail.updatedAt).toBe("2026-01-01T00:00:06.000Z");
    for (const revision of detail.revisions) {
      expect(revision.packTier).toBe("quick-change");
      expect(revision.aiTailoring).toEqual(notRequestedAiTailoring());
    }
    expect(detail.revisions.slice(0, -1).map((entry) => entry.source)).toEqual([
      "regenerated",
      "regenerated",
      "regenerated",
      "regenerated",
      "regenerated",
      "regenerated",
    ]);
    expect(detail.revisions.at(-1)).toMatchObject({ number: 1, source: "generated" });
    await expect(workbench.services.getRevision(created.id, 1)).resolves.toEqual(
      created.latestRevision,
    );
  });
});
