import { expect, test, type Page } from "@playwright/test";

import { resetE2eDatabase } from "./support/database";

const QUICK_TITLE = "Add delivery-window to click-and-collect confirmation email";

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

const QUICK_PACK_KEYS = CORE_KEYS;
const STANDARD_PACK_KEYS = [...CORE_KEYS, ...STANDARD_KEYS];

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

async function loadSeedFromMenu(page: Page, title: string): Promise<void> {
  await page.goto("/");
  await page.getByRole("button", { name: "Load example" }).click();
  await page.getByRole("menuitem", { name: new RegExp(escapeRegExp(title)) }).click();
  await expect(page).toHaveURL(/\/tasks\/[0-9a-f-]+$/i);
  await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
}

function taskIdFromUrl(page: Page): string {
  const id = new URL(page.url()).pathname.split("/").filter(Boolean).at(-1);
  if (!id) {
    throw new Error(`Could not read the Task id from ${page.url()}`);
  }
  return id;
}

function pane(page: Page) {
  return page.getByRole("region", { name: /^Artifact: / });
}

function artifactNavigator(page: Page) {
  return page.getByRole("navigation", { name: "Artifact navigator" });
}

function taskStatus(page: Page) {
  return page.getByRole("group", { name: "Task status" });
}

function mismatchBanner(page: Page) {
  return page.getByRole("status", { name: "Output Pack Tier mismatch" });
}

function liveAnnouncement(page: Page) {
  return page.locator('[role="status"][aria-live="polite"]');
}

function regenerateTrigger(page: Page) {
  return page.getByRole("button", { name: "Regenerate", exact: true });
}

function regenerateDialog(page: Page) {
  return page.getByRole("dialog", { name: /Regenerate Revision \d+\?/ });
}

function discardDialog(page: Page) {
  return page.getByRole("dialog", { name: "Discard unsaved changes?" });
}

function revisionsPanel(page: Page) {
  return page.getByRole("region", { name: "Revisions" });
}

function revisionItems(page: Page) {
  return revisionsPanel(page)
    .getByRole("list", { name: "Revision history" })
    .getByRole("listitem");
}

function readOnlyBanner(page: Page) {
  return page.getByRole("region", { name: "Read-only Revision" });
}

function editor(page: Page) {
  return pane(page).getByLabel("Markdown");
}

function editButton(page: Page) {
  return pane(page).getByRole("button", { name: "Edit", exact: true });
}

test.beforeEach(() => {
  resetE2eDatabase();
});

test.describe("Regeneration and pack/Tier reconciliation", () => {
  test("overrides the Tier, shows the mismatch banner, cancels Regeneration without changes, then confirms a new Revision with the Standard Change Artifacts and clears the mismatch", async ({
    page,
    request,
  }) => {
    await loadSeedFromMenu(page, QUICK_TITLE);
    const taskId = taskIdFromUrl(page);
    const initial = await (await request.get(`/api/tasks/${taskId}`)).json();
    expect(initial.latestRevisionNumber).toBe(1);
    expect(initial.latestRevision.artifacts).toHaveLength(8);

    // Override the effective Tier to Standard Change through the Overview dialog.
    await page.getByRole("tab", { name: "Overview" }).click();
    const sizing = page.getByRole("region", { name: "Right-sizing" });
    await sizing.getByRole("button", { name: "Change tier" }).click();
    const changeTierDialog = page.getByRole("dialog", { name: "Change tier" });
    await changeTierDialog.getByLabel("Tier", { exact: true }).selectOption("standard-change");
    await changeTierDialog
      .getByLabel("Justification", { exact: true })
      .fill("Cross-team partner contract needs the Standard Change Artifacts.");
    await changeTierDialog.getByRole("button", { name: "Save tier" }).click();
    await expect(changeTierDialog).toHaveCount(0);

    const mismatch = mismatchBanner(page);
    await expect(mismatch).toBeVisible();
    await expect(mismatch).toContainText("generated for Quick Change");
    await expect(mismatch).toContainText("effective Tier is Standard Change");
    await expect(taskStatus(page)).toContainText("Revision 1 · Generated");
    await expect(taskStatus(page)).toContainText("Pack Tier: Quick Change");
    await expect(taskStatus(page)).toContainText("Tier Override");
    await expect(taskStatus(page).getByText("Standard Change", { exact: true })).toBeVisible();

    const beforeRegeneration = await (await request.get(`/api/tasks/${taskId}`)).json();
    expect(beforeRegeneration.effectiveTier).toBe("standard-change");
    expect(beforeRegeneration.packTierMismatch).toBe(true);
    expect(beforeRegeneration.latestRevisionNumber).toBe(1);

    await page.getByRole("tab", { name: "Output Pack" }).click();
    await expect(artifactNavigator(page).getByRole("button")).toHaveCount(8);

    const trigger = regenerateTrigger(page);
    await trigger.click();
    let dialog = regenerateDialog(page);
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText("new Revision");
    await expect(dialog).toContainText("Revision 2");
    await expect(dialog).toContainText("source: Regenerated");
    await expect(dialog).toContainText("current Intake and effective Tier");
    await expect(dialog).toContainText("Earlier Revisions are kept intact");
    await expect(dialog).toContainText("including any Tier Override) are not changed");
    await expect(dialog).toContainText("Not requested · Deterministic Pack");
    await expect(dialog.getByRole("checkbox")).toHaveCount(0);
    // This default instance has no AI configuration, so no AI Tailoring toggle is shown.
    const cancelButton = dialog.getByRole("button", { name: "Cancel", exact: true });
    await expect(cancelButton).toBeFocused();
    await expect(
      dialog.getByRole("button", { name: "Regenerate Revision 2" }),
    ).toBeEnabled();

    // Escape cancels: nothing is written and focus returns to the trigger.
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(trigger).toBeFocused();
    expect(await (await request.get(`/api/tasks/${taskId}`)).json()).toEqual(
      beforeRegeneration,
    );

    // The Cancel button also closes without writing anything.
    await trigger.click();
    dialog = regenerateDialog(page);
    await expect(dialog).toBeVisible();
    await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(dialog).toHaveCount(0);
    await expect(trigger).toBeFocused();
    expect(await (await request.get(`/api/tasks/${taskId}`)).json()).toEqual(
      beforeRegeneration,
    );

    // Confirm with a delayed real POST so the loading state is observable.
    let delayed = false;
    const regenerateRequests: Array<{ method: string; body: string }> = [];
    await page.route(/\/api\/tasks\/[^/]+\/revisions$/, async (route) => {
      const request = route.request();
      if (request.method() !== "POST") {
        await route.continue();
        return;
      }
      regenerateRequests.push({ method: request.method(), body: request.postData() ?? "" });
      if (!delayed) {
        delayed = true;
        await new Promise((resolve) => setTimeout(resolve, 300));
      }
      await route.continue();
    });
    await trigger.click();
    dialog = regenerateDialog(page);
    await dialog.getByRole("button", { name: "Regenerate Revision 2" }).click();
    const regeneratingButton = dialog.getByRole("button", { name: "Regenerating…" });
    await expect(regeneratingButton).toBeVisible();
    await expect(regeneratingButton).toBeDisabled();
    await expect(dialog).toHaveCount(0);
    await page.unroute(/\/api\/tasks\/[^/]+\/revisions$/);
    expect(delayed).toBe(true);
    expect(regenerateRequests).toHaveLength(1);
    expect(regenerateRequests[0].method).toBe("POST");
    expect(JSON.parse(regenerateRequests[0].body)).toEqual({ aiTailoring: false });

    // Success updates the workspace, announces via the live region, and keeps focus returning.
    await expect(liveAnnouncement(page)).toHaveText(
      "Output Pack regenerated as Revision 2 for Standard Change.",
    );
    await expect(trigger).toBeFocused();
    await expect(taskStatus(page)).toContainText("Revision 2 · Regenerated");
    await expect(taskStatus(page)).toContainText("Pack Tier: Standard Change");
    await expect(taskStatus(page).getByText("Standard Change", { exact: true })).toBeVisible();
    await expect(taskStatus(page)).toContainText("Tier Override");
    await expect(mismatchBanner(page)).toHaveCount(0);

    // The new Output Pack is current with the 17 Standard Change Artifacts.
    await expect(page.getByRole("tab", { name: "Output Pack" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await expect(readOnlyBanner(page)).toHaveCount(0);
    const navigator = artifactNavigator(page);
    await expect(navigator.getByRole("button")).toHaveCount(17);
    await expect(navigator).toContainText("9");
    await expect(pane(page).getByRole("heading", { level: 1, name: "Task Brief" })).toBeVisible();
    await expect(pane(page).getByText("Markdown · Revision 2")).toBeVisible();

    await navigator.getByRole("button", { name: /Sizing Rationale/ }).click();
    await expect(
      pane(page).getByRole("heading", { level: 1, name: "Sizing Rationale" }),
    ).toBeVisible();
    await expect(pane(page)).toContainText("Total score: 2 / 21");
    await expect(pane(page)).toContainText("Tier Override: Standard Change");
    await expect(pane(page)).toContainText(
      "Cross-team partner contract needs the Standard Change Artifacts.",
    );

    // Server state: new regenerated Revision, untouched Intake/override/effective Tier, earlier Revision byte-identical.
    const afterRegeneration = await (await request.get(`/api/tasks/${taskId}`)).json();
    expect(afterRegeneration).toMatchObject({
      id: initial.id,
      title: initial.title,
      rawRequest: initial.rawRequest,
      desiredOutcome: initial.desiredOutcome,
      requester: initial.requester,
      affectedSystems: initial.affectedSystems,
      constraints: initial.constraints,
      factorScores: initial.factorScores,
      totalScore: initial.totalScore,
      tierRecommendation: "quick-change",
      tierOverride: beforeRegeneration.tierOverride,
      effectiveTier: "standard-change",
      latestRevisionNumber: 2,
      packTierMismatch: false,
      createdAt: initial.createdAt,
    });
    expect(afterRegeneration.latestRevision).toMatchObject({
      taskId: initial.id,
      number: 2,
      source: "regenerated",
      baseRevisionNumber: null,
      packTier: "standard-change",
      createdAt: afterRegeneration.updatedAt,
      aiTailoring: initial.latestRevision.aiTailoring,
    });
    expect(
      afterRegeneration.latestRevision.artifacts.map((artifact: { key: string }) => artifact.key),
    ).toEqual(STANDARD_PACK_KEYS);
    expect(afterRegeneration.latestRevision.artifacts).toHaveLength(17);
    expect(afterRegeneration.revisions.map((revision: { number: number }) => revision.number)).toEqual([
      2, 1,
    ]);
    expect(afterRegeneration.revisions[0]).toMatchObject({
      number: 2,
      source: "regenerated",
      baseRevisionNumber: null,
      packTier: "standard-change",
      aiTailoring: initial.latestRevision.aiTailoring,
    });
    expect(afterRegeneration.revisions.slice(1)).toEqual(beforeRegeneration.revisions);
    expect(afterRegeneration.auditTrail.slice(0, -1)).toEqual(beforeRegeneration.auditTrail);
    expect(afterRegeneration.auditTrail.at(-1)).toMatchObject({
      taskId: initial.id,
      type: "pack_generated",
      timestamp: afterRegeneration.updatedAt,
      revisionNumber: 2,
      details: {
        revisionNumber: 2,
        packTier: "standard-change",
        source: "regenerated",
        aiOutcome: "not_requested",
      },
    });
    expect(await (await request.get(`/api/tasks/${taskId}/revisions/1`)).json()).toEqual(
      beforeRegeneration.latestRevision,
    );

    // Revisions list is newest-first and shows the Regenerated Revision as current.
    await page.getByRole("tab", { name: "Revisions" }).click();
    const items = revisionItems(page);
    await expect(items).toHaveCount(2);
    await expect(items.nth(0)).toContainText("Revision 2");
    await expect(items.nth(0)).toContainText(/Current/i);
    await expect(items.nth(0)).toContainText(/Regenerated/i);
    await expect(items.nth(0)).toContainText("Standard Change");
    await expect(items.nth(0)).toContainText(/Not requested/i);
    await expect(items.nth(0)).not.toContainText("Base Revision");
    await expect(items.nth(1)).toContainText("Revision 1");
    await expect(items.nth(1)).toContainText(/Generated/i);
    await expect(items.nth(1)).toContainText("Quick Change");

    // The Audit Trail records pack_generated for the Regeneration.
    await page.getByRole("tab", { name: "Overview" }).click();
    const audit = page.getByRole("region", { name: "Audit Trail" });
    const events = audit.getByRole("list", { name: "Audit Trail timeline" }).getByRole("listitem");
    await expect(events).toHaveCount(beforeRegeneration.auditTrail.length + 1);
    const regenerationEvent = events.last();
    await expect(regenerationEvent).toContainText("pack_generated");
    await expect(regenerationEvent).toContainText("Output Pack generated");
    await expect(regenerationEvent).toContainText("Revision 2");
    await expect(regenerationEvent).toContainText("Pack Tier: Standard Change");
    await expect(regenerationEvent).toContainText("Source: Regenerated");
    await expect(regenerationEvent).toContainText("AI Tailoring: Not requested");
  });

  test("guards unsaved editor changes before Regenerate: Keep editing preserves the draft with no dialog or request, while discarding abandons edits and Regenerates", async ({
    page,
    request,
  }) => {
    await loadSeedFromMenu(page, QUICK_TITLE);
    const taskId = taskIdFromUrl(page);
    const initial = await (await request.get(`/api/tasks/${taskId}`)).json();

    let regenerateRequests = 0;
    page.on("request", (request) => {
      if (request.method() === "POST" && /\/api\/tasks\/[^/]+\/revisions$/.test(request.url())) {
        regenerateRequests += 1;
      }
    });

    await editButton(page).click();
    const textarea = editor(page);
    const draft = "# Unsaved Brief\n\nShould not survive Regeneration.";
    await textarea.fill(draft);
    await expect(
      pane(page).getByRole("region", { name: "Live preview" }).getByRole("heading", {
        level: 1,
        name: "Unsaved Brief",
      }),
    ).toBeVisible();

    const trigger = regenerateTrigger(page);
    await trigger.click();
    let discard = discardDialog(page);
    await expect(discard).toBeVisible();
    await expect(discard).toContainText("Task Brief");
    await expect(discard).toContainText("opening the Regenerate dialog");
    await expect(discard.getByRole("button", { name: "Keep editing" })).toBeFocused();
    await expect(regenerateDialog(page)).toHaveCount(0);

    // Cancelling the guard leaves the editor text and workspace intact with no request.
    await discard.getByRole("button", { name: "Keep editing" }).click();
    await expect(discard).toHaveCount(0);
    await expect(regenerateDialog(page)).toHaveCount(0);
    await expect(textarea).toBeVisible();
    await expect(textarea).toHaveValue(draft);
    await expect(editButton(page)).toHaveAttribute("aria-pressed", "true");
    await expect(pane(page).getByText("Unsaved Brief", { exact: true }).first()).toBeVisible();
    await expect(taskStatus(page)).toContainText("Revision 1 · Generated");
    expect(regenerateRequests).toBe(0);
    expect(await (await request.get(`/api/tasks/${taskId}`)).json()).toEqual(initial);

    // Confirming the discard abandons edits and opens the Regenerate confirmation.
    await trigger.click();
    discard = discardDialog(page);
    await expect(discard).toBeVisible();
    await discard.getByRole("button", { name: "Discard changes" }).click();
    await expect(discard).toHaveCount(0);
    const dialog = regenerateDialog(page);
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText("Revision 2");
    // The editor is closed; the draft was abandoned client-side without creating an edited Revision.
    await expect(editor(page)).toHaveCount(0);
    await dialog.getByRole("button", { name: "Regenerate Revision 2" }).click();
    await expect(dialog).toHaveCount(0);

    await expect(liveAnnouncement(page)).toHaveText(
      "Output Pack regenerated as Revision 2 for Quick Change.",
    );
    await expect(taskStatus(page)).toContainText("Revision 2 · Regenerated");
    await expect(pane(page).getByRole("heading", { level: 1, name: "Task Brief" })).toBeVisible();
    await expect(pane(page).getByText("Should not survive Regeneration.")).toHaveCount(0);
    await expect(editButton(page)).toBeEnabled();
    expect(regenerateRequests).toBe(1);

    const after = await (await request.get(`/api/tasks/${taskId}`)).json();
    expect(after.latestRevisionNumber).toBe(2);
    expect(after.revisions.map((revision: { source: string }) => revision.source)).toEqual([
      "regenerated",
      "generated",
    ]);
    expect(after.auditTrail.map((event: { type: string }) => event.type)).toEqual([
      "task_created",
      "pack_generated",
      "pack_generated",
    ]);
    expect(after.latestRevision.artifacts).toEqual(initial.latestRevision.artifacts);
  });

  test("regenerates from a read-only earlier Revision after announcing the new latest Revision number, returning to the new current Output Pack", async ({
    page,
    request,
  }) => {
    await loadSeedFromMenu(page, QUICK_TITLE);
    const taskId = taskIdFromUrl(page);
    const initial = await (await request.get(`/api/tasks/${taskId}`)).json();

    const editResponse = await request.post(
      `/api/tasks/${taskId}/artifacts/task-brief/edit`,
      { data: { markdown: "# Edited Task Brief\n\n## Notes\n\nRevision 2 body." } },
    );
    expect(editResponse.status()).toBe(200);
    const beforeRegeneration = await (await request.get(`/api/tasks/${taskId}`)).json();
    expect(beforeRegeneration.latestRevisionNumber).toBe(2);

    await page.reload();
    await expect(taskStatus(page)).toContainText("Revision 2 · Edited");
    await page.getByRole("tab", { name: "Revisions" }).click();
    await expect(revisionItems(page)).toHaveCount(2);
    await revisionItems(page)
      .nth(1)
      .getByRole("button", { name: /View Revision 1/i })
      .click();
    await expect(readOnlyBanner(page)).toBeVisible();
    await expect(pane(page).getByRole("heading", { level: 1, name: "Task Brief" })).toBeVisible();

    await regenerateTrigger(page).click();
    const dialog = regenerateDialog(page);
    await expect(dialog).toBeVisible();
    // The new Revision is always the latest Revision + 1, not the earlier Revision being viewed.
    await expect(dialog).toContainText("Revision 3");
    await expect(dialog.getByRole("button", { name: "Regenerate Revision 3" })).toBeEnabled();
    await dialog.getByRole("button", { name: "Regenerate Revision 3" }).click();
    await expect(dialog).toHaveCount(0);

    await expect(liveAnnouncement(page)).toHaveText(
      "Output Pack regenerated as Revision 3 for Quick Change.",
    );
    await expect(page.getByRole("tab", { name: "Output Pack" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await expect(readOnlyBanner(page)).toHaveCount(0);
    await expect(taskStatus(page)).toContainText("Revision 3 · Regenerated");
    await expect(taskStatus(page)).toContainText("Pack Tier: Quick Change");
    await expect(pane(page).getByRole("heading", { level: 1, name: "Task Brief" })).toBeVisible();
    await expect(pane(page).getByText("Revision 2 body.")).toHaveCount(0);
    await expect(pane(page).getByText("Markdown · Revision 3")).toBeVisible();
    await expect(artifactNavigator(page).getByRole("button")).toHaveCount(8);

    const after = await (await request.get(`/api/tasks/${taskId}`)).json();
    expect(after).toMatchObject({
      id: initial.id,
      latestRevisionNumber: 3,
      packTierMismatch: false,
      effectiveTier: "quick-change",
      tierOverride: null,
    });
    expect(after.latestRevision).toMatchObject({
      number: 3,
      source: "regenerated",
      baseRevisionNumber: null,
      packTier: "quick-change",
      createdAt: after.updatedAt,
      aiTailoring: initial.latestRevision.aiTailoring,
    });
    expect(after.latestRevision.artifacts).toEqual(initial.latestRevision.artifacts);
    expect(after.revisions.map((revision: { number: number }) => revision.number)).toEqual([
      3, 2, 1,
    ]);
    expect(after.revisions.map((revision: { source: string }) => revision.source)).toEqual([
      "regenerated",
      "edited",
      "generated",
    ]);
    expect(await (await request.get(`/api/tasks/${taskId}/revisions/2`)).json()).toEqual(
      beforeRegeneration.latestRevision,
    );
    expect(after.auditTrail.at(-1)).toMatchObject({
      type: "pack_generated",
      revisionNumber: 3,
      details: {
        revisionNumber: 3,
        packTier: "quick-change",
        source: "regenerated",
        aiOutcome: "not_requested",
      },
    });
  });

  test("keeps the Revisions view open and updates the list newest-first when Regenerating without a Tier change", async ({
    page,
    request,
  }) => {
    await loadSeedFromMenu(page, QUICK_TITLE);
    const taskId = taskIdFromUrl(page);

    await page.getByRole("tab", { name: "Revisions" }).click();
    await expect(revisionItems(page)).toHaveCount(1);

    await regenerateTrigger(page).click();
    let dialog = regenerateDialog(page);
    await expect(dialog).toBeVisible();
    await dialog.getByRole("button", { name: "Regenerate Revision 2" }).click();
    await expect(dialog).toHaveCount(0);

    await expect(liveAnnouncement(page)).toHaveText(
      "Output Pack regenerated as Revision 2 for Quick Change.",
    );
    await expect(page.getByRole("tab", { name: "Revisions" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await expect(revisionItems(page)).toHaveCount(2);
    await expect(revisionItems(page).nth(0)).toContainText("Revision 2");
    await expect(revisionItems(page).nth(0)).toContainText(/Current/i);
    await expect(revisionItems(page).nth(0)).toContainText(/Regenerated/i);
    await expect(revisionItems(page).nth(0)).toContainText("Quick Change");
    await expect(revisionItems(page).nth(1)).toContainText("Revision 1");
    await expect(revisionItems(page).nth(1)).not.toContainText(/Current/i);
    await expect(revisionItems(page).nth(1)).toContainText(/Generated/i);

    // A second Regeneration without a Tier change still appends Revision 3 with the same Tier.
    await regenerateTrigger(page).click();
    dialog = regenerateDialog(page);
    await expect(dialog).toContainText("Revision 3");
    await dialog.getByRole("button", { name: "Regenerate Revision 3" }).click();
    await expect(dialog).toHaveCount(0);
    await expect(liveAnnouncement(page)).toHaveText(
      "Output Pack regenerated as Revision 3 for Quick Change.",
    );
    await expect(page.getByRole("tab", { name: "Revisions" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await expect(revisionItems(page)).toHaveCount(3);
    await expect(revisionItems(page).nth(0)).toContainText("Revision 3");
    await expect(revisionItems(page).nth(0)).toContainText(/Current/i);
    await expect(revisionItems(page).nth(0)).toContainText(/Regenerated/i);
    await expect(revisionItems(page).nth(1)).toContainText("Revision 2");
    await expect(revisionItems(page).nth(1)).not.toContainText(/Current/i);
    await expect(revisionItems(page).nth(2)).toContainText("Revision 1");

    const detail = await (await request.get(`/api/tasks/${taskId}`)).json();
    expect(detail.latestRevisionNumber).toBe(3);
    expect(detail.revisions.map((revision: { number: number }) => revision.number)).toEqual([
      3, 2, 1,
    ]);
    expect(detail.auditTrail.map((event: { type: string }) => event.type)).toEqual([
      "task_created",
      "pack_generated",
      "pack_generated",
      "pack_generated",
    ]);

    // The header Regenerate action stays usable without horizontal overflow at 375px.
    await page.setViewportSize({ width: 375, height: 812 });
    await expect(regenerateTrigger(page)).toBeVisible();
    const fitsViewport = await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    );
    expect(fitsViewport).toBe(true);
  });

  test("shows inline error handling for a failed Regeneration, keeps the dialog open for retry, then succeeds against the real API", async ({
    page,
    request,
  }) => {
    await loadSeedFromMenu(page, QUICK_TITLE);
    const taskId = taskIdFromUrl(page);
    const before = await (await request.get(`/api/tasks/${taskId}`)).json();

    await regenerateTrigger(page).click();
    const dialog = regenerateDialog(page);
    await expect(dialog).toBeVisible();

    await page.route(/\/api\/tasks\/[^/]+\/revisions$/, async (route) => {
      if (route.request().method() !== "POST") {
        await route.continue();
        return;
      }
      await route.fulfill({
        status: 500,
        contentType: "application/json",
        body: JSON.stringify({ code: "INTERNAL_ERROR", message: "An unexpected error occurred." }),
      });
    });
    const confirmButton = dialog.getByRole("button", { name: "Regenerate Revision 2" });
    await confirmButton.click();
    await expect(dialog.getByRole("alert")).toContainText("An unexpected error occurred.");
    await expect(dialog).toBeVisible();
    await expect(confirmButton).toBeEnabled();
    await expect(dialog.getByRole("button", { name: "Cancel", exact: true })).toBeEnabled();
    // The in-dialog alert is the single announcement; the global live region is not duplicated.
    await expect(liveAnnouncement(page)).not.toContainText("Could not regenerate");
    await expect(taskStatus(page)).toContainText("Revision 1 · Generated");
    expect(await (await request.get(`/api/tasks/${taskId}`)).json()).toEqual(before);
    await page.unroute(/\/api\/tasks\/[^/]+\/revisions$/);

    // Retrying against the real API succeeds and clears the inline error.
    await confirmButton.click();
    await expect(dialog).toHaveCount(0);
    await expect(liveAnnouncement(page)).toHaveText(
      "Output Pack regenerated as Revision 2 for Quick Change.",
    );
    await expect(taskStatus(page)).toContainText("Revision 2 · Regenerated");
    const after = await (await request.get(`/api/tasks/${taskId}`)).json();
    expect(after.latestRevisionNumber).toBe(2);
    expect(after.revisions).toHaveLength(2);
  });
});

test.describe("POST /api/tasks/:id/revisions HTTP contract", () => {
  test("validates strictly, defaults to deterministic Regeneration, returns 409 for aiTailoring true without writes, 404 for unknown Tasks, and appends regenerated Revisions for the effective Tier", async ({
    request,
  }) => {
    const loadResponse = await request.post("/api/examples/quick-change/load");
    expect(loadResponse.status()).toBe(201);
    const created = await loadResponse.json();
    const initialResponse = await request.get(`/api/tasks/${created.id}`);
    expect(initialResponse.status()).toBe(200);
    const initial = await initialResponse.json();

    const invalidCases: Array<{ name: string; data: unknown; fields: string[] }> = [
      { name: "non-boolean string", data: { aiTailoring: "true" }, fields: ["aiTailoring"] },
      { name: "non-boolean number", data: { aiTailoring: 1 }, fields: ["aiTailoring"] },
      { name: "non-boolean array", data: { aiTailoring: [] }, fields: ["aiTailoring"] },
      { name: "unknown field", data: { extra: true }, fields: ["extra"] },
      {
        name: "unknown field with valid aiTailoring",
        data: { aiTailoring: false, extra: "x" },
        fields: ["extra"],
      },
      {
        name: "aggregated failures",
        data: { aiTailoring: "yes", extra: 1 },
        fields: ["aiTailoring", "extra"],
      },
      {
        name: "AI request with an invalid body is still a 400",
        data: { aiTailoring: true, extra: "x" },
        fields: ["extra"],
      },
    ];

    for (const testCase of invalidCases) {
      const response = await request.post(`/api/tasks/${created.id}/revisions`, {
        data: testCase.data,
      });
      expect(response.status(), testCase.name).toBe(400);
      const error = await response.json();
      expect(error.code, testCase.name).toBe("VALIDATION_ERROR");
      expect(typeof error.message, testCase.name).toBe("string");
      expect(Object.keys(error.fields ?? {}).sort(), testCase.name).toEqual(
        [...testCase.fields].sort(),
      );
      for (const field of testCase.fields) {
        expect(error.fields[field], `${testCase.name} → ${field}`).toBeTruthy();
      }
    }

    const malformed = await request.post(`/api/tasks/${created.id}/revisions`, {
      headers: { "Content-Type": "application/json" },
      data: "{ not json",
    });
    expect(malformed.status()).toBe(400);
    expect(await malformed.json()).toMatchObject({
      code: "VALIDATION_ERROR",
      fields: { body: expect.any(String) },
    });

    const nonObject = await request.post(`/api/tasks/${created.id}/revisions`, {
      data: ["aiTailoring"],
    });
    expect(nonObject.status()).toBe(400);
    expect(await nonObject.json()).toMatchObject({
      code: "VALIDATION_ERROR",
      fields: { body: expect.any(String) },
    });

    // Unknown Tasks are 404 after body validation and before the AI availability guard.
    for (const options of [
      {},
      { data: { aiTailoring: false } },
      { data: { aiTailoring: true } },
      { data: { aiTailoring: null } },
    ]) {
      const response = await request.post("/api/tasks/does-not-exist/revisions", options);
      expect(response.status()).toBe(404);
      expect(await response.json()).toEqual({
        code: "NOT_FOUND",
        message: expect.any(String),
      });
    }
    const unknownWithBadBody = await request.post("/api/tasks/does-not-exist/revisions", {
      data: { aiTailoring: "yes" },
    });
    expect(unknownWithBadBody.status()).toBe(400);
    expect(await unknownWithBadBody.json()).toMatchObject({
      code: "VALIDATION_ERROR",
      fields: { aiTailoring: expect.any(String) },
    });

    // Explicit AI Tailoring is rejected with 409 and writes nothing.
    const aiResponse = await request.post(`/api/tasks/${created.id}/revisions`, {
      data: { aiTailoring: true },
    });
    expect(aiResponse.status()).toBe(409);
    expect(await aiResponse.json()).toEqual({
      code: "AI_UNAVAILABLE",
      message: expect.any(String),
    });
    expect(await (await request.get(`/api/tasks/${created.id}`)).json()).toEqual(initial);

    // Override the Tier, then Regenerate with an empty request body (default deterministic).
    const overrideResponse = await request.patch(`/api/tasks/${created.id}/tier`, {
      data: {
        tier: "standard-change",
        justification: "Cross-team partner contract needs the Standard Change Artifacts.",
      },
    });
    expect(overrideResponse.status()).toBe(200);
    const overridden = await overrideResponse.json();
    expect(overridden.effectiveTier).toBe("standard-change");
    expect(overridden.packTierMismatch).toBe(true);

    const regenerateResponse = await request.post(`/api/tasks/${created.id}/revisions`);
    expect(regenerateResponse.status()).toBe(201);
    const regenerated = await regenerateResponse.json();
    expect(regenerated).toMatchObject({
      id: created.id,
      title: initial.title,
      rawRequest: initial.rawRequest,
      desiredOutcome: initial.desiredOutcome,
      requester: initial.requester,
      affectedSystems: initial.affectedSystems,
      constraints: initial.constraints,
      factorScores: initial.factorScores,
      totalScore: initial.totalScore,
      tierRecommendation: initial.tierRecommendation,
      tierOverride: overridden.tierOverride,
      effectiveTier: "standard-change",
      latestRevisionNumber: 2,
      packTierMismatch: false,
      createdAt: initial.createdAt,
    });
    expect(regenerated.updatedAt).toBe(regenerated.latestRevision.createdAt);
    expect(regenerated.latestRevision).toMatchObject({
      taskId: initial.id,
      number: 2,
      source: "regenerated",
      baseRevisionNumber: null,
      packTier: "standard-change",
      createdAt: regenerated.updatedAt,
      aiTailoring: {
        requested: false,
        outcome: "not_requested",
        model: null,
        tailoredKeys: [],
        fallenBackKeys: [],
        message: null,
      },
    });
    expect(
      regenerated.latestRevision.artifacts.map((artifact: { key: string }) => artifact.key),
    ).toEqual(STANDARD_PACK_KEYS);
    expect(regenerated.latestRevision.artifacts).toHaveLength(17);
    expect(regenerated.revisions.map((revision: { number: number }) => revision.number)).toEqual([
      2, 1,
    ]);
    expect(regenerated.revisions[1]).toEqual(initial.revisions[0]);
    expect(regenerated.auditTrail.slice(0, -1)).toEqual(overridden.auditTrail);
    expect(regenerated.auditTrail.at(-1)).toMatchObject({
      taskId: created.id,
      type: "pack_generated",
      timestamp: regenerated.updatedAt,
      revisionNumber: 2,
      details: {
        revisionNumber: 2,
        packTier: "standard-change",
        source: "regenerated",
        aiOutcome: "not_requested",
      },
    });
    expect(await (await request.get(`/api/tasks/${created.id}`)).json()).toEqual(regenerated);
    expect(await (await request.get(`/api/tasks/${created.id}/revisions/1`)).json()).toEqual(
      initial.latestRevision,
    );

    // aiTailoring null is treated as absent and Regenerates the same effective Tier again.
    const nullBodyResponse = await request.post(`/api/tasks/${created.id}/revisions`, {
      data: { aiTailoring: null },
    });
    expect(nullBodyResponse.status()).toBe(201);
    const secondRegeneration = await nullBodyResponse.json();
    expect(secondRegeneration).toMatchObject({
      effectiveTier: "standard-change",
      latestRevisionNumber: 3,
      packTierMismatch: false,
      tierOverride: overridden.tierOverride,
    });
    expect(secondRegeneration.latestRevision).toMatchObject({
      number: 3,
      source: "regenerated",
      baseRevisionNumber: null,
      packTier: "standard-change",
    });
    expect(
      secondRegeneration.latestRevision.artifacts.map((artifact: { key: string }) => artifact.key),
    ).toEqual(STANDARD_PACK_KEYS);
    expect(secondRegeneration.revisions.map((revision: { number: number }) => revision.number)).toEqual([
      3, 2, 1,
    ]);
    expect(await (await request.get(`/api/tasks/${created.id}/revisions/2`)).json()).toEqual(
      regenerated.latestRevision,
    );

    // Clearing the override re-arms the mismatch; Regeneration reconciles back to Quick Change.
    const clearResponse = await request.patch(`/api/tasks/${created.id}/tier`, {
      data: { tier: "quick-change" },
    });
    expect(clearResponse.status()).toBe(200);
    const cleared = await clearResponse.json();
    expect(cleared.tierOverride).toBeNull();
    expect(cleared.effectiveTier).toBe("quick-change");
    expect(cleared.packTierMismatch).toBe(true);
    expect(cleared.latestRevisionNumber).toBe(3);

    const reconciledResponse = await request.post(`/api/tasks/${created.id}/revisions`, {
      data: {},
    });
    expect(reconciledResponse.status()).toBe(201);
    const reconciled = await reconciledResponse.json();
    expect(reconciled).toMatchObject({
      tierOverride: null,
      effectiveTier: "quick-change",
      latestRevisionNumber: 4,
      packTierMismatch: false,
      createdAt: initial.createdAt,
    });
    expect(reconciled.latestRevision).toMatchObject({
      taskId: created.id,
      number: 4,
      source: "regenerated",
      baseRevisionNumber: null,
      packTier: "quick-change",
      createdAt: reconciled.updatedAt,
    });
    expect(
      reconciled.latestRevision.artifacts.map((artifact: { key: string }) => artifact.key),
    ).toEqual(QUICK_PACK_KEYS);
    expect(reconciled.latestRevision.artifacts).toHaveLength(8);
    expect(reconciled.revisions.map((revision: { number: number }) => revision.number)).toEqual([
      4, 3, 2, 1,
    ]);
    expect(reconciled.revisions.map((revision: { source: string }) => revision.source)).toEqual([
      "regenerated",
      "regenerated",
      "regenerated",
      "generated",
    ]);
    expect(await (await request.get(`/api/tasks/${created.id}/revisions/1`)).json()).toEqual(
      initial.latestRevision,
    );
    expect(await (await request.get(`/api/tasks/${created.id}/revisions/2`)).json()).toEqual(
      regenerated.latestRevision,
    );
    expect(await (await request.get(`/api/tasks/${created.id}/revisions/3`)).json()).toEqual(
      secondRegeneration.latestRevision,
    );
    expect(await (await request.get(`/api/tasks/${created.id}`)).json()).toEqual(reconciled);

    const summary = (
      (await (await request.get("/api/tasks")).json()) as Array<{
        id: string;
        effectiveTier: string;
        hasOverride: boolean;
        latestRevisionNumber: number;
        packTier: string;
        updatedAt: string;
      }>
    ).find((task) => task.id === created.id);
    expect(summary).toMatchObject({
      id: created.id,
      effectiveTier: "quick-change",
      hasOverride: false,
      latestRevisionNumber: 4,
      packTier: "quick-change",
      updatedAt: reconciled.updatedAt,
    });
  });
});
