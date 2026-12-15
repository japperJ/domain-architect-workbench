import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { createOpenAiClient } from "@/ai/openai-client";
import { ApiError } from "@/application/errors";
import type { AiConfig } from "@/application/ports";
import { ARTIFACT_CATALOG, getArtifactDefinition } from "@/domain/artifacts/catalog";
import { validateStructure } from "@/domain/artifacts/structure";
import { SCORING_FACTORS, type FactorScores } from "@/domain/scoring";
import { notRequestedAiTailoring, type RevisionDetail } from "@/domain/types";
import {
  chatCompletionBody,
  startFakeAiServer,
  type FakeAiHandler,
  type FakeAiRequest,
  type FakeAiServer,
} from "../support/fake-ai-server";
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

const TEST_MODEL = "architect-creation-model";
const TEST_API_KEY = "test-creation-secret-key";
const MARKDOWN_OPEN = "<deterministic_artifact_markdown>";
const MARKDOWN_CLOSE = "</deterministic_artifact_markdown>";

function factorScores(values: readonly number[]): FactorScores {
  return Object.fromEntries(
    SCORING_FACTORS.map((factor, index) => [factor.key, values[index]]),
  ) as FactorScores;
}

// Total 2 → Quick Change.
const QUICK_SCORES = factorScores([1, 0, 1, 0, 0, 0, 0]);
// Total 6 → Standard Change.
const STANDARD_LOWER_SCORES = factorScores([1, 1, 1, 1, 1, 1, 0]);

function validBody(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    title: "Add delivery window to order confirmation",
    rawRequest: "Please include the selected delivery window in the confirmation email.",
    factorScores: { ...QUICK_SCORES },
    ...overrides,
  };
}

function chatRequest(request: FakeAiRequest): {
  model: string;
  messages: Array<{ role: string; content: string }>;
} {
  return request.body as {
    model: string;
    messages: Array<{ role: string; content: string }>;
  };
}

function userContent(request: FakeAiRequest): string {
  return chatRequest(request).messages.find((message) => message.role === "user")?.content ?? "";
}

function artifactKeyFromPrompt(content: string): string {
  const match = /^Artifact key: ([a-z0-9-]+)$/m.exec(content);
  return match?.[1] ?? "unknown-artifact";
}

function deterministicMarkdownFromPrompt(content: string): string {
  const start = content.indexOf(MARKDOWN_OPEN);
  const end = content.indexOf(MARKDOWN_CLOSE);
  if (start === -1 || end === -1) {
    throw new Error("Prompt did not delimit the deterministic Artifact Markdown.");
  }
  return content.slice(start + MARKDOWN_OPEN.length, end).trim();
}

function enrichValidMarkdown(markdown: string, key: string): string {
  const lines = markdown.trimEnd().split(/\r?\n/);
  const firstSection = lines.findIndex((line) => /^## /.test(line));
  const insertAt = firstSection === -1 ? lines.length : firstSection + 1;
  lines.splice(
    insertAt,
    0,
    "",
    "### Tailored Detail",
    "",
    `AI-tailored narrative for ${key} from the fake AI Provider.`,
  );
  return `${lines.join("\n")}\n`;
}

function successResponse(request: FakeAiRequest) {
  const content = userContent(request);
  const key = artifactKeyFromPrompt(content);
  const markdown = enrichValidMarkdown(deterministicMarkdownFromPrompt(content), key);
  return { status: 200, body: chatCompletionBody(markdown) };
}

function validSuccessHandler(
  onKey?: (key: string) => ReturnType<FakeAiHandler> | undefined,
): FakeAiHandler {
  return (request) => {
    const content = userContent(request);
    const key = artifactKeyFromPrompt(content);
    const override = onKey?.(key);
    if (override !== undefined) {
      return override;
    }
    return successResponse(request);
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

const ZERO_ROWS = { tasks: 0, revisions: 0, revisionArtifacts: 0, auditEvents: 0 };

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

function expectCatalogPack(revision: RevisionDetail, expectedKeys: readonly string[]): void {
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

let temp: TempDatabase;
let aiServer: FakeAiServer;
let workbench: TestWorkbench;
let aiConfig: AiConfig;

beforeEach(async () => {
  temp = createTempDatabasePath();
  aiServer = await startFakeAiServer(validSuccessHandler());
  aiConfig = { baseUrl: `${aiServer.baseUrl}/v1`, apiKey: TEST_API_KEY, model: TEST_MODEL };
  workbench = openTestWorkbench(temp.dbPath, {
    clock: sequenceClock(),
    idSource: sequenceIds("ai-create"),
    ai: aiConfig,
    aiClient: createOpenAiClient(aiConfig, { timeoutMs: 1000 }),
  });
});

afterEach(async () => {
  try {
    workbench.close();
  } catch {
    // already closed by a test
  }
  await aiServer.close();
  temp.cleanup();
});

describe("AI Tailoring on initial Task creation", () => {
  it("tailors every Artifact in catalog order and records applied metadata on Revision 1 with the creation Audit Trail", async () => {
    const detail = await workbench.services.createTask(validBody({ aiTailoring: true }));

    expect(aiServer.requests).toHaveLength(CORE_KEYS.length);
    expect(aiServer.requests.map((request) => request.url)).toEqual(
      CORE_KEYS.map(() => "/v1/chat/completions"),
    );
    const promptKeys = aiServer.requests.map((request) =>
      artifactKeyFromPrompt(userContent(request)),
    );
    expect(promptKeys).toEqual(CORE_KEYS);
    for (const request of aiServer.requests) {
      expect(request.headers.authorization).toBe(`Bearer ${TEST_API_KEY}`);
      const parsed = chatRequest(request);
      expect(parsed.model).toBe(TEST_MODEL);
      expect(parsed.messages.map((message) => message.role)).toEqual(["system", "user"]);
      expect(userContent(request)).toContain("Total score: 2 / 21");
      expect(userContent(request)).toContain("Effective Tier: Quick Change");
    }

    const revision = detail.latestRevision;
    expect(revision).toMatchObject({
      taskId: "ai-create-1",
      number: 1,
      source: "generated",
      baseRevisionNumber: null,
      packTier: "quick-change",
      createdAt: "2026-01-01T00:00:00.000Z",
      aiTailoring: {
        requested: true,
        outcome: "applied",
        model: TEST_MODEL,
        tailoredKeys: CORE_KEYS,
        fallenBackKeys: [],
        message: "All 8 Artifacts tailored.",
      },
    });
    expect(detail.createdAt).toBe("2026-01-01T00:00:00.000Z");
    expect(detail.updatedAt).toBe("2026-01-01T00:00:00.000Z");
    expectCatalogPack(revision, CORE_KEYS);
    for (const artifact of revision.artifacts) {
      expect(artifact.markdown).toContain(`AI-tailored narrative for ${artifact.key}`);
    }

    // Scoring, Tier, and Intake remain entirely deterministic.
    expect(detail).toMatchObject({
      totalScore: 2,
      tierRecommendation: "quick-change",
      tierOverride: null,
      effectiveTier: "quick-change",
      packTierMismatch: false,
    });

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
    expect(detail.auditTrail.map((event) => event.type)).toEqual([
      "task_created",
      "pack_generated",
    ]);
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
      aiOutcome: "applied",
    });
    expect(rowCounts(workbench.db)).toEqual({
      tasks: 1,
      revisions: 1,
      revisionArtifacts: 8,
      auditEvents: 2,
    });

    // Task list and detail round-trip the stored metadata; no credentials leak.
    const summaries = await workbench.services.listTasks();
    expect(summaries).toEqual([
      {
        id: detail.id,
        title: detail.title,
        effectiveTier: "quick-change",
        tierRecommendation: "quick-change",
        hasOverride: false,
        latestRevisionNumber: 1,
        packTier: "quick-change",
        updatedAt: "2026-01-01T00:00:00.000Z",
      },
    ]);
    await expect(workbench.services.getTaskDetail(detail.id)).resolves.toEqual(detail);
    const storedText = JSON.stringify(workbench.db.prepare("SELECT * FROM revisions").all());
    expect(storedText).toContain(TEST_MODEL);
    expect(storedText).not.toContain(TEST_API_KEY);
    expect(storedText).not.toContain(aiServer.baseUrl);
  });

  it("stores a partial_fallback outcome with tailored and fallen-back keys in catalog order, keeping only failed Artifacts deterministic", async () => {
    aiServer.setHandler(
      validSuccessHandler((key) =>
        key === "impact-checklist"
          ? { status: 500, body: { error: { message: "one failure" } } }
          : key === "decision-note"
            ? {
                status: 200,
                body: chatCompletionBody(
                  "# Decision Note without the required structure",
                ),
              }
            : undefined,
      ),
    );

    const detail = await workbench.services.createTask(validBody({ aiTailoring: true }));

    const expectedTailored = CORE_KEYS.filter(
      (key) => key !== "impact-checklist" && key !== "decision-note",
    );
    const revision = detail.latestRevision;
    expect(revision.aiTailoring).toEqual({
      requested: true,
      outcome: "partial_fallback",
      model: TEST_MODEL,
      tailoredKeys: expectedTailored,
      fallenBackKeys: ["impact-checklist", "decision-note"],
      message: "6 of 8 Artifacts tailored; 2 fell back to deterministic content.",
    });
    expectCatalogPack(revision, CORE_KEYS);
    expect(revision.aiTailoring.tailoredKeys).toEqual(
      CORE_KEYS.filter((key) => expectedTailored.includes(key)),
    );
    for (const artifact of revision.artifacts) {
      if (artifact.key === "impact-checklist" || artifact.key === "decision-note") {
        expect(artifact.markdown).not.toContain("AI-tailored narrative");
      } else {
        expect(artifact.markdown).toContain(`AI-tailored narrative for ${artifact.key}`);
      }
    }
    // The failed Artifacts are byte-identical to a deterministic Generation.
    const deterministic = await workbench.services.createTask(validBody());
    for (const key of ["impact-checklist", "decision-note"]) {
      expect(
        revision.artifacts.find((artifact) => artifact.key === key)?.markdown,
      ).toBe(deterministic.latestRevision.artifacts.find((artifact) => artifact.key === key)?.markdown);
    }
    expect(detail.auditTrail.at(-1)?.details).toEqual({
      revisionNumber: 1,
      packTier: "quick-change",
      source: "generated",
      aiOutcome: "partial_fallback",
    });
    expect(detail.totalScore).toBe(2);
    expect(detail.effectiveTier).toBe("quick-change");
  });

  it("stores a fallback outcome with every key fallen back when all provider calls fail, still creating the complete Deterministic Pack", async () => {
    aiServer.setHandler(() => ({
      status: 503,
      body: { error: { message: "provider down" } },
    }));

    const detail = await workbench.services.createTask(validBody({ aiTailoring: true }));
    const deterministic = await workbench.services.createTask(validBody());

    const revision = detail.latestRevision;
    expect(aiServer.requests).toHaveLength(CORE_KEYS.length);
    expect(revision.aiTailoring).toEqual({
      requested: true,
      outcome: "fallback",
      model: TEST_MODEL,
      tailoredKeys: [],
      fallenBackKeys: CORE_KEYS,
      message: "All 8 Artifacts fell back to deterministic content.",
    });
    expectCatalogPack(revision, CORE_KEYS);
    expect(revision.artifacts).toEqual(deterministic.latestRevision.artifacts);
    expect(detail).toMatchObject({
      totalScore: deterministic.totalScore,
      tierRecommendation: deterministic.tierRecommendation,
      effectiveTier: deterministic.effectiveTier,
      tierOverride: deterministic.tierOverride,
      packTierMismatch: false,
    });
    expect(detail.auditTrail.at(-1)?.details).toMatchObject({ aiOutcome: "fallback" });
  });

  it("never lets AI Tailoring change scoring, Tier Recommendation, an override, the effective Tier, or Artifact membership", async () => {
    const justification = "Regulatory scope needs the Major Implementation Artifacts.";
    const detail = await workbench.services.createTask(
      validBody({
        factorScores: { ...STANDARD_LOWER_SCORES },
        override: { tier: "major-implementation", justification },
        aiTailoring: true,
      }),
    );

    expect(detail.totalScore).toBe(6);
    expect(detail.tierRecommendation).toBe("standard-change");
    expect(detail.tierOverride).toEqual({
      tier: "major-implementation",
      justification,
      decidedAt: "2026-01-01T00:00:00.000Z",
    });
    expect(detail.effectiveTier).toBe("major-implementation");
    expect(detail.latestRevision.packTier).toBe("major-implementation");
    expect(detail.latestRevision.aiTailoring.outcome).toBe("applied");
    expect(detail.latestRevision.aiTailoring.tailoredKeys).toEqual(
      ARTIFACT_CATALOG.map((artifact) => artifact.key),
    );
    expectCatalogPack(
      detail.latestRevision,
      ARTIFACT_CATALOG.map((artifact) => artifact.key),
    );
    expect(detail.latestRevision.artifacts).toHaveLength(25);
    expect(detail.auditTrail[0].details).toEqual({
      revisionNumber: 1,
      effectiveTier: "major-implementation",
      tierRecommendation: "standard-change",
      totalScore: 6,
      override: { tier: "major-implementation", justification },
    });
    // The override reaches every AI Provider prompt.
    for (const request of aiServer.requests) {
      expect(userContent(request)).toContain("Tier Override: Major Implementation");
      expect(userContent(request)).toContain(justification);
    }
  });

  it("writes not_requested metadata and makes no provider calls when creation is deterministic on an AI-configured instance", async () => {
    const detail = await workbench.services.createTask(validBody({ aiTailoring: false }));

    expect(aiServer.requests).toHaveLength(0);
    expect(detail.latestRevision.aiTailoring).toEqual(notRequestedAiTailoring());
    expect(detail.auditTrail.at(-1)?.details).toMatchObject({ aiOutcome: "not_requested" });
  });
});

describe("AI Tailoring guard and validation on initial Task creation", () => {
  it("returns 409 AI_UNAVAILABLE when requested without an AI Provider, writing nothing and consuming no clock tick or ID", async () => {
    const deterministicWorkbench = openTestWorkbench(temp.dbPath, {
      clock: sequenceClock("2026-02-01T00:00:00.000Z"),
      idSource: sequenceIds("no-ai-create"),
    });
    try {
      const error = await expectApiError(
        deterministicWorkbench.services.createTask(validBody({ aiTailoring: true })),
        { status: 409, code: "AI_UNAVAILABLE" },
      );
      expect(error.fields).toBeUndefined();
      expect(rowCounts(deterministicWorkbench.db)).toEqual(ZERO_ROWS);
      await expect(deterministicWorkbench.services.listTasks()).resolves.toEqual([]);

      const next = await deterministicWorkbench.services.createTask(validBody());
      expect(next.id).toBe("no-ai-create-1");
      expect(next.createdAt).toBe("2026-02-01T00:00:00.000Z");
      expect(aiServer.requests).toHaveLength(0);
    } finally {
      deterministicWorkbench.close();
    }
  });

  it("validates the request before the AI availability guard and never calls the provider for an invalid body with aiTailoring true", async () => {
    const error = await expectApiError(
      workbench.services.createTask(validBody({ title: " ", aiTailoring: true })),
      { status: 400, code: "VALIDATION_ERROR" },
    );
    expect(Object.keys(error.fields ?? {})).toEqual(["title"]);
    expect(aiServer.requests).toHaveLength(0);
    expect(rowCounts(workbench.db)).toEqual(ZERO_ROWS);

    // Neither rejected call consumed a clock tick or an ID.
    const detail = await workbench.services.createTask(validBody());
    expect(detail.id).toBe("ai-create-1");
    expect(detail.createdAt).toBe("2026-01-01T00:00:00.000Z");
  });

  it("validates Intake, scores, and override failures with aiTailoring true without writing or calling the provider", async () => {
    const error = await expectApiError(
      workbench.services.createTask({
        title: "Invalid override request",
        rawRequest: "A raw request.",
        factorScores: { ...QUICK_SCORES },
        override: { tier: "quick-change", justification: " " },
        aiTailoring: true,
      }),
      { status: 400, code: "VALIDATION_ERROR" },
    );
    expect(Object.keys(error.fields ?? {}).sort()).toEqual(
      ["override.justification", "override.tier"].sort(),
    );
    expect(aiServer.requests).toHaveLength(0);
    expect(rowCounts(workbench.db)).toEqual(ZERO_ROWS);
  });
});
