import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { createOpenAiClient } from "@/ai/openai-client";
import { ApiError } from "@/application/errors";
import type { AiConfig } from "@/application/ports";
import { ARTIFACT_CATALOG, getArtifactDefinition } from "@/domain/artifacts/catalog";
import { validateStructure } from "@/domain/artifacts/structure";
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

const STANDARD_PACK_KEYS = [...CORE_KEYS, ...STANDARD_KEYS];

const TEST_MODEL = "architect-test-model";
const TEST_API_KEY = "test-secret-key";
const MARKDOWN_OPEN = "<deterministic_artifact_markdown>";
const MARKDOWN_CLOSE = "</deterministic_artifact_markdown>";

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

/** Inserts a narrative paragraph and an allowed extra subheading inside the first section. */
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

type FailureCase = {
  name: string;
  respond: (request: FakeAiRequest, deterministic: string) => ReturnType<FakeAiHandler>;
};

function replaceRequiredHeading(markdown: string, replacement: (line: string) => string): string {
  const lines = markdown.split(/\r?\n/);
  const index = lines.findIndex((line) => /^## /.test(line));
  if (index === -1) {
    return markdown;
  }
  lines[index] = replacement(lines[index]);
  return `${lines.join("\n")}\n`;
}

function emptyFirstSection(markdown: string): string {
  const lines = markdown.split(/\r?\n/);
  const firstSection = lines.findIndex((line) => /^## /.test(line));
  if (firstSection === -1) {
    return markdown;
  }
  const nextSection = lines.findIndex(
    (line, index) => index > firstSection && /^## /.test(line),
  );
  const end = nextSection === -1 ? lines.length : nextSection;
  return `${[...lines.slice(0, firstSection + 1), "", ...lines.slice(end)].join("\n")}\n`;
}

function hideInFourBacktickFenceWithThreeBacktickLine(markdown: string): string {
  const lines = markdown.split(/\r?\n/);
  const title = lines[0];
  return [title, "", "````markdown", "```", ...lines.slice(1), "````"].join("\n");
}

function sectionWithOnlySubheading(markdown: string): string {
  const lines = markdown.split(/\r?\n/);
  const firstSection = lines.findIndex((line) => /^## /.test(line));
  if (firstSection === -1) {
    return markdown;
  }
  const nextSection = lines.findIndex(
    (line, index) => index > firstSection && /^## /.test(line),
  );
  const end = nextSection === -1 ? lines.length : nextSection;
  return `${[
    ...lines.slice(0, firstSection + 1),
    "",
    "### Extra Subheading",
    "",
    ...lines.slice(end),
  ].join("\n")}\n`;
}

const FAILURE_CASES: FailureCase[] = [
  {
    name: "non-2xx response",
    respond: () => ({
      status: 503,
      body: { error: { message: "upstream unavailable" } },
    }),
  },
  {
    name: "malformed provider response JSON",
    respond: () => ({ status: 200, body: "{ not valid json" }),
  },
  {
    name: "empty provider response body",
    respond: () => ({ status: 200, body: "" }),
  },
  {
    name: "missing message content",
    respond: () => ({
      status: 200,
      body: { choices: [{ message: { role: "assistant" } }] },
    }),
  },
  {
    name: "non-string message content",
    respond: () => ({
      status: 200,
      body: { choices: [{ message: { role: "assistant", content: { text: "not a string" } } }] },
    }),
  },
  {
    name: "empty choices",
    respond: () => ({ status: 200, body: { choices: [] } }),
  },
  {
    name: "empty content",
    respond: () => ({ status: 200, body: chatCompletionBody("   \n\t ") }),
  },
  {
    name: "missing title heading",
    respond: (_request, deterministic) =>
      ({
        status: 200,
        body: chatCompletionBody(deterministic.replace(/^# .+$/m, "Title without heading")),
      }),
  },
  {
    name: "missing required heading",
    respond: (_request, deterministic) => ({
      status: 200,
      body: chatCompletionBody(
        replaceRequiredHeading(deterministic, () => "## Unrelated Section"),
      ),
    }),
  },
  {
    name: "wrong-level required heading",
    respond: (_request, deterministic) => ({
      status: 200,
      body: chatCompletionBody(
        replaceRequiredHeading(deterministic, (line) => `#${line}`),
      ),
    }),
  },
  {
    name: "reordered required headings",
    respond: (_request, deterministic) => {
      const lines = deterministic.split(/\r?\n/);
      const headingIndexes = lines
        .map((line, index) => (/^## /.test(line) ? index : -1))
        .filter((index) => index !== -1);
      if (headingIndexes.length >= 2) {
        const first = headingIndexes[0];
        const second = headingIndexes[1];
        [lines[first], lines[second]] = [lines[second], lines[first]];
      }
      return { status: 200, body: chatCompletionBody(`${lines.join("\n")}\n`) };
    },
  },
  {
    name: "extra top-level section",
    respond: (_request, deterministic) => ({
      status: 200,
      body: chatCompletionBody(
        `${deterministic}\n## Extra Top-Level Section\n\nExtra body.\n`,
      ),
    }),
  },
  {
    name: "duplicated required heading",
    respond: (_request, deterministic) => {
      const lines = deterministic.split(/\r?\n/);
      const headingIndex = lines.findIndex((line) => /^## /.test(line));
      if (headingIndex === -1) {
        return { status: 200, body: chatCompletionBody(deterministic) };
      }
      const duplicate = lines[headingIndex];
      lines.splice(headingIndex, 0, duplicate, "", "Duplicate section body.", "");
      return { status: 200, body: chatCompletionBody(`${lines.join("\n")}\n`) };
    },
  },
  {
    name: "required headings hidden in a four-backtick fence containing a three-backtick line",
    respond: (_request, deterministic) => ({
      status: 200,
      body: chatCompletionBody(
        hideInFourBacktickFenceWithThreeBacktickLine(deterministic),
      ),
    }),
  },
  {
    name: "extra indented ATX heading",
    respond: (_request, deterministic) => ({
      status: 200,
      body: chatCompletionBody(
        `${deterministic.trimEnd()}\n\nTrailing paragraph.\n\n  ## Unexpected Indented Section\n\nExtra body.\n`,
      ),
    }),
  },
  {
    name: "extra Setext heading",
    respond: (_request, deterministic) => ({
      status: 200,
      body: chatCompletionBody(
        `${deterministic}\n\nUnexpected Setext Section\n---\n\nExtra body.\n`,
      ),
    }),
  },
  {
    name: "extra H1 heading",
    respond: (_request, deterministic) => ({
      status: 200,
      body: chatCompletionBody(
        deterministic.replace(/^(# .+)$/m, "$1\n\n# Another Top-Level Title\n\nExtra body."),
      ),
    }),
  },
  {
    name: "emptied section body",
    respond: (_request, deterministic) => ({
      status: 200,
      body: chatCompletionBody(emptyFirstSection(deterministic)),
    }),
  },
  {
    name: "section containing only a subheading",
    respond: (_request, deterministic) => ({
      status: 200,
      body: chatCompletionBody(sectionWithOnlySubheading(deterministic)),
    }),
  },
  {
    name: "network error",
    respond: () => ({ destroySocket: true }),
  },
];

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
    idSource: sequenceIds("ai"),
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

function expectCatalogPack(revision: RevisionDetail, expectedKeys: readonly string[]): void {
  expect(revision.artifacts).toHaveLength(expectedKeys.length);
  expect(revision.artifacts.map((artifact) => artifact.key)).toEqual(expectedKeys);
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

describe("AI Tailoring on Regeneration", () => {
  it("calls the OpenAI-compatible endpoint once per Artifact in catalog order with full prompt context and credentials only in headers", async () => {
    const created = await workbench.services.loadSeedExample("quick-change");

    const regenerated = await workbench.services.regenerate(created.id, {
      aiTailoring: true,
    });

    expect(aiServer.requests).toHaveLength(CORE_KEYS.length);
    expect(aiServer.requests.map((request) => request.method)).toEqual(
      CORE_KEYS.map(() => "POST"),
    );
    expect(aiServer.requests.map((request) => request.url)).toEqual(
      CORE_KEYS.map(() => "/v1/chat/completions"),
    );

    const promptKeys: string[] = [];
    for (const [index, request] of aiServer.requests.entries()) {
      expect(request.headers.authorization).toBe(`Bearer ${TEST_API_KEY}`);
      expect(String(request.headers["content-type"])).toContain("application/json");
      const parsed = chatRequest(request);
      expect(parsed.model).toBe(TEST_MODEL);
      expect(parsed.messages.map((message) => message.role)).toEqual(["system", "user"]);
      const system = parsed.messages[0].content;
      const user = parsed.messages[1].content;
      expect(system).toMatch(/enrich/i);
      expect(system).toMatch(/same level/i);
      expect(system).toMatch(/same order/i);
      expect(system).toMatch(/To confirm:/);
      expect(system).toMatch(/Markdown only/i);
      expect(system).toMatch(/code fence/i);

      const key = artifactKeyFromPrompt(user);
      promptKeys.push(key);
      const definition = getArtifactDefinition(key);
      expect(definition).toBeDefined();
      if (definition) {
        expect(user).toContain(`Artifact key: ${definition.key}`);
        expect(user).toContain(`Artifact title: ${definition.title}`);
        expect(user).toContain(`Artifact purpose: ${definition.purpose}`);
        for (const heading of definition.requiredHeadings) {
          expect(user).toContain(`${"#".repeat(heading.level)} ${heading.text}`);
        }
        expect(deterministicMarkdownFromPrompt(user)).toContain(`# ${definition.title}`);
        expect(deterministicMarkdownFromPrompt(user)).toContain(
          `${"#".repeat(definition.requiredHeadings[0].level)} ${definition.requiredHeadings[0].text}`,
        );
        expect(parsed.messages.map((message) => message.content).join("\n")).toContain(
          created.rawRequest,
        );
        expect(user).toContain(created.title);
        expect(user).toContain("Total score: 2 / 21");
        expect(user).toContain("Tier Recommendation: Quick Change");
        expect(user).toContain("Effective Tier: Quick Change");
        expect(user).toContain("Blast Radius");
        expect(user).toContain("Blast Radius: 0 / 3");
      }
      expect(index).toBeGreaterThanOrEqual(0);
    }
    expect(promptKeys).toEqual(CORE_KEYS);

    const revision = regenerated.latestRevision;
    expect(revision.aiTailoring).toEqual({
      requested: true,
      outcome: "applied",
      model: TEST_MODEL,
      tailoredKeys: CORE_KEYS,
      fallenBackKeys: [],
      message: "All 8 Artifacts tailored.",
    });
    expect(revision.aiTailoring.message).not.toContain(TEST_API_KEY);
    expect(revision.aiTailoring.message).not.toContain(aiServer.baseUrl);

    // Every tailored Artifact preserves structure, title, headings, and catalog metadata.
    expectCatalogPack(revision, CORE_KEYS);
    for (const artifact of revision.artifacts) {
      expect(artifact.markdown).toContain("AI-tailored narrative for");
      expect(artifact.markdown).toContain("### Tailored Detail");
      expect(artifact.markdown).not.toBe(
        created.latestRevision.artifacts.find((base) => base.key === artifact.key)?.markdown,
      );
    }
    // AI Tailoring never changes scoring, Tier, Intake, or earlier Revisions.
    expect(regenerated).toMatchObject({
      id: created.id,
      title: created.title,
      rawRequest: created.rawRequest,
      factorScores: created.factorScores,
      totalScore: created.totalScore,
      tierRecommendation: created.tierRecommendation,
      tierOverride: null,
      effectiveTier: "quick-change",
      packTierMismatch: false,
    });
    await expect(workbench.services.getRevision(created.id, 1)).resolves.toEqual(
      created.latestRevision,
    );
    expect(regenerated.auditTrail.at(-1)?.details).toEqual({
      revisionNumber: 2,
      packTier: "quick-change",
      source: "regenerated",
      aiOutcome: "applied",
    });

    // The full AI metadata round-trips from SQLite, and credentials or the base URL are never stored there.
    await expect(workbench.services.getTaskDetail(created.id)).resolves.toEqual(regenerated);
    const storedRows = workbench.db.prepare("SELECT * FROM revisions").all();
    const storedText = JSON.stringify(storedRows);
    expect(storedText).toContain(TEST_MODEL);
    expect(storedText).not.toContain(TEST_API_KEY);
    expect(storedText).not.toContain(aiServer.baseUrl);
  });

  it("stores a partial_fallback outcome with tailored and fallen-back keys in catalog order, keeping only failed Artifacts deterministic", async () => {
    aiServer.setHandler(
      validSuccessHandler((key) =>
        key === "impact-checklist" || key === "decision-note"
          ? { status: 500, body: { error: { message: "boom" } } }
          : undefined,
      ),
    );
    const created = await workbench.services.loadSeedExample("quick-change");

    const regenerated = await workbench.services.regenerate(created.id, {
      aiTailoring: true,
    });

    const revision = regenerated.latestRevision;
    const expectedTailored = CORE_KEYS.filter(
      (key) => key !== "impact-checklist" && key !== "decision-note",
    );
    expect(revision.aiTailoring).toEqual({
      requested: true,
      outcome: "partial_fallback",
      model: TEST_MODEL,
      tailoredKeys: expectedTailored,
      fallenBackKeys: ["impact-checklist", "decision-note"],
      message: "6 of 8 Artifacts tailored; 2 fell back to deterministic content.",
    });
    expectCatalogPack(revision, CORE_KEYS);
    for (const artifact of revision.artifacts) {
      const deterministic = created.latestRevision.artifacts.find(
        (base) => base.key === artifact.key,
      )?.markdown;
      if (artifact.key === "impact-checklist" || artifact.key === "decision-note") {
        expect(artifact.markdown).toBe(deterministic);
      } else {
        expect(artifact.markdown).toContain(`AI-tailored narrative for ${artifact.key}`);
        expect(artifact.markdown).not.toBe(deterministic);
      }
    }
    expect(regenerated.totalScore).toBe(created.totalScore);
    expect(regenerated.effectiveTier).toBe(created.effectiveTier);
    expect(regenerated.tierOverride).toEqual(created.tierOverride);
  });

  it("stores a fallback outcome with the configured model and every key fallen back when all Artifact calls fail", async () => {
    aiServer.setHandler(() => ({
      status: 500,
      body: { error: { message: "all requests fail" } },
    }));
    const created = await workbench.services.loadSeedExample("quick-change");

    const regenerated = await workbench.services.regenerate(created.id, {
      aiTailoring: true,
    });

    const revision = regenerated.latestRevision;
    expect(revision.aiTailoring).toEqual({
      requested: true,
      outcome: "fallback",
      model: TEST_MODEL,
      tailoredKeys: [],
      fallenBackKeys: CORE_KEYS,
      message: "All 8 Artifacts fell back to deterministic content.",
    });
    expect(aiServer.requests).toHaveLength(CORE_KEYS.length);
    expectCatalogPack(revision, CORE_KEYS);
    expect(revision.artifacts).toEqual(created.latestRevision.artifacts);
    expect(regenerated.latestRevisionNumber).toBe(2);
    expect(regenerated.totalScore).toBe(created.totalScore);
    expect(regenerated.effectiveTier).toBe(created.effectiveTier);
    expect(regenerated.packTierMismatch).toBe(false);
  });

  it.each(FAILURE_CASES)(
    "falls back for a single Artifact when the AI Provider returns $name",
    async (failureCase) => {
      aiServer.setHandler((request) => {
        const content = userContent(request);
        const key = artifactKeyFromPrompt(content);
        if (key !== "task-brief") {
          return successResponse(request);
        }
        const deterministic = deterministicMarkdownFromPrompt(content);
        return failureCase.respond(request, deterministic);
      });
      const created = await workbench.services.loadSeedExample("quick-change");

      const regenerated = await workbench.services.regenerate(created.id, {
        aiTailoring: true,
      });

      const revision = regenerated.latestRevision;
      expect(revision.aiTailoring).toEqual({
        requested: true,
        outcome: "partial_fallback",
        model: TEST_MODEL,
        tailoredKeys: CORE_KEYS.slice(1),
        fallenBackKeys: ["task-brief"],
        message: "7 of 8 Artifacts tailored; 1 fell back to deterministic content.",
      });
      expectCatalogPack(revision, CORE_KEYS);
      expect(revision.artifacts[0].markdown).toBe(created.latestRevision.artifacts[0].markdown);
      for (const artifact of revision.artifacts.slice(1)) {
        expect(artifact.markdown).toContain(`AI-tailored narrative for ${artifact.key}`);
      }
    },
  );

  it("falls back for an Artifact whose AI Provider call exceeds the injected timeout", async () => {
    const created = await workbench.services.loadSeedExample("quick-change");
    const timeoutServer = await startFakeAiServer(
      validSuccessHandler((key) => (key === "sizing-rationale" ? { hang: true } : undefined)),
    );
    const timeoutConfig: AiConfig = {
      ...aiConfig,
      baseUrl: `${timeoutServer.baseUrl}/v1`,
    };
    const timeoutWorkbench = openTestWorkbench(temp.dbPath, {
      clock: sequenceClock(),
      idSource: sequenceIds("timeout"),
      ai: timeoutConfig,
      aiClient: createOpenAiClient(timeoutConfig, { timeoutMs: 120 }),
    });
    try {
      const regenerated = await timeoutWorkbench.services.regenerate(created.id, {
        aiTailoring: true,
      });
      expect(regenerated.latestRevision.aiTailoring).toEqual({
        requested: true,
        outcome: "partial_fallback",
        model: TEST_MODEL,
        tailoredKeys: CORE_KEYS.filter((key) => key !== "sizing-rationale"),
        fallenBackKeys: ["sizing-rationale"],
        message: "7 of 8 Artifacts tailored; 1 fell back to deterministic content.",
      });
      expect(
        regenerated.latestRevision.artifacts.find((artifact) => artifact.key === "sizing-rationale")
          ?.markdown,
      ).toBe(
        created.latestRevision.artifacts.find((artifact) => artifact.key === "sizing-rationale")
          ?.markdown,
      );
    } finally {
      timeoutWorkbench.close();
      await timeoutServer.close();
    }
  });

  it("tailors Standard Change Artifacts for the effective Tier Override without changing Tier, scoring, membership, or order", async () => {
    const created = await workbench.services.loadSeedExample("quick-change");
    const overridden = await workbench.services.changeTier(created.id, {
      tier: "standard-change",
      justification: "Partner contract requires Standard Change Artifacts.",
    });

    const regenerated = await workbench.services.regenerate(created.id, {
      aiTailoring: true,
    });

    expect(regenerated).toMatchObject({
      effectiveTier: "standard-change",
      tierOverride: overridden.tierOverride,
      tierRecommendation: "quick-change",
      totalScore: created.totalScore,
      factorScores: created.factorScores,
      packTierMismatch: false,
    });
    expect(regenerated.latestRevision.packTier).toBe("standard-change");
    expect(regenerated.latestRevision.aiTailoring.outcome).toBe("applied");
    expect(regenerated.latestRevision.aiTailoring.tailoredKeys).toEqual(STANDARD_PACK_KEYS);
    expectCatalogPack(regenerated.latestRevision, STANDARD_PACK_KEYS);
    expect(regenerated.latestRevision.artifacts).toHaveLength(17);
    // The override is visible to the AI Provider prompt for each Artifact.
    const lastPrompt = userContent(aiServer.requests.at(-1)!);
    expect(lastPrompt).toContain("Tier Override: Standard Change");
    expect(lastPrompt).toContain("Partner contract requires Standard Change Artifacts.");
  });

  it.each([
    { targetTier: "standard-change", expectedLength: 17 },
    { targetTier: "major-implementation", expectedLength: 25 },
  ] as const)(
    "re-runs the pipeline and commits only the final pack when the effective Tier changes to $targetTier during AI Tailoring",
    async ({ targetTier, expectedLength }) => {
      const created = await workbench.services.loadSeedExample("quick-change");
      const initialRows = workbench.db
        .prepare("SELECT COUNT(*) AS count FROM revision_artifacts")
        .get() as { count: number };
      expect(Number(initialRows.count)).toBe(8);

      let tierChanged = false;
      aiServer.setHandler(async (request) => {
        if (!tierChanged) {
          tierChanged = true;
          const overridden = await workbench.services.changeTier(created.id, {
            tier: targetTier,
            justification: "Scope expanded while AI Tailoring was in flight.",
          });
          expect(overridden.effectiveTier).toBe(targetTier);
        }
        return successResponse(request);
      });

      const regenerated = await workbench.services.regenerate(created.id, {
        aiTailoring: true,
      });

      const expectedKeys =
        targetTier === "standard-change"
          ? STANDARD_PACK_KEYS
          : [...STANDARD_PACK_KEYS, "stakeholder-capability-map", "context-map", "target-architecture", "transition-plan", "business-case", "phased-roadmap", "governance-operability-security", "outcome-review-plan"];
      expect(tierChanged).toBe(true);
      expect(regenerated).toMatchObject({
        id: created.id,
        tierRecommendation: "quick-change",
        effectiveTier: targetTier,
        tierOverride: {
          tier: targetTier,
          justification: "Scope expanded while AI Tailoring was in flight.",
        },
        latestRevisionNumber: 2,
        packTierMismatch: false,
        updatedAt: "2026-01-01T00:00:02.000Z",
      });
      expect(regenerated.latestRevision).toMatchObject({
        number: 2,
        source: "regenerated",
        packTier: targetTier,
        createdAt: "2026-01-01T00:00:02.000Z",
        aiTailoring: {
          requested: true,
          outcome: "applied",
          model: TEST_MODEL,
          tailoredKeys: expectedKeys,
          fallenBackKeys: [],
        },
      });
      expectCatalogPack(regenerated.latestRevision, expectedKeys);
      expect(regenerated.latestRevision.artifacts).toHaveLength(expectedLength);

      // The precomputed pack for the old Tier was never persisted, and no
      // duplicate Revision or Audit Trail event was written.
      expect(regenerated.revisions.map((entry) => entry.number)).toEqual([2, 1]);
      expect(regenerated.revisions.map((entry) => entry.packTier)).toEqual([
        targetTier,
        "quick-change",
      ]);
      expect(regenerated.auditTrail.map((event) => event.type)).toEqual([
        "task_created",
        "pack_generated",
        "tier_overridden",
        "pack_generated",
      ]);
      expect(regenerated.auditTrail.at(-1)?.details).toMatchObject({
        revisionNumber: 2,
        packTier: targetTier,
        source: "regenerated",
        aiOutcome: "applied",
      });
      await expect(workbench.services.getRevision(created.id, 1)).resolves.toEqual(
        created.latestRevision,
      );
      const storedRevisions = workbench.db
        .prepare("SELECT id, number, pack_tier FROM revisions ORDER BY number ASC")
        .all() as Array<{ id: string; number: number; pack_tier: string }>;
      expect(
        storedRevisions.map((row) => ({
          id: row.id,
          number: Number(row.number),
          packTier: row.pack_tier,
        })),
      ).toEqual([
        { id: "ai-2", number: 1, packTier: "quick-change" },
        { id: "ai-3", number: 2, packTier: targetTier },
      ]);
      const storedArtifacts = workbench.db
        .prepare(
          "SELECT r.number AS number, COUNT(ra.artifact_key) AS count FROM revisions r JOIN revision_artifacts ra ON ra.revision_id = r.id GROUP BY r.number ORDER BY r.number ASC",
        )
        .all() as Array<{ number: number; count: number }>;
      expect(
        storedArtifacts.map((row) => ({ number: Number(row.number), count: Number(row.count) })),
      ).toEqual([
        { number: 1, count: 8 },
        { number: 2, count: expectedLength },
      ]);
    },
  );

  it("stops after five optimistic attempts with 409 TASK_CHANGED and writes no stale Regeneration when the Task keeps changing", async () => {
    const created = await workbench.services.loadSeedExample("quick-change");
    let tierChanges = 0;
    aiServer.setHandler(async (request) => {
      // Change the effective Tier once per attempt, triggered by the first
      // Artifact of each pack in catalog order.
      if (artifactKeyFromPrompt(userContent(request)) === "task-brief") {
        tierChanges += 1;
        const tier = tierChanges % 2 === 1 ? "standard-change" : "major-implementation";
        await workbench.services.changeTier(created.id, {
          tier,
          justification: `Scope changed during attempt ${tierChanges}.`,
        });
      }
      return successResponse(request);
    });

    const error = await expectApiError(
      workbench.services.regenerate(created.id, { aiTailoring: true }),
      { status: 409, code: "TASK_CHANGED" },
    );
    expect(error.message).toContain("changed while the Output Pack was being regenerated");

    // Exactly five attempts ran; each missed attempt wrote no Revision, Artifact
    // snapshot, pack_generated event, or stale pack.
    expect(tierChanges).toBe(5);
    const detail = await workbench.services.getTaskDetail(created.id);
    expect(detail.latestRevisionNumber).toBe(1);
    expect(detail.revisions.map((entry) => entry.number)).toEqual([1]);
    expect(detail.auditTrail.map((event) => event.type)).toEqual([
      "task_created",
      "pack_generated",
      "tier_overridden",
      "tier_overridden",
      "tier_overridden",
      "tier_overridden",
      "tier_overridden",
    ]);
    const storedRevisions = workbench.db
      .prepare("SELECT id, number FROM revisions ORDER BY number ASC")
      .all() as Array<{ id: string; number: number }>;
    expect(
      storedRevisions.map((row) => ({ id: row.id, number: Number(row.number) })),
    ).toEqual([{ id: "ai-2", number: 1 }]);
    const storedArtifacts = workbench.db
      .prepare("SELECT COUNT(*) AS count FROM revision_artifacts")
      .get() as { count: number };
    expect(Number(storedArtifacts.count)).toBe(8);
  });
});

describe("AI Tailoring metadata lifecycle with real Regeneration metadata", () => {
  it("carries real Regeneration AI metadata through a manual edit and copies it on Restore", async () => {
    aiServer.setHandler(
      validSuccessHandler((key) =>
        key === "impact-checklist"
          ? { status: 500, body: { error: { message: "one failure" } } }
          : undefined,
      ),
    );
    const created = await workbench.services.loadSeedExample("quick-change");
    const regenerated = await workbench.services.regenerate(created.id, {
      aiTailoring: true,
    });
    const regeneratedMetadata = regenerated.latestRevision.aiTailoring;
    expect(regeneratedMetadata).toEqual({
      requested: true,
      outcome: "partial_fallback",
      model: TEST_MODEL,
      tailoredKeys: CORE_KEYS.filter((key) => key !== "impact-checklist"),
      fallenBackKeys: ["impact-checklist"],
      message: "7 of 8 Artifacts tailored; 1 fell back to deterministic content.",
    });

    const edited = await workbench.services.editArtifact(created.id, "task-brief", {
      markdown: "# Task Brief\n\nManual edit after AI Tailoring.",
    });
    expect(edited.latestRevisionNumber).toBe(3);
    expect(edited.latestRevision.source).toBe("edited");
    expect(edited.latestRevision.baseRevisionNumber).toBe(2);
    expect(edited.latestRevision.aiTailoring).toEqual(regeneratedMetadata);
    expect(edited.latestRevision.aiTailoring).not.toBe(regeneratedMetadata);
    expect(edited.latestRevision.aiTailoring.tailoredKeys).not.toBe(regeneratedMetadata.tailoredKeys);

    // Restore the AI-tailored Revision 2 from the edited head.
    const restoredAi = await workbench.services.restoreRevision(created.id, 2);
    expect(restoredAi.latestRevisionNumber).toBe(4);
    expect(restoredAi.latestRevision.source).toBe("restored");
    expect(restoredAi.latestRevision.baseRevisionNumber).toBe(2);
    expect(restoredAi.latestRevision.aiTailoring).toEqual(regeneratedMetadata);
    expect(restoredAi.latestRevision.artifacts).toEqual(regenerated.latestRevision.artifacts);

    // Restore the deterministic Revision 1: it copies its not_requested metadata.
    const restoredDeterministic = await workbench.services.restoreRevision(created.id, 1);
    expect(restoredDeterministic.latestRevision.aiTailoring).toEqual(notRequestedAiTailoring());
    expect(restoredDeterministic.latestRevision.artifacts).toEqual(created.latestRevision.artifacts);
    // Earlier AI metadata stays intact after both Restores.
    await expect(workbench.services.getRevision(created.id, 2)).resolves.toEqual(
      regenerated.latestRevision,
    );
    await expect(workbench.services.getRevision(created.id, 3)).resolves.toEqual(
      edited.latestRevision,
    );
  });

  it("writes fresh not_requested metadata on deterministic Regeneration even when AI is configured and an earlier Revision has AI metadata", async () => {
    const created = await workbench.services.loadSeedExample("quick-change");
    const tailored = await workbench.services.regenerate(created.id, { aiTailoring: true });
    const requestCountAfterTailoring = aiServer.requests.length;

    const deterministic = await workbench.services.regenerate(created.id, {
      aiTailoring: false,
    });

    expect(aiServer.requests).toHaveLength(requestCountAfterTailoring);
    expect(deterministic.latestRevision.aiTailoring).toEqual(notRequestedAiTailoring());
    expect(deterministic.latestRevision.artifacts).toEqual(created.latestRevision.artifacts);
    await expect(workbench.services.getRevision(created.id, 2)).resolves.toEqual(
      tailored.latestRevision,
    );
  });

  it("still rejects aiTailoring true when no AI Provider is configured before any state change", async () => {
    const deterministicWorkbench = openTestWorkbench(temp.dbPath, {
      clock: sequenceClock("2026-02-01T00:00:00.000Z"),
      idSource: sequenceIds("no-ai"),
    });
    try {
      const created = await deterministicWorkbench.services.loadSeedExample("quick-change");
      const before = await deterministicWorkbench.services.getTaskDetail(created.id);
      await expectApiError(
        deterministicWorkbench.services.regenerate(created.id, { aiTailoring: true }),
        { status: 409, code: "AI_UNAVAILABLE" },
      );
      await expect(deterministicWorkbench.services.getTaskDetail(created.id)).resolves.toEqual(before);
      expect(aiServer.requests).toHaveLength(0);
      // No clock tick or ID was consumed by the rejected call.
      const next = await deterministicWorkbench.services.createTask({
        title: "After rejected request",
        rawRequest: "Proves rejected Regeneration consumed nothing.",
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
      expect(next.createdAt).toBe("2026-02-01T00:00:01.000Z");
      expect(next.id).toBe("no-ai-3");
    } finally {
      deterministicWorkbench.close();
    }
  });
});
