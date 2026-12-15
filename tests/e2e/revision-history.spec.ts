import { expect, test } from "@playwright/test";

import { resetE2eDatabase } from "./support/database";
import {
  artifactNavigator,
  discardDialog,
  editButton,
  editor,
  liveAnnouncement,
  loadSeedFromMenu,
  pane,
  readOnlyBanner,
  restoreDialog,
  revisionItems,
  revisionsPanel,
  taskIdFromUrl,
  taskStatus,
} from "./support/workspace";

const QUICK_TITLE = "Add delivery-window to click-and-collect confirmation email";

test.beforeEach(() => {
  resetE2eDatabase();
});

test.describe("Revisions view and read-only earlier Revisions", () => {
  test("lists Revisions newest first, views an earlier Revision read-only with its own snapshot, switches Artifacts, and returns to current without mutating state", async ({
    page,
    request,
  }) => {
    await loadSeedFromMenu(page, QUICK_TITLE);
    const taskId = taskIdFromUrl(page);

    const editOne = await request.post(`/api/tasks/${taskId}/artifacts/task-brief/edit`, {
      data: { markdown: "# Edited Task Brief\n\n## Notes\n\nRevision 2 body." },
    });
    expect(editOne.status()).toBe(200);
    const editTwo = await request.post(`/api/tasks/${taskId}/artifacts/sizing-rationale/edit`, {
      data: { markdown: "# Edited Sizing Rationale\n\nRevision 3 body." },
    });
    expect(editTwo.status()).toBe(200);
    const before = await (await request.get(`/api/tasks/${taskId}`)).json();

    await page.reload();
    await expect(taskStatus(page)).toContainText("Revision 3 · Edited");

    await page.getByRole("tab", { name: "Revisions" }).click();
    await expect(page.getByRole("tab", { name: "Revisions" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    const panel = revisionsPanel(page);
    await expect(panel.getByRole("heading", { level: 2, name: "Revisions" })).toBeVisible();

    const items = revisionItems(page);
    await expect(items).toHaveCount(3);

    // Newest first: Revision 3 (current), Revision 2, Revision 1.
    await expect(items.nth(0)).toContainText("Revision 3");
    await expect(items.nth(0)).toContainText(/Current/i);
    await expect(items.nth(0)).toContainText(/Edited/i);
    await expect(items.nth(0)).toContainText("Quick Change");
    await expect(items.nth(0)).toContainText("Base Revision");
    await expect(items.nth(0)).toContainText("2");
    await expect(items.nth(0)).toContainText(/Not requested/i);
    await expect(items.nth(0).locator("time")).toHaveAttribute(
      "datetime",
      before.revisions[0].createdAt,
    );
    await expect(items.nth(0).getByRole("button", { name: /Restore Revision 3/i })).toBeDisabled();

    await expect(items.nth(1)).toContainText("Revision 2");
    await expect(items.nth(1)).toContainText(/Edited/i);
    await expect(items.nth(1)).toContainText("Base Revision");
    await expect(items.nth(1)).toContainText("1");
    await expect(items.nth(1)).not.toContainText(/Current/i);

    await expect(items.nth(2)).toContainText("Revision 1");
    await expect(items.nth(2)).toContainText(/Generated/i);
    await expect(items.nth(2)).toContainText("Quick Change");
    await expect(items.nth(2)).not.toContainText("Base Revision");
    await expect(items.nth(2).getByRole("button", { name: /Restore Revision 1/i })).toBeEnabled();

    // The current Revision can be viewed from the list as the normal editable Output Pack.
    await items.nth(0).getByRole("button", { name: /View Revision 3/i }).click();
    await expect(page.getByRole("tab", { name: "Output Pack" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await expect(readOnlyBanner(page)).toHaveCount(0);
    await expect(pane(page).getByRole("heading", { level: 1, name: "Edited Task Brief" })).toBeVisible();

    // Track any non-GET request made while inspecting earlier history.
    const mutationRequests: string[] = [];
    page.on("request", (req) => {
      if (req.method() !== "GET") {
        mutationRequests.push(`${req.method()} ${req.url()}`);
      }
    });

    // View Revision 1 read-only.
    await page.getByRole("tab", { name: "Revisions" }).click();
    await expect(items).toHaveCount(3);
    await items.nth(2).getByRole("button", { name: /View Revision 1/i }).click();

    await expect(page.getByRole("tab", { name: "Output Pack" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    const banner = readOnlyBanner(page);
    await expect(banner).toBeVisible();
    await expect(banner).toContainText(/Revision 1/);
    await expect(banner).toContainText(/Generated/i);
    await expect(banner).toContainText(/Read-only/i);
    await expect(banner.getByRole("button", { name: "Restore", exact: true })).toBeVisible();
    await expect(banner.getByRole("button", { name: "Back to current" })).toBeVisible();

    // Editing is disabled while viewing an earlier Revision.
    await expect(editButton(page)).toBeDisabled();
    await expect(editor(page)).toHaveCount(0);
    await expect(
      pane(page).getByRole("heading", { level: 1, name: "Task Brief" }),
    ).toBeVisible();
    await expect(pane(page).getByText("Revision 2 body.")).toHaveCount(0);
    await expect(pane(page).getByText("Markdown · Revision 1")).toBeVisible();
    await expect(artifactNavigator(page)).toContainText("8");

    // Switching Artifacts stays inside the earlier Revision's snapshot.
    await artifactNavigator(page).getByRole("button", { name: /Sizing Rationale/ }).click();
    await expect(
      pane(page).getByRole("heading", { level: 1, name: "Sizing Rationale" }),
    ).toBeVisible();
    await expect(pane(page).getByText("Revision 3 body.")).toHaveCount(0);
    await expect(editButton(page)).toBeDisabled();
    await expect(readOnlyBanner(page)).toBeVisible();

    // Viewing earlier Revisions creates no Revision, Audit Trail event, or other mutation.
    expect(mutationRequests).toEqual([]);
    expect(await (await request.get(`/api/tasks/${taskId}`)).json()).toEqual(before);

    // Back to current returns to the latest Revision and exits read-only mode.
    await banner.getByRole("button", { name: "Back to current" }).click();
    await expect(readOnlyBanner(page)).toHaveCount(0);
    await expect(
      pane(page).getByRole("heading", { level: 1, name: "Edited Sizing Rationale" }),
    ).toBeVisible();
    await expect(pane(page).getByText("Revision 3 body.")).toBeVisible();
    await expect(editButton(page)).toBeEnabled();
    await expect(liveAnnouncement(page)).toContainText("current Revision");
    await expect(taskStatus(page)).toContainText("Revision 3 · Edited");
    expect(mutationRequests).toEqual([]);
    expect(await (await request.get(`/api/tasks/${taskId}`)).json()).toEqual(before);

    await artifactNavigator(page).getByRole("button", { name: /Task Brief/ }).click();
    await expect(
      pane(page).getByRole("heading", { level: 1, name: "Edited Task Brief" }),
    ).toBeVisible();
  });

  test("guards unsaved editor changes before switching to the Revisions view", async ({
    page,
    request,
  }) => {
    await loadSeedFromMenu(page, QUICK_TITLE);
    const taskId = taskIdFromUrl(page);
    const initial = await (await request.get(`/api/tasks/${taskId}`)).json();

    await editButton(page).click();
    const textarea = editor(page);
    const draft = "# Draft before Revisions view\n\nStill working.";
    await textarea.fill(draft);

    const revisionsTab = page.getByRole("tab", { name: "Revisions" });
    await revisionsTab.click();
    const dialog = discardDialog(page);
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText("switching to the Revisions view");
    await dialog.getByRole("button", { name: "Keep editing" }).click();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByRole("tab", { name: "Output Pack" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await expect(textarea).toHaveValue(draft);

    await revisionsTab.click();
    await expect(dialog).toBeVisible();
    await dialog.getByRole("button", { name: "Discard changes" }).click();
    await expect(dialog).toHaveCount(0);
    await expect(revisionsTab).toHaveAttribute("aria-selected", "true");
    await expect(revisionsPanel(page)).toBeVisible();
    await expect(editor(page)).toHaveCount(0);
    expect(await (await request.get(`/api/tasks/${taskId}`)).json()).toEqual(initial);
  });
});

test.describe("Restoring an earlier Revision", () => {
  test("restores an earlier Revision from the Revisions list with confirmation, creates a new current Revision, keeps earlier Revisions listed, and leaves effective Tier and Tier Override unchanged", async ({
    page,
    request,
  }) => {
    await loadSeedFromMenu(page, QUICK_TITLE);
    const taskId = taskIdFromUrl(page);
    const initial = await (await request.get(`/api/tasks/${taskId}`)).json();

    expect(
      (
        await request.post(`/api/tasks/${taskId}/artifacts/task-brief/edit`, {
          data: { markdown: "# Edited Task Brief\n\n## Notes\n\nRevision 2 body." },
        })
      ).status(),
    ).toBe(200);
    expect(
      (
        await request.post(`/api/tasks/${taskId}/artifacts/acceptance-criteria/edit`, {
          data: {
            markdown: "# Edited Acceptance Criteria\n\n## Checklist\n\n- [ ] Revision 3 item",
          },
        })
      ).status(),
    ).toBe(200);
    const tierResponse = await request.patch(`/api/tasks/${taskId}/tier`, {
      data: {
        tier: "standard-change",
        justification: "Cross-team partner contract needs the Standard Artifacts.",
      },
    });
    expect(tierResponse.status()).toBe(200);
    const beforeRestore = await (await request.get(`/api/tasks/${taskId}`)).json();
    expect(beforeRestore.effectiveTier).toBe("standard-change");
    expect(beforeRestore.packTierMismatch).toBe(true);

    await page.reload();
    await expect(taskStatus(page)).toContainText("Revision 3 · Edited");
    await expect(taskStatus(page)).toContainText("Standard Change");
    await expect(taskStatus(page)).toContainText("Tier Override");
    await expect(page.getByRole("status", { name: "Output Pack Tier mismatch" })).toBeVisible();

    await page.getByRole("tab", { name: "Revisions" }).click();
    const items = revisionItems(page);
    await expect(items).toHaveCount(3);

    const restoreTrigger = items.nth(2).getByRole("button", { name: /Restore Revision 1/i });
    await restoreTrigger.click();
    const dialog = restoreDialog(page);
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText(/creates a new Revision/i);
    await expect(dialog).toContainText("Revision 4");
    await expect(dialog).toContainText(/earlier Revisions are kept/i);
    await expect(dialog).toContainText(/Intake/i);
    await expect(dialog).toContainText(/effective Tier/i);
    await expect(dialog).toContainText(/pack Tier/i);
    const cancelButton = dialog.getByRole("button", { name: "Cancel" });
    const confirmButton = dialog.getByRole("button", { name: "Restore Revision 1" });
    await expect(cancelButton).toBeFocused();
    await expect(confirmButton).toBeEnabled();

    // Escape cancels and returns focus to the trigger without writing anything.
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(restoreTrigger).toBeFocused();
    expect(await (await request.get(`/api/tasks/${taskId}`)).json()).toEqual(beforeRestore);

    // Confirm with a delayed real request so the loading state is observable.
    let delayed = false;
    const restoreRequests: string[] = [];
    await page.route("**/api/tasks/*/revisions/*/restore", async (route) => {
      restoreRequests.push(route.request().method());
      if (!delayed) {
        delayed = true;
        await new Promise((resolve) => setTimeout(resolve, 300));
      }
      await route.continue();
    });
    await restoreTrigger.click();
    await expect(dialog).toBeVisible();
    await dialog.getByRole("button", { name: "Restore Revision 1" }).click();
    const restoringButton = dialog.getByRole("button", { name: "Restoring…" });
    await expect(restoringButton).toBeVisible();
    await expect(restoringButton).toBeDisabled();

    await expect(dialog).toHaveCount(0);
    await page.unroute("**/api/tasks/*/revisions/*/restore");
    expect(delayed).toBe(true);
    expect(restoreRequests).toEqual(["POST"]);

    // The workspace shows the new current Revision and announces it.
    await expect(liveAnnouncement(page)).toHaveText("Revision 1 restored as Revision 4.");
    await expect(taskStatus(page)).toContainText("Revision 4 · Restored");
    await expect(taskStatus(page)).toContainText("Standard Change");
    await expect(taskStatus(page)).toContainText("Tier Override");
    await expect(page.getByRole("status", { name: "Output Pack Tier mismatch" })).toBeVisible();

    // The Revisions list stays open, updates immediately, and keeps earlier Revisions listed.
    await expect(page.getByRole("tab", { name: "Revisions" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    const updatedItems = revisionItems(page);
    await expect(updatedItems).toHaveCount(4);
    await expect(updatedItems.nth(0)).toContainText("Revision 4");
    await expect(updatedItems.nth(0)).toContainText(/Current/i);
    await expect(updatedItems.nth(0)).toContainText(/Restored/i);
    await expect(updatedItems.nth(0)).toContainText("Base Revision");
    await expect(updatedItems.nth(0)).toContainText("1");
    await expect(updatedItems.nth(0)).toContainText("Quick Change");
    await expect(
      updatedItems.nth(0).getByRole("button", { name: /Restore Revision 4/i }),
    ).toBeDisabled();
    await expect(updatedItems.nth(1)).toContainText("Revision 3");
    await expect(updatedItems.nth(1)).toContainText(/Edited/i);
    await expect(updatedItems.nth(1)).not.toContainText(/Current/i);
    await expect(updatedItems.nth(2)).toContainText("Revision 2");
    await expect(updatedItems.nth(3)).toContainText("Revision 1");
    await expect(updatedItems.nth(3)).toContainText(/Generated/i);

    // Server state: new restored Revision copies Revision 1, while Task Intake, effective Tier, and override are untouched.
    const afterRestore = await (await request.get(`/api/tasks/${taskId}`)).json();
    expect(afterRestore).toMatchObject({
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
      tierOverride: beforeRestore.tierOverride,
      effectiveTier: "standard-change",
      latestRevisionNumber: 4,
      packTierMismatch: true,
      createdAt: initial.createdAt,
    });
    expect(afterRestore.updatedAt).not.toBe(beforeRestore.updatedAt);
    expect(afterRestore.latestRevision).toMatchObject({
      taskId: initial.id,
      number: 4,
      source: "restored",
      baseRevisionNumber: 1,
      packTier: "quick-change",
      createdAt: afterRestore.updatedAt,
      aiTailoring: initial.latestRevision.aiTailoring,
    });
    expect(afterRestore.latestRevision.artifacts).toEqual(initial.latestRevision.artifacts);
    expect(afterRestore.revisions.map((revision: { number: number }) => revision.number)).toEqual([
      4, 3, 2, 1,
    ]);
    expect(afterRestore.revisions[0]).toMatchObject({
      number: 4,
      source: "restored",
      baseRevisionNumber: 1,
      packTier: "quick-change",
      aiTailoring: initial.latestRevision.aiTailoring,
    });
    expect(afterRestore.revisions.slice(1)).toEqual(beforeRestore.revisions);
    expect(afterRestore.auditTrail.slice(0, -1)).toEqual(beforeRestore.auditTrail);
    expect(afterRestore.auditTrail.at(-1)).toMatchObject({
      taskId: initial.id,
      type: "revision_restored",
      timestamp: afterRestore.updatedAt,
      revisionNumber: 4,
      details: {
        sourceRevisionNumber: 1,
        revisionNumber: 4,
        packTier: "quick-change",
      },
    });
    const storedRevisionThree = await (
      await request.get(`/api/tasks/${taskId}/revisions/3`)
    ).json();
    expect(storedRevisionThree).toEqual(beforeRestore.latestRevision);

    // The Audit Trail in Overview reports the Restore.
    await page.getByRole("tab", { name: "Overview" }).click();
    const audit = page.getByRole("region", { name: "Audit Trail" });
    const events = audit.getByRole("list", { name: "Audit Trail timeline" }).getByRole("listitem");
    await expect(events).toHaveCount(beforeRestore.auditTrail.length + 1);
    const restoreEvent = events.last();
    await expect(restoreEvent).toContainText("revision_restored");
    await expect(restoreEvent).toContainText("Revision restored");
    await expect(restoreEvent).toContainText("Revision 1 as Revision 4");
    await expect(restoreEvent).toContainText("Quick Change");

    // The Output Pack now shows the new current Revision's copied content, not the edited Revision 3.
    await page.getByRole("tab", { name: "Output Pack" }).click();
    await expect(readOnlyBanner(page)).toHaveCount(0);
    await expect(
      pane(page).getByRole("heading", { level: 1, name: "Task Brief" }),
    ).toBeVisible();
    await expect(pane(page).getByText("Revision 2 body.")).toHaveCount(0);
    await expect(pane(page).getByText("Markdown · Revision 4")).toBeVisible();
    await expect(editButton(page)).toBeVisible();
  });

  test("restores an earlier Revision from the read-only banner and returns to the new current Revision in the Output Pack", async ({
    page,
    request,
  }) => {
    await loadSeedFromMenu(page, QUICK_TITLE);
    const taskId = taskIdFromUrl(page);
    const initial = await (await request.get(`/api/tasks/${taskId}`)).json();
    expect(
      (
        await request.post(`/api/tasks/${taskId}/artifacts/task-brief/edit`, {
          data: { markdown: "# Edited Task Brief\n\n## Notes\n\nRevision 2 body." },
        })
      ).status(),
    ).toBe(200);
    const beforeRestore = await (await request.get(`/api/tasks/${taskId}`)).json();

    await page.reload();
    await page.getByRole("tab", { name: "Revisions" }).click();
    await revisionItems(page)
      .nth(1)
      .getByRole("button", { name: /View Revision 1/i })
      .click();
    const banner = readOnlyBanner(page);
    await expect(banner).toBeVisible();
    await expect(pane(page).getByRole("heading", { level: 1, name: "Edited Task Brief" })).toHaveCount(0);

    await banner.getByRole("button", { name: "Restore", exact: true }).click();
    const dialog = restoreDialog(page);
    await expect(dialog).toBeVisible();
    await dialog.getByRole("button", { name: "Restore Revision 1" }).click();
    await expect(dialog).toHaveCount(0);

    await expect(liveAnnouncement(page)).toHaveText("Revision 1 restored as Revision 3.");
    await expect(page.getByRole("tab", { name: "Output Pack" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await expect(readOnlyBanner(page)).toHaveCount(0);
    await expect(taskStatus(page)).toContainText("Revision 3 · Restored");
    await expect(
      pane(page).getByRole("heading", { level: 1, name: "Task Brief" }),
    ).toBeVisible();
    await expect(pane(page).getByText("Revision 2 body.")).toHaveCount(0);
    await expect(pane(page).getByText("Markdown · Revision 3")).toBeVisible();
    await expect(editButton(page)).toBeEnabled();
    await expect(liveAnnouncement(page)).toContainText("Revision 1 restored as Revision 3.");

    const afterRestore = await (await request.get(`/api/tasks/${taskId}`)).json();
    expect(afterRestore.latestRevisionNumber).toBe(3);
    expect(afterRestore.latestRevision).toMatchObject({
      number: 3,
      source: "restored",
      baseRevisionNumber: 1,
      packTier: "quick-change",
    });
    expect(afterRestore.latestRevision.artifacts).toEqual(initial.latestRevision.artifacts);
    expect(afterRestore.revisions).toHaveLength(3);
    expect(afterRestore.revisions[1]).toMatchObject({
      number: 2,
      source: "edited",
      baseRevisionNumber: 1,
    });
    const storedRevisionTwo = await (
      await request.get(`/api/tasks/${taskId}/revisions/2`)
    ).json();
    expect(storedRevisionTwo).toEqual(beforeRestore.latestRevision);

    await page.getByRole("tab", { name: "Revisions" }).click();
    await expect(revisionItems(page)).toHaveCount(3);
    await expect(revisionItems(page).nth(0)).toContainText("Revision 3");
    await expect(revisionItems(page).nth(0)).toContainText(/Current/i);
    await expect(revisionItems(page).nth(1)).toContainText("Revision 2");
    await expect(revisionItems(page).nth(2)).toContainText("Revision 1");
  });

  test("shows inline error handling for failed Revision viewing and Restore, then succeeds on retry", async ({
    page,
    request,
  }) => {
    await loadSeedFromMenu(page, QUICK_TITLE);
    const taskId = taskIdFromUrl(page);
    expect(
      (
        await request.post(`/api/tasks/${taskId}/artifacts/task-brief/edit`, {
          data: { markdown: "# Edited Task Brief\n\n## Notes\n\nRevision 2 body." },
        })
      ).status(),
    ).toBe(200);
    const before = await (await request.get(`/api/tasks/${taskId}`)).json();

    await page.reload();
    await page.getByRole("tab", { name: "Revisions" }).click();

    // A failed earlier-Revision load stays on the Revisions view with an inline error.
    await page.route(`**/api/tasks/${taskId}/revisions/1`, async (route) => {
      if (route.request().method() !== "GET") {
        await route.continue();
        return;
      }
      await route.fulfill({
        status: 404,
        contentType: "application/json",
        body: JSON.stringify({
          code: "NOT_FOUND",
          message: "Revision 1 was not found for this Task.",
        }),
      });
    });
    await revisionItems(page)
      .nth(1)
      .getByRole("button", { name: /View Revision 1/i })
      .click();
    await expect(revisionsPanel(page).getByRole("alert")).toContainText(
      "Revision 1 was not found for this Task.",
    );
    await expect(page.getByRole("tab", { name: "Revisions" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await page.unroute(`**/api/tasks/${taskId}/revisions/1`);

    // Retrying the View succeeds and opens the earlier Revision read-only.
    await revisionItems(page)
      .nth(1)
      .getByRole("button", { name: /View Revision 1/i })
      .click();
    await expect(readOnlyBanner(page)).toBeVisible();
    await readOnlyBanner(page).getByRole("button", { name: "Back to current" }).click();
    await expect(readOnlyBanner(page)).toHaveCount(0);

    // A failed Restore shows an inline error inside the dialog and keeps it open for retry.
    await page.getByRole("tab", { name: "Revisions" }).click();
    await page.route("**/api/tasks/*/revisions/*/restore", async (route) => {
      await route.fulfill({
        status: 500,
        contentType: "application/json",
        body: JSON.stringify({ code: "INTERNAL_ERROR", message: "An unexpected error occurred." }),
      });
    });
    await revisionItems(page)
      .nth(1)
      .getByRole("button", { name: /Restore Revision 1/i })
      .click();
    const dialog = restoreDialog(page);
    await expect(dialog).toBeVisible();
    const confirmButton = dialog.getByRole("button", { name: "Restore Revision 1" });
    await confirmButton.click();
    await expect(dialog.getByRole("alert")).toContainText("An unexpected error occurred.");
    await expect(dialog).toBeVisible();
    await expect(confirmButton).toBeEnabled();
    await expect(
      dialog.getByRole("button", { name: "Restore Revision 1" }),
    ).toBeEnabled();
    await expect(page.getByRole("tab", { name: "Revisions" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(await (await request.get(`/api/tasks/${taskId}`)).json()).toEqual(before);
    await page.unroute("**/api/tasks/*/revisions/*/restore");

    // Confirming again against the real API succeeds.
    await dialog.getByRole("button", { name: "Restore Revision 1" }).click();
    await expect(dialog).toHaveCount(0);
    await expect(liveAnnouncement(page)).toHaveText("Revision 1 restored as Revision 3.");
    await expect(taskStatus(page)).toContainText("Revision 3 · Restored");
    await expect(revisionItems(page)).toHaveCount(3);
    const after = await (await request.get(`/api/tasks/${taskId}`)).json();
    expect(after.latestRevisionNumber).toBe(3);
    expect(after.revisions).toHaveLength(3);
  });
});

test.describe("Copy Markdown", () => {
  test("copies the exact displayed Markdown for the current and an earlier read-only Revision with visible confirmation and without creating a Revision", async ({
    page,
    context,
    request,
  }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await loadSeedFromMenu(page, QUICK_TITLE);
    const taskId = taskIdFromUrl(page);
    const initial = await (await request.get(`/api/tasks/${taskId}`)).json();

    const editedMarkdown = [
      "# Edited Task Brief",
      "",
      "## Notes",
      "",
      "  Indented line with trailing spaces  ",
      "",
      "- [ ] Copy me exactly",
      "",
      "```mermaid",
      "flowchart LR",
      '  A["One"] --> B["Two"]',
      "```",
    ].join("\n");
    const editResponse = await request.post(`/api/tasks/${taskId}/artifacts/task-brief/edit`, {
      data: { markdown: editedMarkdown },
    });
    expect(editResponse.status()).toBe(200);
    const beforeCopy = await (await request.get(`/api/tasks/${taskId}`)).json();
    const currentBrief = beforeCopy.latestRevision.artifacts.find(
      (artifact: { key: string }) => artifact.key === "task-brief",
    );
    expect(currentBrief.markdown).toBe(editedMarkdown);
    const revisionOne = initial.latestRevision;
    expect(revisionOne.artifacts[0].markdown).not.toBe(editedMarkdown);

    await page.reload();
    await expect(taskStatus(page)).toContainText("Revision 2 · Edited");
    await expect(
      pane(page).getByRole("heading", { level: 1, name: "Edited Task Brief" }),
    ).toBeVisible();

    // Copy the current Revision's displayed Artifact Markdown.
    await pane(page).getByRole("button", { name: "Copy Markdown" }).click();
    const currentConfirmation = pane(page).getByText(/Copied Markdown/i);
    await expect(currentConfirmation).toBeVisible();
    // The visible confirmation is a non-live echo; the global live region announces the copy once.
    await expect(currentConfirmation).toHaveAttribute("role", "note");
    await expect(currentConfirmation).not.toHaveAttribute("aria-live");
    await expect(currentConfirmation).toContainText("Revision 2");
    await expect(liveAnnouncement(page)).toContainText("Copied Markdown");
    await expect(liveAnnouncement(page)).toContainText("Revision 2");
    const copiedCurrent = await page.evaluate(() => navigator.clipboard.readText());
    expect(copiedCurrent).toBe(currentBrief.markdown);
    expect(copiedCurrent).toBe(editedMarkdown);
    expect(await (await request.get(`/api/tasks/${taskId}`)).json()).toEqual(beforeCopy);
    await expect(taskStatus(page)).toContainText("Revision 2 · Edited");

    // View Revision 1 read-only and copy its displayed Artifact Markdown.
    await page.getByRole("tab", { name: "Revisions" }).click();
    await revisionItems(page)
      .nth(1)
      .getByRole("button", { name: /View Revision 1/i })
      .click();
    const banner = readOnlyBanner(page);
    await expect(banner).toBeVisible();
    await expect(pane(page).getByText("Revision 2 body.")).toHaveCount(0);
    await expect(
      pane(page).getByRole("heading", { level: 1, name: "Task Brief" }),
    ).toBeVisible();

    await pane(page).getByRole("button", { name: "Copy Markdown" }).click();
    const earlierConfirmation = pane(page).getByText(/Copied Markdown/i);
    await expect(earlierConfirmation).toBeVisible();
    await expect(earlierConfirmation).toHaveAttribute("role", "note");
    await expect(earlierConfirmation).not.toHaveAttribute("aria-live");
    await expect(earlierConfirmation).toContainText("Revision 1");
    await expect(liveAnnouncement(page)).toContainText("Copied Markdown");
    await expect(liveAnnouncement(page)).toContainText("Revision 1");
    const copiedEarlier = await page.evaluate(() => navigator.clipboard.readText());
    expect(copiedEarlier).toBe(revisionOne.artifacts[0].markdown);

    // Copying follows the selected Artifact inside the earlier Revision's snapshot.
    await artifactNavigator(page).getByRole("button", { name: /Sizing Rationale/ }).click();
    await expect(
      pane(page).getByRole("heading", { level: 1, name: "Sizing Rationale" }),
    ).toBeVisible();
    await pane(page).getByRole("button", { name: "Copy Markdown" }).click();
    await expect(pane(page).getByText(/Copied Markdown/i)).toContainText("Sizing Rationale");
    const copiedSizing = await page.evaluate(() => navigator.clipboard.readText());
    expect(copiedSizing).toBe(
      revisionOne.artifacts.find(
        (artifact: { key: string }) => artifact.key === "sizing-rationale",
      ).markdown,
    );

    // Copying never creates a Revision, Audit Trail event, or other mutation.
    expect(await (await request.get(`/api/tasks/${taskId}`)).json()).toEqual(beforeCopy);
    expect(await (await request.get(`/api/tasks/${taskId}/revisions/1`)).json()).toEqual(
      revisionOne,
    );

    // Clipboard failure shows a graceful inline error instead of crashing or mutating.
    await page.evaluate(() => {
      Object.defineProperty(navigator, "clipboard", {
        configurable: true,
        value: {
          writeText: () => Promise.reject(new Error("Clipboard permission denied")),
        },
      });
    });
    await pane(page).getByRole("button", { name: "Copy Markdown" }).click();
    const copyError = pane(page).getByRole("alert");
    await expect(copyError).toContainText(/Could not copy Markdown/i);
    await expect(pane(page).getByText(/Copied Markdown/i)).toHaveCount(0);
    expect(await (await request.get(`/api/tasks/${taskId}`)).json()).toEqual(beforeCopy);
    await expect(readOnlyBanner(page)).toBeVisible();
  });

  test("copies the unsaved editor draft exactly while editing without creating a Revision and returns to stored copy after Discard", async ({
    page,
    context,
    request,
  }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await loadSeedFromMenu(page, QUICK_TITLE);
    const taskId = taskIdFromUrl(page);
    const before = await (await request.get(`/api/tasks/${taskId}`)).json();
    const storedBrief = before.latestRevision.artifacts[0].markdown;

    await editButton(page).click();
    const draft = [
      "# Unsaved Draft Brief",
      "",
      "## Notes",
      "",
      "  Indented line with trailing spaces  ",
      "",
      "- [ ] Copy me from the draft",
    ].join("\n");
    await editor(page).fill(draft);
    await expect(pane(page).getByText("Editing · Unsaved changes")).toBeVisible();

    await pane(page).getByRole("button", { name: "Copy Markdown" }).click();
    const draftConfirmation = pane(page).getByText(/Copied Markdown/i);
    await expect(draftConfirmation).toBeVisible();
    await expect(draftConfirmation).toHaveAttribute("role", "note");
    await expect(draftConfirmation).toContainText("Task Brief");
    await expect(draftConfirmation).toContainText("unsaved draft");
    await expect(draftConfirmation).toContainText("Revision 1");
    await expect(liveAnnouncement(page)).toContainText("Copied Markdown");
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(draft);

    // Copying the draft never mutates the Task or creates a Revision.
    expect(await (await request.get(`/api/tasks/${taskId}`)).json()).toEqual(before);
    await expect(taskStatus(page)).toContainText("Revision 1 · Generated");

    // Discard returns to the stored Revision; Copy Markdown then copies stored Markdown.
    await pane(page).getByRole("button", { name: "Discard", exact: true }).click();
    await expect(editor(page)).toHaveCount(0);
    await pane(page).getByRole("button", { name: "Copy Markdown" }).click();
    const storedConfirmation = pane(page).getByText(/Copied Markdown/i);
    await expect(storedConfirmation).toHaveCount(1);
    await expect(storedConfirmation).toBeVisible();
    await expect(storedConfirmation).not.toContainText("unsaved draft");
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(storedBrief);
    expect(await (await request.get(`/api/tasks/${taskId}`)).json()).toEqual(before);
  });
});

test.describe("Revision history and Restore HTTP contract", () => {
  test("GET returns full Revision snapshots, POST restore appends a copied restored Revision, and invalid requests are stable 404/409 errors with no writes", async ({
    request,
  }) => {
    const loadResponse = await request.post("/api/examples/quick-change/load");
    expect(loadResponse.status()).toBe(201);
    const created = await loadResponse.json();

    const revisionOneResponse = await request.get(
      `/api/tasks/${created.id}/revisions/1`,
    );
    expect(revisionOneResponse.status()).toBe(200);
    const revisionOne = await revisionOneResponse.json();
    expect(revisionOne).toEqual(created.latestRevision);
    expect(revisionOne).toMatchObject({
      taskId: created.id,
      number: 1,
      source: "generated",
      baseRevisionNumber: null,
      packTier: "quick-change",
      createdAt: created.createdAt,
      aiTailoring: created.latestRevision.aiTailoring,
    });
    expect(revisionOne.artifacts).toEqual(created.latestRevision.artifacts);

    for (const path of [
      `/api/tasks/${created.id}/revisions/2`,
      `/api/tasks/${created.id}/revisions/abc`,
      `/api/tasks/${created.id}/revisions/1.5`,
      `/api/tasks/${created.id}/revisions/0`,
      `/api/tasks/does-not-exist/revisions/1`,
    ]) {
      const response = await request.get(path);
      expect(response.status(), path).toBe(404);
      const error = await response.json();
      expect(error, path).toEqual({ code: "NOT_FOUND", message: expect.any(String) });
    }
    expect(await (await request.get(`/api/tasks/${created.id}`)).json()).toEqual(created);

    const latestRestore = await request.post(
      `/api/tasks/${created.id}/revisions/1/restore`,
    );
    expect(latestRestore.status()).toBe(409);
    expect(await latestRestore.json()).toEqual({
      code: "REVISION_IS_CURRENT",
      message: expect.any(String),
    });

    for (const path of [
      `/api/tasks/${created.id}/revisions/99/restore`,
      `/api/tasks/${created.id}/revisions/abc/restore`,
      `/api/tasks/${created.id}/revisions/1.5/restore`,
      `/api/tasks/${created.id}/revisions/0/restore`,
      "/api/tasks/does-not-exist/revisions/1/restore",
    ]) {
      const response = await request.post(path);
      expect(response.status(), path).toBe(404);
      expect(await response.json(), path).toEqual({
        code: "NOT_FOUND",
        message: expect.any(String),
      });
    }
    expect(await (await request.get(`/api/tasks/${created.id}`)).json()).toEqual(created);

    const editResponse = await request.post(
      `/api/tasks/${created.id}/artifacts/task-brief/edit`,
      { data: { markdown: "# Edited Task Brief\n\nRevision 2 body." } },
    );
    expect(editResponse.status()).toBe(200);
    const edited = await editResponse.json();

    // Restore requires no request body.
    const restoreResponse = await request.post(
      `/api/tasks/${created.id}/revisions/1/restore`,
    );
    expect(restoreResponse.status()).toBe(200);
    const restored = await restoreResponse.json();
    expect(restored).toMatchObject({
      id: created.id,
      effectiveTier: created.effectiveTier,
      tierRecommendation: created.tierRecommendation,
      tierOverride: created.tierOverride,
      packTierMismatch: false,
      latestRevisionNumber: 3,
    });
    expect(restored.updatedAt).not.toBe(edited.updatedAt);
    expect(restored.latestRevision).toMatchObject({
      taskId: created.id,
      number: 3,
      source: "restored",
      baseRevisionNumber: 1,
      packTier: "quick-change",
      createdAt: restored.updatedAt,
      aiTailoring: created.latestRevision.aiTailoring,
    });
    expect(restored.latestRevision.artifacts).toEqual(created.latestRevision.artifacts);
    expect(restored.revisions.map((revision: { number: number }) => revision.number)).toEqual([
      3, 2, 1,
    ]);
    expect(restored.auditTrail.at(-1)).toMatchObject({
      type: "revision_restored",
      revisionNumber: 3,
      details: { sourceRevisionNumber: 1, revisionNumber: 3, packTier: "quick-change" },
    });
    expect(await (await request.get(`/api/tasks/${created.id}`)).json()).toEqual(restored);

    // Earlier Revisions remain byte-identical after the Restore.
    expect(await (await request.get(`/api/tasks/${created.id}/revisions/1`)).json()).toEqual(
      created.latestRevision,
    );
    expect(await (await request.get(`/api/tasks/${created.id}/revisions/2`)).json()).toEqual(
      edited.latestRevision,
    );
    expect(await (await request.get(`/api/tasks/${created.id}/revisions/3`)).json()).toEqual(
      restored.latestRevision,
    );

    const currentRestore = await request.post(`/api/tasks/${created.id}/revisions/3/restore`);
    expect(currentRestore.status()).toBe(409);
    expect(await currentRestore.json()).toEqual({
      code: "REVISION_IS_CURRENT",
      message: expect.any(String),
    });
    expect(await (await request.get(`/api/tasks/${created.id}`)).json()).toEqual(restored);
  });
});
