import { expect, test, type APIRequestContext, type Page } from "@playwright/test";

import { getArtifactDefinition } from "../../src/domain/artifacts/catalog";
import { validateStructure } from "../../src/domain/artifacts/structure";
import {
  configureFakeAi,
  getFakeAiRequests,
  resetFakeAi,
} from "./support/ai-control";
import { resetAiE2eDatabase } from "./support/database";
import { e2eRuntime } from "./support/runtime";

const AI_TITLE = "Add delivery-window to click-and-collect confirmation email";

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

const runtime = e2eRuntime();

// Every test in this file talks to the AI-configured app instance.
test.use({ baseURL: runtime.aiBaseUrl });

function taskIdFromUrl(page: Page): string {
  const id = new URL(page.url()).pathname.split("/").filter(Boolean).at(-1);
  if (!id) {
    throw new Error(`Could not read the Task id from ${page.url()}`);
  }
  return id;
}

function regenerateDialog(page: Page) {
  return page.getByRole("dialog", { name: /Regenerate Revision \d+\?/ });
}

function regenerateTrigger(page: Page) {
  return page.getByRole("button", { name: "Regenerate", exact: true });
}

function taskStatus(page: Page) {
  return page.getByRole("group", { name: "Task status" });
}

function fallbackNotice(page: Page) {
  return page.getByRole("status", { name: "AI Tailoring fallback" });
}

function liveAnnouncement(page: Page) {
  return page.locator('[role="status"][aria-live="polite"]');
}

function revisionsPanel(page: Page) {
  return page.getByRole("region", { name: "Revisions" });
}

function revisionItems(page: Page) {
  return revisionsPanel(page)
    .getByRole("list", { name: "Revision history" })
    .getByRole("listitem");
}

function pane(page: Page) {
  return page.getByRole("region", { name: /^Artifact: / });
}

function artifactNavigator(page: Page) {
  return page.getByRole("navigation", { name: "Artifact navigator" });
}

async function loadQuickSeed(page: Page): Promise<void> {
  await page.goto("/");
  await page.getByRole("button", { name: "Load example" }).click();
  await page
    .getByRole("menuitem", { name: new RegExp(AI_TITLE.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")) })
    .click();
  await expect(page).toHaveURL(/\/tasks\/[0-9a-f-]+$/i);
  await expect(page.getByRole("heading", { level: 1, name: AI_TITLE })).toBeVisible();
}

async function openRegenerateWithAi(page: Page): Promise<void> {
  await regenerateTrigger(page).click();
  const dialog = regenerateDialog(page);
  await expect(dialog).toBeVisible();
  const checkbox = dialog.getByRole("checkbox", { name: /AI Tailoring/i });
  await expect(checkbox).toBeVisible();
  await expect(checkbox).not.toBeChecked();
  await expect(dialog).toContainText(runtime.aiModel);
  await checkbox.check();
  await dialog.getByRole("button", { name: "Regenerate Revision 2" }).click();
  await expect(dialog).toHaveCount(0);
}

async function fetchDetail(request: APIRequestContext, taskId: string) {
  const response = await request.get(`/api/tasks/${taskId}`);
  expect(response.status()).toBe(200);
  return response.json();
}

test.beforeEach(async () => {
  resetAiE2eDatabase();
  await resetFakeAi();
});

test.describe("AI Tailoring on the AI-configured app instance", () => {
  test("shows AI availability and model without credentials, tailors every Artifact on Regenerate with AI Tailoring, and records applied metadata", async ({
    page,
    request,
  }) => {
    const statusResponse = await request.get("/api/ai/status");
    expect(statusResponse.status()).toBe(200);
    const status = await statusResponse.json();
    expect(status).toEqual({ available: true, model: runtime.aiModel });
    expect(Object.keys(status).sort()).toEqual(["available", "model"]);
    const statusText = JSON.stringify(status);
    expect(statusText).not.toContain(runtime.aiApiKey);
    expect(statusText).not.toContain(runtime.fakeAiBaseUrl);

    await page.goto("/");
    await expect(page.locator(`header [aria-label="AI available: ${runtime.aiModel}"]`)).toBeVisible();
    await expect(page.getByText(`AI available · ${runtime.aiModel}`)).toBeVisible();
    const dashboardHtml = await page.content();
    expect(dashboardHtml).not.toContain(runtime.aiApiKey);
    expect(dashboardHtml).not.toContain(runtime.fakeAiBaseUrl);

    await loadQuickSeed(page);
    const taskId = taskIdFromUrl(page);
    const initial = await fetchDetail(request, taskId);
    expect(initial.latestRevisionNumber).toBe(1);
    expect(initial.latestRevision.aiTailoring.outcome).toBe("not_requested");

    await regenerateTrigger(page).click();
    const dialog = regenerateDialog(page);
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText("Optional · Model");
    const checkbox = dialog.getByRole("checkbox", { name: /AI Tailoring/i });
    await expect(checkbox).toBeVisible();
    await expect(checkbox).not.toBeChecked();
    await expect(dialog).toContainText(runtime.aiModel);
    await expect(dialog.getByRole("button", { name: "Cancel", exact: true })).toBeFocused();
    await checkbox.check();
    await expect(checkbox).toBeChecked();
    const submitButton = dialog.getByRole("button", { name: "Regenerate Revision 2" });
    await expect(submitButton).toBeEnabled();

    const [regenerateRequest] = await Promise.all([
      page.waitForRequest(
        (req) => req.method() === "POST" && /\/api\/tasks\/[^/]+\/revisions$/.test(req.url()),
      ),
      submitButton.click(),
    ]);
    expect(JSON.parse(regenerateRequest.postData() ?? "{}")).toEqual({ aiTailoring: true });
    await expect(dialog).toHaveCount(0);
    await expect(liveAnnouncement(page)).toHaveText(
      "Output Pack regenerated as Revision 2 for Quick Change.",
    );
    await expect(taskStatus(page)).toContainText("Revision 2 · Regenerated");
    await expect(fallbackNotice(page)).toHaveCount(0);

    // The tailored Artifact is visible in the Output Pack and structurally valid.
    await expect(artifactNavigator(page).getByRole("button")).toHaveCount(8);
    await expect(
      pane(page).getByRole("heading", { level: 1, name: "Task Brief" }),
    ).toBeVisible();
    await expect(pane(page)).toContainText("AI-tailored narrative for task-brief");
    await expect(pane(page).getByRole("heading", { name: "Tailored Detail" })).toBeVisible();
    await artifactNavigator(page).getByRole("button", { name: /Sizing Rationale/ }).click();
    await expect(
      pane(page).getByRole("heading", { level: 1, name: "Sizing Rationale" }),
    ).toBeVisible();
    await expect(pane(page)).toContainText("AI-tailored narrative for sizing-rationale");

    // Server state records full applied metadata, preserving structure and catalog order.
    const regenerated = await fetchDetail(request, taskId);
    expect(regenerated).toMatchObject({
      id: initial.id,
      title: initial.title,
      rawRequest: initial.rawRequest,
      desiredOutcome: initial.desiredOutcome,
      requester: initial.requester,
      affectedSystems: initial.affectedSystems,
      constraints: initial.constraints,
      factorScores: initial.factorScores,
      totalScore: initial.totalScore,
      tierRecommendation: initial.tierRecommendation,
      tierOverride: initial.tierOverride,
      effectiveTier: initial.effectiveTier,
      latestRevisionNumber: 2,
      packTierMismatch: false,
    });
    expect(regenerated.latestRevision.source).toBe("regenerated");
    expect(regenerated.latestRevision.aiTailoring).toEqual({
      requested: true,
      outcome: "applied",
      model: runtime.aiModel,
      tailoredKeys: CORE_KEYS,
      fallenBackKeys: [],
      message: "All 8 Artifacts tailored.",
    });
    expect(regenerated.latestRevision.artifacts.map((artifact: { key: string }) => artifact.key)).toEqual(
      CORE_KEYS,
    );
    for (const artifact of regenerated.latestRevision.artifacts as Array<{
      key: string;
      title: string;
      group: string;
      position: number;
      markdown: string;
    }>) {
      const definition = getArtifactDefinition(artifact.key);
      expect(definition).toBeDefined();
      if (!definition) continue;
      expect(artifact.title).toBe(definition.title);
      expect(artifact.group).toBe(definition.group);
      expect(artifact.position).toBe(definition.position);
      expect(validateStructure(artifact.markdown, definition).ok, artifact.key).toBe(true);
      expect(artifact.markdown).toContain(`AI-tailored narrative for ${artifact.key}`);
      expect(artifact.markdown).toContain("### Tailored Detail");
    }
    const serializedDetail = JSON.stringify(regenerated);
    expect(serializedDetail).not.toContain(runtime.aiApiKey);
    expect(serializedDetail).not.toContain(runtime.fakeAiBaseUrl);
    expect(regenerated.auditTrail.at(-1)).toMatchObject({
      type: "pack_generated",
      revisionNumber: 2,
      details: { source: "regenerated", aiOutcome: "applied" },
    });

    // The fake provider saw one request per Artifact in catalog order with the configured model and key only in headers.
    const providerRequests = await getFakeAiRequests();
    expect(providerRequests).toHaveLength(8);
    expect(
      providerRequests.map((entry) =>
        entry.body.messages?.find((message) => message.role === "user")?.content.match(
          /^Artifact key: ([a-z0-9-]+)$/m,
        )?.[1],
      ),
    ).toEqual(CORE_KEYS);
    for (const providerRequest of providerRequests) {
      expect(providerRequest.headers.authorization).toBe(`Bearer ${runtime.aiApiKey}`);
      expect(providerRequest.body.model).toBe(runtime.aiModel);
      const userPrompt =
        providerRequest.body.messages?.find((message) => message.role === "user")?.content ?? "";
      expect(userPrompt).toContain(initial.rawRequest);
      expect(userPrompt).toContain("Total score: 2 / 21");
      expect(userPrompt).toContain("Tier Recommendation: Quick Change");
      expect(userPrompt).toContain("Effective Tier: Quick Change");
    }

    // Revisions list shows full AI metadata for both the tailored and deterministic Revisions.
    await page.getByRole("tab", { name: "Revisions" }).click();
    const items = revisionItems(page);
    await expect(items).toHaveCount(2);
    await expect(items.nth(0)).toContainText("Revision 2");
    await expect(items.nth(0)).toContainText(/Current/i);
    await expect(items.nth(0)).toContainText("Applied");
    await expect(items.nth(0)).toContainText(runtime.aiModel);
    await expect(items.nth(0)).toContainText("Tailored Artifacts:");
    await expect(items.nth(0)).toContainText("task-brief");
    await expect(items.nth(0)).toContainText("review-checklist");
    await expect(items.nth(0)).toContainText("Fallen-back Artifacts: None");
    await expect(items.nth(0)).toContainText("All 8 Artifacts tailored.");
    await expect(items.nth(1)).toContainText("Not requested");
    await expect(items.nth(1)).toContainText("Tailored Artifacts: None");
    await expect(items.nth(1)).toContainText("Fallen-back Artifacts: None");

    // Persistence: after a reload the task, model pill, tailored content, and metadata remain.
    await page.reload();
    await expect(page.locator(`header [aria-label="AI available: ${runtime.aiModel}"]`)).toBeVisible();
    await expect(taskStatus(page)).toContainText("Revision 2 · Regenerated");
    await page.getByRole("tab", { name: "Output Pack" }).click();
    await expect(pane(page)).toContainText("AI-tailored narrative for task-brief");
    await expect(fallbackNotice(page)).toHaveCount(0);
  });

  test("shows a persistent amber fallback notice for a partially tailored Revision, keeps only the invalid Artifact deterministic, and hides the notice while viewing an earlier Revision", async ({
    page,
    request,
  }) => {
    await configureFakeAi({
      failKeys: ["impact-checklist"],
      failureKind: "invalid_structure",
    });
    await loadQuickSeed(page);
    const taskId = taskIdFromUrl(page);
    const initial = await fetchDetail(request, taskId);

    await openRegenerateWithAi(page);
    await expect(liveAnnouncement(page)).toHaveText(
      "Output Pack regenerated as Revision 2 for Quick Change.",
    );

    const notice = fallbackNotice(page);
    await expect(notice).toBeVisible();
    await expect(notice).toHaveClass(/bg-caution-surface/);
    await expect(notice).toContainText("some Artifacts");
    await expect(notice).toContainText("impact-checklist");
    await expect(notice).toContainText(runtime.aiModel);

    // Server state: partial_fallback with catalog-ordered keys and deterministic content only for the failed Artifact.
    const regenerated = await fetchDetail(request, taskId);
    const expectedTailored = CORE_KEYS.filter((key) => key !== "impact-checklist");
    expect(regenerated.latestRevision.aiTailoring).toEqual({
      requested: true,
      outcome: "partial_fallback",
      model: runtime.aiModel,
      tailoredKeys: expectedTailored,
      fallenBackKeys: ["impact-checklist"],
      message: "7 of 8 Artifacts tailored; 1 fell back to deterministic content.",
    });
    expect(regenerated.latestRevision.artifacts.map((artifact: { key: string }) => artifact.key)).toEqual(
      CORE_KEYS,
    );
    expect(regenerated).toMatchObject({
      totalScore: initial.totalScore,
      tierRecommendation: initial.tierRecommendation,
      effectiveTier: initial.effectiveTier,
      tierOverride: initial.tierOverride,
      packTierMismatch: false,
    });
    for (const artifact of regenerated.latestRevision.artifacts as Array<{
      key: string;
      title: string;
      group: string;
      position: number;
      markdown: string;
    }>) {
      const deterministic = initial.latestRevision.artifacts.find(
        (base: { key: string }) => base.key === artifact.key,
      );
      expect(artifact.title).toBe(deterministic.title);
      expect(artifact.group).toBe(deterministic.group);
      expect(artifact.position).toBe(deterministic.position);
      if (artifact.key === "impact-checklist") {
        expect(artifact.markdown).toBe(deterministic.markdown);
        expect(artifact.markdown).not.toContain("AI-tailored narrative");
      } else {
        expect(artifact.markdown).toContain(`AI-tailored narrative for ${artifact.key}`);
      }
    }

    // Output Pack remains complete: all eight Artifacts, deterministic content for the fallen-back one.
    await expect(artifactNavigator(page).getByRole("button")).toHaveCount(8);
    await artifactNavigator(page).getByRole("button", { name: /Impact Checklist/ }).click();
    await expect(
      pane(page).getByRole("heading", { level: 1, name: "Impact Checklist" }),
    ).toBeVisible();
    await expect(pane(page)).not.toContainText("AI-tailored narrative for impact-checklist");
    await artifactNavigator(page).getByRole("button", { name: /Task Brief/ }).click();
    await expect(pane(page)).toContainText("AI-tailored narrative for task-brief");

    // Revisions list shows outcome, model, tailored keys, and fallen-back keys.
    await page.getByRole("tab", { name: "Revisions" }).click();
    const currentItem = revisionItems(page).nth(0);
    await expect(currentItem).toContainText("Partially tailored with Fallback");
    await expect(currentItem).toContainText(runtime.aiModel);
    await expect(currentItem).toContainText("Tailored Artifacts:");
    await expect(currentItem).toContainText("task-brief");
    await expect(currentItem).toContainText("Fallen-back Artifacts:");
    await expect(currentItem).toContainText("impact-checklist");

    // The notice persists across reload for the current Revision.
    await page.reload();
    await expect(fallbackNotice(page)).toBeVisible();
    await expect(fallbackNotice(page)).toContainText("impact-checklist");

    // Viewing an earlier Revision hides the current Revision's fallback notice, then returning restores it.
    await page.getByRole("tab", { name: "Revisions" }).click();
    await revisionItems(page)
      .nth(1)
      .getByRole("button", { name: "View Revision 1" })
      .click();
    await expect(page.getByRole("region", { name: "Read-only Revision" })).toBeVisible();
    await expect(fallbackNotice(page)).toHaveCount(0);
    await page.getByRole("button", { name: "Back to current" }).click();
    await expect(fallbackNotice(page)).toBeVisible();
  });

  test("shows a persistent fallback notice when the AI Provider fails for every Artifact while the complete Deterministic Pack remains", async ({
    page,
    request,
  }) => {
    await configureFakeAi({ mode: "http_error" });
    await loadQuickSeed(page);
    const taskId = taskIdFromUrl(page);
    const initial = await fetchDetail(request, taskId);

    await openRegenerateWithAi(page);
    await expect(liveAnnouncement(page)).toHaveText(
      "Output Pack regenerated as Revision 2 for Quick Change.",
    );

    const notice = fallbackNotice(page);
    await expect(notice).toBeVisible();
    await expect(notice).toHaveClass(/bg-caution-surface/);
    await expect(notice).toContainText("all Artifacts");
    await expect(notice).toContainText(runtime.aiModel);
    await expect(notice).toContainText("task-brief");
    await expect(notice).toContainText("review-checklist");

    const regenerated = await fetchDetail(request, taskId);
    expect(regenerated.latestRevision.aiTailoring).toEqual({
      requested: true,
      outcome: "fallback",
      model: runtime.aiModel,
      tailoredKeys: [],
      fallenBackKeys: CORE_KEYS,
      message: "All 8 Artifacts fell back to deterministic content.",
    });
    // The complete deterministic pack is byte-identical to deterministic Generation.
    expect(regenerated.latestRevision.artifacts).toEqual(initial.latestRevision.artifacts);
    expect(regenerated.latestRevision.artifacts).toHaveLength(8);
    expect(regenerated).toMatchObject({
      totalScore: initial.totalScore,
      effectiveTier: initial.effectiveTier,
      tierOverride: initial.tierOverride,
      latestRevisionNumber: 2,
      packTierMismatch: false,
    });

    await expect(artifactNavigator(page).getByRole("button")).toHaveCount(8);
    await expect(pane(page).getByRole("heading", { level: 1, name: "Task Brief" })).toBeVisible();
    await expect(pane(page)).not.toContainText("AI-tailored narrative");

    await page.getByRole("tab", { name: "Revisions" }).click();
    const currentItem = revisionItems(page).nth(0);
    await expect(currentItem).toContainText("Fallback to Deterministic Pack");
    await expect(currentItem).toContainText("Tailored Artifacts: None");
    await expect(currentItem).toContainText("Fallen-back Artifacts:");
    await expect(currentItem).toContainText("task-brief");
    await expect(currentItem).toContainText("review-checklist");

    await page.reload();
    await expect(fallbackNotice(page)).toBeVisible();
    await expect(fallbackNotice(page)).toContainText("all Artifacts");
    await expect(taskStatus(page)).toContainText("Revision 2 · Regenerated");
  });

  test("keeps the Regenerate dialog open with an inline error when AI becomes unavailable after the dialog opened", async ({
    page,
    request,
  }) => {
    await loadQuickSeed(page);
    const taskId = taskIdFromUrl(page);
    const before = await fetchDetail(request, taskId);

    await page.route(/\/api\/tasks\/[^/]+\/revisions$/, async (route) => {
      if (route.request().method() !== "POST") {
        await route.continue();
        return;
      }
      await route.fulfill({
        status: 409,
        contentType: "application/json",
        body: JSON.stringify({
          code: "AI_UNAVAILABLE",
          message: "AI Tailoring is not available because the AI Provider is not configured.",
        }),
      });
    });

    await regenerateTrigger(page).click();
    const dialog = regenerateDialog(page);
    await expect(dialog).toBeVisible();
    const checkbox = dialog.getByRole("checkbox", { name: /AI Tailoring/i });
    await expect(checkbox).toBeVisible();
    await checkbox.check();
    const submitButton = dialog.getByRole("button", { name: "Regenerate Revision 2" });
    await submitButton.click();

    await expect(dialog.getByRole("alert")).toContainText(
      "AI Tailoring is not available because the AI Provider is not configured.",
    );
    await expect(dialog).toBeVisible();
    await expect(submitButton).toBeEnabled();
    await expect(checkbox).toBeEnabled();
    await expect(taskStatus(page)).toContainText("Revision 1 · Generated");
    expect(await fetchDetail(request, taskId)).toEqual(before);
    // The in-dialog alert is the single announcement; the global live region is not duplicated.
    await expect(liveAnnouncement(page)).not.toContainText("Could not regenerate");

    // Escape still closes the dialog and returns focus to the trigger.
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(regenerateTrigger(page)).toBeFocused();
    await page.unroute(/\/api\/tasks\/[^/]+\/revisions$/);
  });
});
