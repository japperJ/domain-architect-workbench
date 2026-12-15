import { expect, test, type APIRequestContext, type Page } from "@playwright/test";

import { ARTIFACT_CATALOG, getArtifactDefinition } from "../../src/domain/artifacts/catalog";
import { validateStructure } from "../../src/domain/artifacts/structure";
import {
  configureFakeAi,
  getFakeAiRequests,
  resetFakeAi,
} from "./support/ai-control";
import { resetAiE2eDatabase, resetE2eDatabase } from "./support/database";
import { e2eRuntime } from "./support/runtime";

const runtime = e2eRuntime();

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

const FACTORS = [
  { key: "blastRadius", label: "Blast Radius", anchors: ["One component, one team", "Multiple components, one team", "Multiple teams or a shared interface", "Organization-wide, external partners, or customers at scale"] },
  { key: "reversibility", label: "Reversibility", anchors: ["Trivial rollback (config/feature flag, no data change)", "Straightforward rollback or forward-fix", "Coordinated rollback across systems or teams", "Irreversible or very costly to undo (data migration, public contract, legal commitment)"] },
  { key: "dataContractImpact", label: "Data & Contract Impact", anchors: ["None", "Additive or internal schema/API change", "Breaking shared contract, event, or schema with migration", "Cross-domain data ownership change or regulated/financial record"] },
  { key: "nfrSecurityCompliance", label: "NFR, Security & Compliance Impact", anchors: ["No material impact", "Minor performance or operability consideration", "Significant availability, performance, security, or privacy requirement", "Regulated or high-risk activity needing formal compliance or security sign-off"] },
  { key: "uncertaintyNovelty", label: "Uncertainty & Novelty", anchors: ["Repeat of a well-understood change", "Familiar work with minor unknowns", "Significant unknowns or unfamiliar technology/domain", "Requires discovery, research, or a prototype before design can settle"] },
  { key: "dependencyCoordination", label: "Dependency & Coordination", anchors: ["None beyond the team", "One internal dependency", "Several teams or coordinated sequencing", "Critical external/vendor dependencies or long lead times"] },
  { key: "investmentStrategicImpact", label: "Investment & Strategic Impact", anchors: ["Days of effort, no strategic shift", "One sprint or small initiative", "Multiple sprints or a roadmap-level investment", "Multi-quarter investment or strategic capability change"] },
] as const;

// Total 2 → Quick Change.
const QUICK_SCORES = [1, 0, 1, 0, 0, 0, 0] as const;

function fallbackNotice(page: Page) {
  return page.getByRole("status", { name: "AI Tailoring fallback" });
}

function revisionItems(page: Page) {
  return page
    .getByRole("region", { name: "Revisions" })
    .getByRole("list", { name: "Revision history" })
    .getByRole("listitem");
}

function artifactNavigator(page: Page) {
  return page.getByRole("navigation", { name: "Artifact navigator" });
}

function pane(page: Page) {
  return page.getByRole("region", { name: /^Artifact: / });
}

async function rateScores(page: Page, values: readonly number[]): Promise<void> {
  for (const [index, rating] of values.entries()) {
    const factor = FACTORS[index];
    await page
      .getByRole("group", { name: factor.label })
      .getByRole("radio", { name: factor.anchors[rating] })
      .check();
  }
}

async function openReviewStep(
  page: Page,
  input: { title: string; scores?: readonly number[] },
): Promise<void> {
  await page.goto("/tasks/new");
  await expect(page.getByRole("heading", { level: 1, name: "New Task" })).toBeVisible();
  await page.getByLabel("Title", { exact: true }).fill(input.title);
  await page
    .getByLabel("Raw Request", { exact: true })
    .fill("From: operations@example.com\n\nPlease tailor the delivery confirmation content.\n\nThanks.");
  await page.getByRole("button", { name: "Continue to Right-size" }).click();
  await expect(page.getByRole("heading", { level: 2, name: "Right-size" })).toBeVisible();
  await rateScores(page, input.scores ?? QUICK_SCORES);
  await page.getByRole("button", { name: "Continue to Review" }).click();
  await expect(page.getByRole("heading", { level: 2, name: "Review & generate" })).toBeVisible();
}

async function createWithTailoring(page: Page): Promise<void> {
  const checkbox = page.getByRole("checkbox", { name: /AI Tailoring/i });
  const aiRegion = page.getByRole("region", { name: "AI Tailoring" });
  await expect(checkbox).toBeVisible();
  await expect(checkbox).not.toBeChecked();
  await expect(aiRegion).toContainText(runtime.aiModel);
  await checkbox.check();
  await expect(checkbox).toBeChecked();

  const [createRequest] = await Promise.all([
    page.waitForRequest(
      (request) =>
        request.method() === "POST" && /\/api\/tasks$/.test(new URL(request.url()).pathname),
    ),
    page.getByRole("button", { name: "Create Task" }).click(),
  ]);
  expect(JSON.parse(createRequest.postData() ?? "{}")).toMatchObject({ aiTailoring: true });
  await expect(page).toHaveURL(/\/tasks\/[0-9a-f-]+$/i);
}

function taskIdFromUrl(page: Page): string {
  const id = new URL(page.url()).pathname.split("/").filter(Boolean).at(-1);
  if (!id) {
    throw new Error(`Could not read the Task id from ${page.url()}`);
  }
  return id;
}

async function fetchDetail(request: APIRequestContext, taskId: string) {
  const response = await request.get(`/api/tasks/${taskId}`);
  expect(response.status()).toBe(200);
  return response.json();
}

function expectCompleteCatalogPack(artifacts: Array<{
  key: string;
  title: string;
  group: string;
  position: number;
  markdown: string;
}>): void {
  expect(artifacts.map((artifact) => artifact.key)).toEqual(CORE_KEYS);
  expect(artifacts.map((artifact) => artifact.position)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
  for (const [index, artifact] of artifacts.entries()) {
    const catalogEntry = ARTIFACT_CATALOG[index];
    expect(artifact.position).toBe(catalogEntry.position);
    expect(artifact.title).toBe(catalogEntry.title);
    expect(artifact.group).toBe(catalogEntry.group);
    const definition = getArtifactDefinition(artifact.key);
    expect(definition).toBeDefined();
    if (!definition) continue;
    expect(validateStructure(artifact.markdown, definition).ok, artifact.key).toBe(true);
  }
}

test.beforeEach(async () => {
  // Both app instances and the controllable fake provider start clean per test.
  resetAiE2eDatabase();
  resetE2eDatabase();
  await resetFakeAi();
});

test.describe("AI Tailoring when creating a Task on the AI-configured app instance", () => {
  test.use({ baseURL: runtime.aiBaseUrl });

  test("offers an unchecked AI Tailoring choice on Review, creates Revision 1 with applied metadata, and shows it on the workspace", async ({
    page,
    request,
  }) => {
    await openReviewStep(page, { title: "AI tailored creation Task" });

    const checkbox = page.getByRole("checkbox", { name: /AI Tailoring/i });
    await expect(checkbox).toBeVisible();
    await expect(checkbox).not.toBeChecked();
    const aiRegion = page.getByRole("region", { name: "AI Tailoring" });
    await expect(aiRegion).toContainText(runtime.aiModel);
    await expect(page.getByText("Use AI Tailoring for Revision 1")).toBeVisible();
    // The AI choice never disturbs the deterministic sizing summary.
    const sizingSummary = page.getByRole("region", { name: "Right-sizing" });
    await expect(sizingSummary).toContainText("2 / 21");
    await expect(sizingSummary).toContainText("Tier Recommendation");
    await expect(sizingSummary).toContainText("Effective Tier");

    await checkbox.check();
    const [createRequest] = await Promise.all([
      page.waitForRequest(
        (candidate) =>
          candidate.method() === "POST" &&
          /\/api\/tasks$/.test(new URL(candidate.url()).pathname),
      ),
      page.getByRole("button", { name: "Create Task" }).click(),
    ]);
    expect(JSON.parse(createRequest.postData() ?? "{}")).toMatchObject({ aiTailoring: true });

    await expect(page).toHaveURL(/\/tasks\/[0-9a-f-]+$/i);
    const taskId = taskIdFromUrl(page);
    await expect(
      page.getByRole("heading", { level: 1, name: "AI tailored creation Task" }),
    ).toBeVisible();
    await expect(page.getByRole("group", { name: "Task status" })).toContainText(
      "Revision 1 · Generated",
    );
    await expect(fallbackNotice(page)).toHaveCount(0);

    // The tailored Artifact is visible and all eight Artifacts remain available.
    await expect(artifactNavigator(page).getByRole("button")).toHaveCount(8);
    await expect(pane(page)).toContainText("AI-tailored narrative for task-brief");
    await expect(pane(page).getByRole("heading", { name: "Tailored Detail" })).toBeVisible();

    // Server state records applied metadata on Revision 1 without changing sizing or membership.
    const detail = await fetchDetail(request, taskId);
    expect(detail).toMatchObject({
      title: "AI tailored creation Task",
      totalScore: 2,
      tierRecommendation: "quick-change",
      tierOverride: null,
      effectiveTier: "quick-change",
      latestRevisionNumber: 1,
      packTierMismatch: false,
    });
    expect(detail.latestRevision.source).toBe("generated");
    expect(detail.latestRevision.baseRevisionNumber).toBeNull();
    expect(detail.latestRevision.packTier).toBe("quick-change");
    expect(detail.latestRevision.aiTailoring).toEqual({
      requested: true,
      outcome: "applied",
      model: runtime.aiModel,
      tailoredKeys: CORE_KEYS,
      fallenBackKeys: [],
      message: "All 8 Artifacts tailored.",
    });
    expectCompleteCatalogPack(detail.latestRevision.artifacts);
    for (const artifact of detail.latestRevision.artifacts) {
      expect(artifact.markdown).toContain(`AI-tailored narrative for ${artifact.key}`);
    }
    expect(detail.auditTrail.map((event: { type: string }) => event.type)).toEqual([
      "task_created",
      "pack_generated",
    ]);
    expect(detail.auditTrail.at(-1)).toMatchObject({
      type: "pack_generated",
      revisionNumber: 1,
      details: { source: "generated", aiOutcome: "applied" },
    });
    const serialized = JSON.stringify(detail);
    expect(serialized).not.toContain(runtime.aiApiKey);
    expect(serialized).not.toContain(runtime.fakeAiBaseUrl);

    // Revision details show outcome, model, and tailored keys; no fallback notice.
    await page.getByRole("tab", { name: "Revisions" }).click();
    const current = revisionItems(page).first();
    await expect(revisionItems(page)).toHaveCount(1);
    await expect(current).toContainText("Revision 1");
    await expect(current).toContainText("Generated");
    await expect(current).toContainText("Applied");
    await expect(current).toContainText(runtime.aiModel);
    await expect(current).toContainText("Tailored Artifacts:");
    await expect(current).toContainText("task-brief");
    await expect(current).toContainText("Fallen-back Artifacts: None");
    await expect(fallbackNotice(page)).toHaveCount(0);

    // One provider request per Artifact in catalog order with the configured model.
    const providerRequests = await getFakeAiRequests();
    expect(providerRequests).toHaveLength(8);
    expect(
      providerRequests.map(
        (entry) =>
          entry.body.messages
            ?.find((message) => message.role === "user")
            ?.content.match(/^Artifact key: ([a-z0-9-]+)$/m)?.[1],
      ),
    ).toEqual(CORE_KEYS);
    for (const providerRequest of providerRequests) {
      expect(providerRequest.headers.authorization).toBe(`Bearer ${runtime.aiApiKey}`);
      expect(providerRequest.body.model).toBe(runtime.aiModel);
    }

    // Reload keeps Revision 1 and its tailored content.
    await page.reload();
    await expect(page.getByRole("group", { name: "Task status" })).toContainText(
      "Revision 1 · Generated",
    );
    await expect(pane(page)).toContainText("AI-tailored narrative for task-brief");
    await expect(fallbackNotice(page)).toHaveCount(0);
  });

  test("creates the Task with the complete Deterministic Pack and a persistent fallback notice when the provider fails every Artifact", async ({
    page,
    request,
  }) => {
    await configureFakeAi({ mode: "http_error" });
    await openReviewStep(page, { title: "AI provider failure creation Task" });
    await createWithTailoring(page);
    const taskId = taskIdFromUrl(page);

    await expect(
      page.getByRole("heading", { level: 1, name: "AI provider failure creation Task" }),
    ).toBeVisible();
    await expect(page.getByRole("group", { name: "Task status" })).toContainText(
      "Revision 1 · Generated",
    );
    const notice = fallbackNotice(page);
    await expect(notice).toBeVisible();
    await expect(notice).toHaveClass(/bg-caution-surface/);
    await expect(notice).toContainText("all Artifacts");
    await expect(notice).toContainText(runtime.aiModel);
    await expect(notice).toContainText("task-brief");
    await expect(notice).toContainText("review-checklist");

    const detail = await fetchDetail(request, taskId);
    expect(detail.latestRevision.aiTailoring).toEqual({
      requested: true,
      outcome: "fallback",
      model: runtime.aiModel,
      tailoredKeys: [],
      fallenBackKeys: CORE_KEYS,
      message: "All 8 Artifacts fell back to deterministic content.",
    });
    expectCompleteCatalogPack(detail.latestRevision.artifacts);
    expect(detail).toMatchObject({
      totalScore: 2,
      tierRecommendation: "quick-change",
      effectiveTier: "quick-change",
      tierOverride: null,
      latestRevisionNumber: 1,
      packTierMismatch: false,
    });

    // The fallen-back Revision is byte-identical to a deterministic creation with the same Intake.
    const deterministicResponse = await request.post("/api/tasks", {
      data: {
        title: detail.title,
        rawRequest: detail.rawRequest,
        desiredOutcome: detail.desiredOutcome,
        requester: detail.requester,
        affectedSystems: detail.affectedSystems,
        constraints: detail.constraints,
        factorScores: detail.factorScores,
      },
    });
    expect(deterministicResponse.status()).toBe(201);
    const deterministic = await deterministicResponse.json();
    expect(detail.latestRevision.artifacts).toEqual(deterministic.latestRevision.artifacts);
    expect(deterministic.latestRevision.aiTailoring.outcome).toBe("not_requested");

    // The complete Output Pack is still usable in the workspace.
    await expect(artifactNavigator(page).getByRole("button")).toHaveCount(8);
    await expect(pane(page)).not.toContainText("AI-tailored narrative");
    await page.getByRole("tab", { name: "Revisions" }).click();
    const current = revisionItems(page).first();
    await expect(current).toContainText("Fallback to Deterministic Pack");
    await expect(current).toContainText("Tailored Artifacts: None");
    await expect(current).toContainText("Fallen-back Artifacts:");
    await expect(current).toContainText("task-brief");

    // The notice persists across reload.
    await page.reload();
    await expect(fallbackNotice(page)).toBeVisible();
    await expect(fallbackNotice(page)).toContainText("all Artifacts");
  });

  test("creates the Task with the complete Deterministic Pack and a persistent fallback notice when the provider returns structurally invalid content", async ({
    page,
    request,
  }) => {
    await configureFakeAi({ mode: "invalid_structure" });
    await openReviewStep(page, { title: "AI invalid structure creation Task" });
    await createWithTailoring(page);
    const taskId = taskIdFromUrl(page);

    await expect(fallbackNotice(page)).toBeVisible();
    await expect(fallbackNotice(page)).toHaveClass(/bg-caution-surface/);

    const detail = await fetchDetail(request, taskId);
    expect(detail.latestRevision.aiTailoring).toEqual({
      requested: true,
      outcome: "fallback",
      model: runtime.aiModel,
      tailoredKeys: [],
      fallenBackKeys: CORE_KEYS,
      message: "All 8 Artifacts fell back to deterministic content.",
    });
    expectCompleteCatalogPack(detail.latestRevision.artifacts);
    expect(detail.latestRevision.artifacts).toHaveLength(8);
    for (const artifact of detail.latestRevision.artifacts) {
      expect(artifact.markdown).not.toContain("Tailored Detail");
    }
    expect(detail.auditTrail.at(-1)).toMatchObject({
      type: "pack_generated",
      details: { aiOutcome: "fallback" },
    });
  });
});

test.describe("AI Tailoring when creating a Task on the no-AI app instance", () => {
  test.use({ baseURL: runtime.noAiBaseUrl });

  test("hides the AI Tailoring choice on Review and creates a deterministic Revision 1", async ({
    page,
    request,
  }) => {
    await openReviewStep(page, { title: "No AI creation Task" });
    // Wait for the request-time AI status call to settle before asserting absence.
    await page.waitForLoadState("networkidle");

    await expect(page.getByRole("checkbox", { name: /AI Tailoring/i })).toHaveCount(0);
    await expect(page.getByText("Use AI Tailoring for Revision 1")).toHaveCount(0);
    await expect(page.getByText(runtime.aiModel)).toHaveCount(0);

    const [createRequest] = await Promise.all([
      page.waitForRequest(
        (candidate) =>
          candidate.method() === "POST" &&
          /\/api\/tasks$/.test(new URL(candidate.url()).pathname),
      ),
      page.getByRole("button", { name: "Create Task" }).click(),
    ]);
    expect(JSON.parse(createRequest.postData() ?? "{}")).not.toHaveProperty("aiTailoring");

    await expect(page).toHaveURL(/\/tasks\/[0-9a-f-]+$/i);
    const detail = await fetchDetail(request, taskIdFromUrl(page));
    expect(detail.latestRevision).toMatchObject({
      number: 1,
      source: "generated",
      packTier: "quick-change",
      aiTailoring: {
        requested: false,
        outcome: "not_requested",
        model: null,
        tailoredKeys: [],
        fallenBackKeys: [],
        message: null,
      },
    });
    expectCompleteCatalogPack(detail.latestRevision.artifacts);
    expect(detail.auditTrail.map((event: { type: string }) => event.type)).toEqual([
      "task_created",
      "pack_generated",
    ]);
    await expect(fallbackNotice(page)).toHaveCount(0);
  });
});
