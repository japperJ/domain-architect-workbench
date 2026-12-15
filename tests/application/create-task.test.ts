import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { ApiError } from "@/application/errors";
import { ARTIFACT_CATALOG, getArtifactDefinition } from "@/domain/artifacts/catalog";
import { validateStructure } from "@/domain/artifacts/structure";
import { SCORING_FACTORS, type FactorScores } from "@/domain/scoring";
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

export const CATALOG_KEYS = [...CORE_KEYS, ...STANDARD_KEYS, ...MAJOR_KEYS];

/** Builds FactorScores in canonical factor order from seven ratings. */
function factorScores(values: readonly number[]): FactorScores {
  return Object.fromEntries(
    SCORING_FACTORS.map((factor, index) => [factor.key, values[index]]),
  ) as FactorScores;
}

// Total 2 → Quick Change.
const QUICK_SCORES = factorScores([1, 0, 1, 0, 0, 0, 0]);
// Total 5 → Quick Change (upper boundary).
const QUICK_BOUNDARY_SCORES = factorScores([1, 1, 1, 1, 1, 0, 0]);
// Total 6 → Standard Change (lower boundary).
const STANDARD_LOWER_SCORES = factorScores([1, 1, 1, 1, 1, 1, 0]);
// Total 12 → Standard Change (upper boundary).
const STANDARD_UPPER_SCORES = factorScores([2, 2, 2, 2, 2, 1, 1]);
// Total 13 → Major Implementation (lower boundary).
const MAJOR_LOWER_SCORES = factorScores([2, 2, 2, 2, 2, 2, 1]);
// Total 21 → Major Implementation (upper boundary).
const MAJOR_UPPER_SCORES = factorScores([3, 3, 3, 3, 3, 3, 3]);

function validBody(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    title: "Add delivery window to order confirmation",
    rawRequest: "Please include the selected delivery window in the confirmation email.",
    factorScores: { ...QUICK_SCORES },
    ...overrides,
  };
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

describe("creating a Task with a deterministic Revision 1", () => {
  it("creates a Quick Change Task from a complete Intake with normalized fields, eight Core Artifacts, and the expected Audit Trail", async () => {
    const detail = await workbench.services.createTask({
      title: "  Add delivery window to order confirmation  ",
      rawRequest: "  Please include the selected delivery window.\n\nThanks, Operations  ",
      desiredOutcome: "  Customers see the delivery window in their confirmation email.  ",
      requester: "  Operations Team  ",
      affectedSystems: ["  Checkout API ", "", "  Notification Service  ", "   "],
      constraints: "  Must ship before the holiday peak.  ",
      factorScores: { ...QUICK_SCORES },
    });

    expect(detail.id).toBe("task-1");
    expect(detail.title).toBe("Add delivery window to order confirmation");
    expect(detail.rawRequest).toBe(
      "Please include the selected delivery window.\n\nThanks, Operations",
    );
    expect(detail.desiredOutcome).toBe("Customers see the delivery window in their confirmation email.");
    expect(detail.requester).toBe("Operations Team");
    expect(detail.affectedSystems).toEqual(["Checkout API", "Notification Service"]);
    expect(detail.constraints).toBe("Must ship before the holiday peak.");
    expect(detail.factorScores).toEqual(QUICK_SCORES);
    expect(detail.totalScore).toBe(2);
    expect(detail.tierRecommendation).toBe("quick-change");
    expect(detail.tierOverride).toBeNull();
    expect(detail.effectiveTier).toBe("quick-change");
    expect(detail.createdAt).toBe("2026-01-01T00:00:00.000Z");
    expect(detail.updatedAt).toBe("2026-01-01T00:00:00.000Z");
    expect(detail.latestRevisionNumber).toBe(1);
    expect(detail.packTierMismatch).toBe(false);

    const revision = detail.latestRevision;
    expect(revision).toMatchObject({
      taskId: "task-1",
      number: 1,
      source: "generated",
      baseRevisionNumber: null,
      packTier: "quick-change",
      createdAt: "2026-01-01T00:00:00.000Z",
      aiTailoring: {
        requested: false,
        outcome: "not_requested",
        model: null,
        tailoredKeys: [],
        fallenBackKeys: [],
        message: null,
      },
    });

    expect(revision.artifacts).toHaveLength(8);
    expect(revision.artifacts.map((artifact) => artifact.key)).toEqual(CORE_KEYS);
    expect(revision.artifacts.map((artifact) => artifact.position)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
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

    expect(detail.revisions).toEqual([
      {
        number: 1,
        source: "generated",
        baseRevisionNumber: null,
        packTier: "quick-change",
        createdAt: "2026-01-01T00:00:00.000Z",
        aiTailoring: revision.aiTailoring,
      },
    ]);

    expect(detail.auditTrail).toHaveLength(2);
    expect(detail.auditTrail.map((event) => event.type)).toEqual(["task_created", "pack_generated"]);
    for (const event of detail.auditTrail) {
      expect(event.taskId).toBe("task-1");
      expect(event.timestamp).toBe("2026-01-01T00:00:00.000Z");
      expect(event.revisionNumber).toBe(1);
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

    expect(rowCounts(workbench.db)).toEqual({
      tasks: 1,
      revisions: 1,
      revisionArtifacts: 8,
      auditEvents: 2,
    });
  });

  it("accepts only Title and Raw Request plus the seven factor ratings, leaving optional Intake fields empty", async () => {
    const detail = await workbench.services.createTask(validBody());

    expect(detail.title).toBe("Add delivery window to order confirmation");
    expect(detail.desiredOutcome).toBeNull();
    expect(detail.requester).toBeNull();
    expect(detail.affectedSystems).toEqual([]);
    expect(detail.constraints).toBeNull();
    expect(detail.latestRevision.artifacts).toHaveLength(8);
    const taskBrief = detail.latestRevision.artifacts.find((artifact) => artifact.key === "task-brief");
    expect(taskBrief?.markdown).toMatch(/To confirm:/i);
  });

  it("treats absent optional fields, explicit nulls, and whitespace-only optional text as empty", async () => {
    const detail = await workbench.services.createTask({
      title: "Whitespace optionals",
      rawRequest: "Raw request body.",
      desiredOutcome: "   ",
      requester: "\n\t",
      affectedSystems: null,
      constraints: "",
      factorScores: { ...QUICK_SCORES },
      override: null,
    });

    expect(detail.desiredOutcome).toBeNull();
    expect(detail.requester).toBeNull();
    expect(detail.affectedSystems).toEqual([]);
    expect(detail.constraints).toBeNull();
  });

  const tierCases = [
    {
      name: "Quick Change at the 0–5 boundary",
      scores: QUICK_BOUNDARY_SCORES,
      total: 5,
      tier: "quick-change",
      keys: CORE_KEYS,
      band: "0–5 → Quick Change",
    },
    {
      name: "Standard Change at the 6–12 lower boundary",
      scores: STANDARD_LOWER_SCORES,
      total: 6,
      tier: "standard-change",
      keys: [...CORE_KEYS, ...STANDARD_KEYS],
      band: "6–12 → Standard Change",
    },
    {
      name: "Standard Change at the 6–12 upper boundary",
      scores: STANDARD_UPPER_SCORES,
      total: 12,
      tier: "standard-change",
      keys: [...CORE_KEYS, ...STANDARD_KEYS],
      band: "6–12 → Standard Change",
    },
    {
      name: "Major Implementation at the 13–21 lower boundary",
      scores: MAJOR_LOWER_SCORES,
      total: 13,
      tier: "major-implementation",
      keys: CATALOG_KEYS,
      band: "13–21 → Major Implementation",
    },
    {
      name: "Major Implementation with all factors at 3",
      scores: MAJOR_UPPER_SCORES,
      total: 21,
      tier: "major-implementation",
      keys: CATALOG_KEYS,
      band: "13–21 → Major Implementation",
    },
  ] as const;

  for (const testCase of tierCases) {
    it(`creates a ${testCase.name} Task with ${testCase.keys.length} Artifacts in Artifact Catalog order and Sizing Rationale reflecting the scores`, async () => {
      const detail = await workbench.services.createTask(
        validBody({ title: testCase.name, factorScores: { ...testCase.scores } }),
      );

      expect(detail.totalScore).toBe(testCase.total);
      expect(detail.tierRecommendation).toBe(testCase.tier);
      expect(detail.tierOverride).toBeNull();
      expect(detail.effectiveTier).toBe(testCase.tier);
      expect(detail.latestRevision.packTier).toBe(testCase.tier);
      expect(detail.latestRevision.artifacts).toHaveLength(testCase.keys.length);
      expect(detail.latestRevision.artifacts.map((artifact) => artifact.key)).toEqual(testCase.keys);
      for (const [index, snapshot] of detail.latestRevision.artifacts.entries()) {
        const catalogEntry = ARTIFACT_CATALOG[index];
        expect(snapshot.position).toBe(index + 1);
        expect(snapshot.position).toBe(catalogEntry.position);
        expect(snapshot.title).toBe(catalogEntry.title);
        expect(snapshot.group).toBe(catalogEntry.group);
        const definition = getArtifactDefinition(snapshot.key);
        expect(definition).toBeDefined();
        if (definition) {
          expect(validateStructure(snapshot.markdown, definition).ok, snapshot.key).toBe(true);
        }
      }
      expect(rowCounts(workbench.db)).toEqual({
        tasks: 1,
        revisions: 1,
        revisionArtifacts: testCase.keys.length,
        auditEvents: 2,
      });

      const sizingRationale = detail.latestRevision.artifacts.find(
        (artifact) => artifact.key === "sizing-rationale",
      );
      expect(sizingRationale).toBeDefined();
      const markdown = sizingRationale?.markdown ?? "";
      for (const factor of SCORING_FACTORS) {
        const rating = testCase.scores[factor.key];
        expect(markdown).toContain(`| ${factor.label} | ${rating} / 3 | ${factor.anchors[rating]} |`);
      }
      expect(markdown).toContain(`Total score: ${testCase.total} / 21`);
      expect(markdown).toContain(`Threshold band: ${testCase.band}`);
      expect(markdown).toContain(`Tier Recommendation: ${ARTIFACT_TIER_LABEL[testCase.tier]}`);
      expect(markdown).toContain("No Tier Override");
      expect(markdown).toContain("Scoring is deterministic and never uses AI.");
    });
  }

  it("produces byte-identical Deterministic Pack Markdown for the same Intake across separate Tasks", async () => {
    const body = validBody({
      desiredOutcome: " ",
      factorScores: { ...STANDARD_LOWER_SCORES },
    });
    const first = await workbench.services.createTask(body);
    const second = await workbench.services.createTask(body);

    expect(second.id).not.toBe(first.id);
    expect(second.latestRevision.artifacts).toEqual(first.latestRevision.artifacts);
    expect(second.latestRevision.artifacts).toHaveLength(17);
    for (const artifact of first.latestRevision.artifacts) {
      expect(artifact.markdown).not.toMatch(/\bRevision\s+\d+\b/i);
      expect(artifact.markdown).not.toContain("task-1");
      expect(artifact.markdown).not.toContain("task-2");
      expect(artifact.markdown).not.toContain("2026-01-01");
    }
  });
});

const ARTIFACT_TIER_LABEL: Record<string, string> = {
  "quick-change": "Quick Change",
  "standard-change": "Standard Change",
  "major-implementation": "Major Implementation",
};

const ZERO_ROWS = { tasks: 0, revisions: 0, revisionArtifacts: 0, auditEvents: 0 };

describe("createTask validation", () => {
  const invalidCases: Array<{
    name: string;
    body: (valid: Record<string, unknown>) => unknown;
    expectedFields: string[];
  }> = [
    {
      name: "missing title",
      body: (valid) => {
        delete valid.title;
        return valid;
      },
      expectedFields: ["title"],
    },
    {
      name: "blank title",
      body: (valid) => ({ ...valid, title: "   \n\t  " }),
      expectedFields: ["title"],
    },
    {
      name: "non-string title",
      body: (valid) => ({ ...valid, title: 42 }),
      expectedFields: ["title"],
    },
    {
      name: "missing Raw Request",
      body: (valid) => {
        delete valid.rawRequest;
        return valid;
      },
      expectedFields: ["rawRequest"],
    },
    {
      name: "blank Raw Request",
      body: (valid) => ({ ...valid, rawRequest: "  \n  " }),
      expectedFields: ["rawRequest"],
    },
    {
      name: "non-string Raw Request",
      body: (valid) => ({ ...valid, rawRequest: ["line"] }),
      expectedFields: ["rawRequest"],
    },
    {
      name: "missing factorScores object",
      body: (valid) => {
        delete valid.factorScores;
        return valid;
      },
      expectedFields: ["factorScores"],
    },
    {
      name: "factorScores is not an object",
      body: (valid) => ({ ...valid, factorScores: [1, 2, 3] }),
      expectedFields: ["factorScores"],
    },
    {
      name: "missing individual Scoring Factors",
      body: (valid) => {
        const scores = { ...QUICK_SCORES } as Record<string, unknown>;
        delete scores.blastRadius;
        delete scores.investmentStrategicImpact;
        return { ...valid, factorScores: scores };
      },
      expectedFields: ["factorScores.blastRadius", "factorScores.investmentStrategicImpact"],
    },
    {
      name: "non-integer, out-of-range, and non-numeric ratings",
      body: (valid) => ({
        ...valid,
        factorScores: {
          ...QUICK_SCORES,
          reversibility: 1.5,
          dataContractImpact: 4,
          uncertaintyNovelty: -1,
          dependencyCoordination: "2",
          blastRadius: 2.0000001,
        },
      }),
      expectedFields: [
        "factorScores.blastRadius",
        "factorScores.dataContractImpact",
        "factorScores.dependencyCoordination",
        "factorScores.reversibility",
        "factorScores.uncertaintyNovelty",
      ],
    },
    {
      name: "unknown Scoring Factor key",
      body: (valid) => ({
        ...valid,
        factorScores: { ...QUICK_SCORES, teamSize: 2 },
      }),
      expectedFields: ["factorScores.teamSize"],
    },
    {
      name: "non-string optional text fields",
      body: (valid) => ({
        ...valid,
        desiredOutcome: 7,
        requester: ["Team"],
        constraints: { note: "none" },
      }),
      expectedFields: ["desiredOutcome", "requester", "constraints"],
    },
    {
      name: "affectedSystems is not an array",
      body: (valid) => ({ ...valid, affectedSystems: "Checkout API" }),
      expectedFields: ["affectedSystems"],
    },
    {
      name: "affectedSystems contains a non-string entry",
      body: (valid) => ({ ...valid, affectedSystems: ["Checkout API", 42] }),
      expectedFields: ["affectedSystems"],
    },
    {
      name: "unknown top-level field",
      body: (valid) => ({ ...valid, priority: "high" }),
      expectedFields: ["priority"],
    },
    {
      name: "aiTailoring is not a boolean",
      body: (valid) => ({ ...valid, aiTailoring: "yes" }),
      expectedFields: ["aiTailoring"],
    },
    {
      name: "Tier Override selects the Tier Recommendation",
      body: (valid) => ({
        ...valid,
        factorScores: { ...STANDARD_LOWER_SCORES },
        override: { tier: "standard-change", justification: "Same Tier." },
      }),
      expectedFields: ["override.tier"],
    },
    {
      name: "Tier Override has a whitespace-only justification",
      body: (valid) => ({
        ...valid,
        override: { tier: "standard-change", justification: "   \n\t " },
      }),
      expectedFields: ["override.justification"],
    },
    {
      name: "Tier Override is missing a justification and has an unknown Tier",
      body: (valid) => ({
        ...valid,
        override: { tier: "enterprise", justification: "" },
      }),
      expectedFields: ["override.tier", "override.justification"],
    },
    {
      name: "Tier Override is not an object and has an unknown key",
      body: (valid) => ({ ...valid, override: "standard-change" }),
      expectedFields: ["override"],
    },
    {
      name: "Tier Override contains an unknown field",
      body: (valid) => ({
        ...valid,
        override: { tier: "standard-change", justification: "Cross-team.", reason: "extra" },
      }),
      expectedFields: ["override.reason"],
    },
  ];

  for (const testCase of invalidCases) {
    it(`returns 400 VALIDATION_ERROR for ${testCase.name} and writes nothing`, async () => {
      const error = await expectApiError(
        workbench.services.createTask(testCase.body(validBody())),
        { status: 400, code: "VALIDATION_ERROR" },
      );
      expect(error.fields).toBeDefined();
      expect(Object.keys(error.fields ?? {}).sort()).toEqual([...testCase.expectedFields].sort());
      for (const field of testCase.expectedFields) {
        expect(error.fields?.[field], field).toBeTruthy();
      }
      expect(rowCounts(workbench.db)).toEqual(ZERO_ROWS);
      await expect(workbench.services.listTasks()).resolves.toEqual([]);
    });
  }

  it("rejects non-object request bodies with a 400 body field error and writes nothing", async () => {
    for (const body of [null, [], "a Task", 42, true]) {
      const error = await expectApiError(workbench.services.createTask(body), {
        status: 400,
        code: "VALIDATION_ERROR",
      });
      expect(Object.keys(error.fields ?? {})).toEqual(["body"]);
    }
    expect(rowCounts(workbench.db)).toEqual(ZERO_ROWS);
  });

  it("aggregates every field failure into one 400 response", async () => {
    const error = await expectApiError(
      workbench.services.createTask({
        title: "   ",
        rawRequest: "",
        requester: 9,
        affectedSystems: [1],
        factorScores: {
          ...QUICK_SCORES,
          reversibility: 4,
          unknown: 1,
        },
        aiTailoring: "true",
        extra: "nope",
      }),
      { status: 400, code: "VALIDATION_ERROR" },
    );

    expect(Object.keys(error.fields ?? {}).sort()).toEqual(
      [
        "extra",
        "title",
        "rawRequest",
        "requester",
        "affectedSystems",
        "factorScores.reversibility",
        "factorScores.unknown",
        "aiTailoring",
      ].sort(),
    );
    expect(rowCounts(workbench.db)).toEqual(ZERO_ROWS);
  });

  it("aggregates request-field and Tier Override failures when the Scoring Factors are valid", async () => {
    const error = await expectApiError(
      workbench.services.createTask({
        rawRequest: "A valid Raw Request.",
        factorScores: { ...STANDARD_LOWER_SCORES },
        override: { tier: "standard-change", justification: " \n " },
      }),
      { status: 400, code: "VALIDATION_ERROR" },
    );

    expect(Object.keys(error.fields ?? {}).sort()).toEqual(
      ["override.justification", "override.tier", "title"].sort(),
    );
    expect(rowCounts(workbench.db)).toEqual(ZERO_ROWS);
  });

  it("does not consume IDs or clock time for invalid requests", async () => {
    await expectApiError(workbench.services.createTask({ title: "Missing everything else" }), {
      status: 400,
      code: "VALIDATION_ERROR",
    });
    const detail = await workbench.services.createTask(validBody());
    expect(detail.id).toBe("task-1");
    expect(detail.createdAt).toBe("2026-01-01T00:00:00.000Z");
  });
});

describe("Tier Override at Task creation", () => {
  it("records an upward Tier Override in task_created, generates the override Tier's Output Pack, and reflects it in Sizing Rationale", async () => {
    const justification = "  Regulatory programme spans three quarters and needs full governance.  ";
    const detail = await workbench.services.createTask(
      validBody({
        factorScores: { ...STANDARD_LOWER_SCORES },
        override: { tier: "major-implementation", justification },
      }),
    );

    expect(detail.totalScore).toBe(6);
    expect(detail.tierRecommendation).toBe("standard-change");
    expect(detail.tierOverride).toEqual({
      tier: "major-implementation",
      justification: "Regulatory programme spans three quarters and needs full governance.",
      decidedAt: "2026-01-01T00:00:00.000Z",
    });
    expect(detail.effectiveTier).toBe("major-implementation");
    expect(detail.packTierMismatch).toBe(false);
    expect(detail.latestRevision.packTier).toBe("major-implementation");
    expect(detail.latestRevision.artifacts).toHaveLength(25);
    expect(detail.latestRevision.artifacts.map((artifact) => artifact.key)).toEqual(CATALOG_KEYS);
    expect(detail.revisions).toHaveLength(1);
    expect(detail.revisions[0].packTier).toBe("major-implementation");

    expect(detail.auditTrail.map((event) => event.type)).toEqual(["task_created", "pack_generated"]);
    expect(detail.auditTrail[0].details).toEqual({
      revisionNumber: 1,
      effectiveTier: "major-implementation",
      tierRecommendation: "standard-change",
      totalScore: 6,
      override: {
        tier: "major-implementation",
        justification: "Regulatory programme spans three quarters and needs full governance.",
      },
    });
    expect(detail.auditTrail[1].details).toEqual({
      revisionNumber: 1,
      packTier: "major-implementation",
      source: "generated",
      aiOutcome: "not_requested",
    });
    expect(rowCounts(workbench.db)).toEqual({
      tasks: 1,
      revisions: 1,
      revisionArtifacts: 25,
      auditEvents: 2,
    });

    const sizingRationale =
      detail.latestRevision.artifacts.find((artifact) => artifact.key === "sizing-rationale")
        ?.markdown ?? "";
    expect(sizingRationale).toContain("| Blast Radius | 1 / 3 | Multiple components, one team |");
    expect(sizingRationale).toContain("Total score: 6 / 21");
    expect(sizingRationale).toContain("Threshold band: 6–12 → Standard Change");
    expect(sizingRationale).toContain("Tier Recommendation: Standard Change");
    expect(sizingRationale).toContain("- Tier Override: Major Implementation");
    expect(sizingRationale).toContain(
      "- Justification: Regulatory programme spans three quarters and needs full governance.",
    );
    expect(sizingRationale).toContain("Effective Tier: Major Implementation");
    expect(sizingRationale).not.toContain("No Tier Override");
    expect(sizingRationale).not.toContain("2026-01-01");
  });

  it("supports a downward Tier Override and generates the smaller Output Pack", async () => {
    const detail = await workbench.services.createTask(
      validBody({
        factorScores: { ...MAJOR_LOWER_SCORES },
        override: { tier: "quick-change", justification: "Reversible configuration-only change after review." },
      }),
    );

    expect(detail.totalScore).toBe(13);
    expect(detail.tierRecommendation).toBe("major-implementation");
    expect(detail.effectiveTier).toBe("quick-change");
    expect(detail.latestRevision.packTier).toBe("quick-change");
    expect(detail.latestRevision.artifacts.map((artifact) => artifact.key)).toEqual(CORE_KEYS);
    expect(detail.auditTrail[0].details).toMatchObject({
      effectiveTier: "quick-change",
      tierRecommendation: "major-implementation",
      totalScore: 13,
      override: {
        tier: "quick-change",
        justification: "Reversible configuration-only change after review.",
      },
    });
    const sizingRationale =
      detail.latestRevision.artifacts.find((artifact) => artifact.key === "sizing-rationale")
        ?.markdown ?? "";
    expect(sizingRationale).toContain("Total score: 13 / 21");
    expect(sizingRationale).toContain("Threshold band: 13–21 → Major Implementation");
    expect(sizingRationale).toContain("Tier Recommendation: Major Implementation");
    expect(sizingRationale).toContain("- Tier Override: Quick Change");
    expect(sizingRationale).toContain(
      "- Justification: Reversible configuration-only change after review.",
    );
  });

  it("treats an omitted override and aiTailoring false as a deterministic Generation with no override", async () => {
    const detail = await workbench.services.createTask(
      validBody({ aiTailoring: false, override: null }),
    );

    expect(detail.tierOverride).toBeNull();
    expect(detail.effectiveTier).toBe("quick-change");
    expect(detail.latestRevision.aiTailoring.outcome).toBe("not_requested");
    expect(detail.auditTrail[0].details).toMatchObject({ override: null });
    expect(detail.auditTrail[1].details).toMatchObject({ aiOutcome: "not_requested" });
  });
});

describe("AI Tailoring availability guard on creation", () => {
  it("returns 409 AI_UNAVAILABLE when aiTailoring is true and the AI Provider is unavailable, writing nothing", async () => {
    const error = await expectApiError(
      workbench.services.createTask(validBody({ aiTailoring: true })),
      { status: 409, code: "AI_UNAVAILABLE" },
    );
    expect(error.fields).toBeUndefined();
    expect(rowCounts(workbench.db)).toEqual(ZERO_ROWS);
    await expect(workbench.services.listTasks()).resolves.toEqual([]);
  });

  it("validates the request before the AI availability guard, returning 400 for an invalid body with aiTailoring true", async () => {
    const error = await expectApiError(
      workbench.services.createTask(validBody({ title: " ", aiTailoring: true })),
      { status: 400, code: "VALIDATION_ERROR" },
    );
    expect(Object.keys(error.fields ?? {})).toEqual(["title"]);
    expect(rowCounts(workbench.db)).toEqual(ZERO_ROWS);
  });

  it("returns 409 AI_UNAVAILABLE for an override request with aiTailoring true without writing an override or Task", async () => {
    await expectApiError(
      workbench.services.createTask(
        validBody({
          override: { tier: "standard-change", justification: "Cross-team contract." },
          aiTailoring: true,
        }),
      ),
      { status: 409, code: "AI_UNAVAILABLE" },
    );
    expect(rowCounts(workbench.db)).toEqual(ZERO_ROWS);
  });
});

describe("Task listing with created Tasks", () => {
  it("lists Tasks ordered by updatedAt descending across creation and Seed Example loads", async () => {
    const seed = await workbench.services.loadSeedExample("quick-change");
    const first = await workbench.services.createTask(
      validBody({ title: "First created Task", factorScores: { ...QUICK_SCORES } }),
    );
    const second = await workbench.services.createTask(
      validBody({
        title: "Second created Task with override",
        factorScores: { ...STANDARD_LOWER_SCORES },
        override: { tier: "major-implementation", justification: "Strategic platform bet." },
      }),
    );

    const tasks = await workbench.services.listTasks();
    expect(tasks.map((task) => task.id)).toEqual([second.id, first.id, seed.id]);
    expect(tasks[0]).toEqual({
      id: second.id,
      title: "Second created Task with override",
      effectiveTier: "major-implementation",
      tierRecommendation: "standard-change",
      hasOverride: true,
      latestRevisionNumber: 1,
      packTier: "major-implementation",
      updatedAt: second.updatedAt,
    });
    expect(tasks[1]).toEqual({
      id: first.id,
      title: "First created Task",
      effectiveTier: "quick-change",
      tierRecommendation: "quick-change",
      hasOverride: false,
      latestRevisionNumber: 1,
      packTier: "quick-change",
      updatedAt: first.updatedAt,
    });
    const updatedAt = tasks.map((task) => task.updatedAt);
    expect([...updatedAt].sort().reverse()).toEqual(updatedAt);
  });

  it("breaks updatedAt ties deterministically with the most recently inserted Task first", async () => {
    workbench.close();
    workbench = openTestWorkbench(temp.dbPath, {
      clock: { now: () => "2026-03-01T12:00:00.000Z" },
      idSource: sequenceIds("tie"),
    });

    const first = await workbench.services.createTask(validBody({ title: "First at same time" }));
    const second = await workbench.services.createTask(validBody({ title: "Second at same time" }));
    const third = await workbench.services.loadSeedExample("standard-change");

    const tasks = await workbench.services.listTasks();
    expect(tasks.map((task) => task.id)).toEqual([third.id, second.id, first.id]);
    expect(new Set(tasks.map((task) => task.updatedAt))).toEqual(new Set(["2026-03-01T12:00:00.000Z"]));
  });
});

