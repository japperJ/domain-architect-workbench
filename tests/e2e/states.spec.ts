import { expect, test, type Page } from "@playwright/test";

import { resetE2eDatabase } from "./support/database";

const QUICK_TITLE = "Add delivery-window to click-and-collect confirmation email";
const STANDARD_TITLE = "Expose real-time stock availability to partner marketplace API";

async function loadSeed(
  request: import("@playwright/test").APIRequestContext,
  key: "quick-change" | "standard-change" | "major-implementation",
): Promise<{ id: string; title: string }> {
  const response = await request.post(`/api/examples/${key}/load`);
  expect(response.status()).toBe(201);
  return (await response.json()) as { id: string; title: string };
}

function mainAlert(page: Page) {
  return page.locator("main").getByRole("alert");
}

test.beforeEach(() => {
  resetE2eDatabase();
});

test.describe("States, not-found handling, and graceful failures", () => {
  test("shows loading, empty, error, and retry states on the dashboard", async ({ page }) => {
    let releaseTasks!: () => void;
    const tasksGate = new Promise<void>((resolve) => {
      releaseTasks = resolve;
    });
    await page.route("**/api/tasks", async (route) => {
      await tasksGate;
      await route.continue();
    });
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await expect(page.getByRole("status").filter({ hasText: "Loading Tasks…" })).toBeVisible();
    releaseTasks();
    await expect(page.getByRole("heading", { level: 2, name: "No Tasks on the desk yet" })).toBeVisible();
    await page.unroute("**/api/tasks");

    // A failed load shows a clear error with Try again; retrying recovers.
    let failOnce = true;
    await page.route("**/api/tasks", async (route) => {
      if (failOnce) {
        failOnce = false;
        await route.fulfill({
          status: 500,
          contentType: "application/json",
          body: JSON.stringify({ code: "INTERNAL_ERROR", message: "The database is unavailable." }),
        });
        return;
      }
      await route.continue();
    });
    await page.reload();
    const errorState = page.getByRole("alert").filter({ hasText: "Could not load Tasks" });
    await expect(errorState).toBeVisible();
    await expect(errorState).toContainText("The database is unavailable.");
    const tryAgain = errorState.getByRole("button", { name: "Try again" });
    await expect(tryAgain).toBeVisible();
    await tryAgain.click();
    await expect(page.getByRole("heading", { level: 2, name: "No Tasks on the desk yet" })).toBeVisible();
    await page.unroute("**/api/tasks");
  });

  test("shows clear not-found pages for unknown Tasks and routes while the API returns stable 404s", async ({
    page,
    request,
  }) => {
    // Unknown Task and unknown Revision via the HTTP API.
    const missingTask = await request.get("/api/tasks/does-not-exist");
    expect(missingTask.status()).toBe(404);
    expect(await missingTask.json()).toMatchObject({ code: "NOT_FOUND" });
    const missingRevision = await request.get("/api/tasks/does-not-exist/revisions/1");
    expect(missingRevision.status()).toBe(404);
    expect(await missingRevision.json()).toMatchObject({ code: "NOT_FOUND" });
    const missingExport = await request.get("/api/tasks/does-not-exist/export?format=zip");
    expect(missingExport.status()).toBe(404);
    expect(await missingExport.json()).toMatchObject({ code: "NOT_FOUND" });
    const missingRestore = await request.post("/api/tasks/does-not-exist/revisions/1/restore");
    expect(missingRestore.status()).toBe(404);
    expect(await missingRestore.json()).toMatchObject({ code: "NOT_FOUND" });

    // Task Workspace: loading → retryable error → 404 not-found.
    let releaseLoad!: () => void;
    let loadCalls = 0;
    await page.route("**/api/tasks/unknown-task", async (route) => {
      loadCalls += 1;
      if (loadCalls === 1) {
        await route.fulfill({
          status: 500,
          contentType: "application/json",
          body: JSON.stringify({ code: "INTERNAL_ERROR", message: "The database is unavailable." }),
        });
        return;
      }
      await new Promise<void>((resolve) => {
        releaseLoad = resolve;
      });
      await route.continue();
    });
    await page.goto("/tasks/unknown-task");
    const loadError = page.getByRole("alert").filter({ hasText: "Could not load this Task" });
    await expect(loadError).toBeVisible();
    await expect(loadError).toContainText("The database is unavailable.");

    const retry = loadError.getByRole("button", { name: "Try again" });
    await retry.click();
    await expect(page.getByRole("status").filter({ hasText: "Loading Task…" })).toBeVisible();
    releaseLoad();
    await expect(page.getByRole("heading", { level: 1, name: "Task not found" })).toBeVisible();
    await expect(
      page.getByText(/No Task exists for this address/),
    ).toBeVisible();
    await page.unroute("**/api/tasks/unknown-task");
    await page.getByRole("link", { name: "Back to dashboard" }).click();
    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByRole("heading", { level: 1, name: "Tasks" })).toBeVisible();

    // Unknown route: the app-level not-found page.
    await page.goto("/no-such-desk-page");
    await expect(page.getByRole("heading", { level: 1, name: "This page is not on the desk" })).toBeVisible();
    const back = page.getByRole("link", { name: "Back to dashboard" });
    await expect(back).toBeVisible();
    await back.click();
    await expect(page).toHaveURL(/\/$/);
    const unknownRoute = await request.get("/no-such-desk-page");
    expect(unknownRoute.status()).toBe(404);
  });

  test("handles missing and failing Revision loads with distinct not-found and retry states", async ({
    page,
    request,
  }) => {
    const quick = await loadSeed(request, "quick-change");
    const editResponse = await request.post(`/api/tasks/${quick.id}/artifacts/task-brief/edit`, {
      data: { markdown: "# Task Brief\n\nRevision 2 content." },
    });
    expect(editResponse.status()).toBe(200);

    // Unknown Revision numbers via the API are 404s, not 500s.
    const missing = await request.get(`/api/tasks/${quick.id}/revisions/99`);
    expect(missing.status()).toBe(404);
    expect(await missing.json()).toMatchObject({
      code: "NOT_FOUND",
      message: expect.stringContaining("Revision 99 was not found"),
    });
    const invalid = await request.get(`/api/tasks/${quick.id}/revisions/not-a-number`);
    expect(invalid.status()).toBe(404);

    await page.goto(`/tasks/${quick.id}`);
    await expect(page.getByRole("heading", { level: 1, name: QUICK_TITLE })).toBeVisible();
    await page.getByRole("tab", { name: "Revisions" }).click();
    const revisionsPanel = page.getByRole("region", { name: "Revisions" });
    const liveRegion = page.locator('[role="status"][aria-live="polite"]').first();
    const viewRevisionOne = page.getByRole("button", { name: "View Revision 1" });

    // 404: clear not-found alert, guidance to pick another Revision, and no pointless retry.
    await page.route("**/api/tasks/*/revisions/1", async (route) => {
      if (route.request().method() !== "GET") {
        await route.continue();
        return;
      }
      await route.fulfill({
        status: 404,
        contentType: "application/json",
        body: JSON.stringify({
          code: "NOT_FOUND",
          message: `Revision 1 was not found for Task "${quick.id}".`,
        }),
      });
    });
    await viewRevisionOne.click();
    const notFoundAlert = revisionsPanel.getByRole("alert");
    await expect(notFoundAlert).toContainText("Revision 1 was not found");
    await expect(notFoundAlert).toContainText(/outdated link; choose another Revision/i);
    await expect(notFoundAlert.getByRole("button", { name: "Try again" })).toHaveCount(0);
    // The alert is the single announcement; nothing is duplicated in the global live region.
    await expect(liveRegion).not.toContainText("Revision 1 was not found");
    await expect(page.getByRole("tab", { name: "Revisions" })).toHaveAttribute("aria-selected", "true");
    await page.unroute("**/api/tasks/*/revisions/1");

    // 500: retryable error with Try again; retrying clears the error and opens the Revision.
    let failOnce = true;
    await page.route("**/api/tasks/*/revisions/1", async (route) => {
      if (route.request().method() !== "GET") {
        await route.continue();
        return;
      }
      if (failOnce) {
        failOnce = false;
        await route.fulfill({
          status: 500,
          contentType: "application/json",
          body: JSON.stringify({ code: "INTERNAL_ERROR", message: "The database is unavailable." }),
        });
        return;
      }
      await route.continue();
    });
    await viewRevisionOne.click();
    const retryAlert = revisionsPanel.getByRole("alert");
    await expect(retryAlert).toContainText("Could not load Revision 1");
    await expect(retryAlert).toContainText("The database is unavailable.");
    const retryButton = retryAlert.getByRole("button", { name: "Try again" });
    await expect(retryButton).toBeVisible();
    await retryButton.click();
    const banner = page.getByRole("region", { name: "Read-only Revision" });
    await expect(banner).toBeVisible();
    await expect(banner).toContainText("Read-only · Viewing Revision 1");
    await expect(revisionsPanel.getByRole("alert")).toHaveCount(0);
    await expect(page.getByRole("heading", { level: 1, name: "Task Brief" })).toBeVisible();
    await page.unroute("**/api/tasks/*/revisions/1");
  });

  test("shows retryable inline export errors without navigating away, then succeeds on retry", async ({
    page,
    request,
  }) => {
    const quick = await loadSeed(request, "quick-change");
    await page.goto(`/tasks/${quick.id}`);
    await expect(page.getByRole("heading", { level: 1, name: QUICK_TITLE })).toBeVisible();
    const downloads: string[] = [];
    page.on("download", (download) => downloads.push(download.suggestedFilename()));
    const liveRegion = page.locator('[role="status"][aria-live="polite"]').first();
    const exportTrigger = page.getByRole("button", { name: "Export", exact: true });
    let mode: "server" | "network" | "pass" = "server";
    await page.route("**/api/tasks/*/export*", async (route) => {
      if (mode === "server") {
        await route.fulfill({
          status: 500,
          contentType: "application/json",
          body: JSON.stringify({ code: "INTERNAL_ERROR", message: "Export failed on purpose." }),
        });
        return;
      }
      if (mode === "network") {
        await route.abort();
        return;
      }
      await route.continue();
    });

    // Server error: inline alert in the workspace, no navigation, no download.
    await exportTrigger.click();
    await page.getByRole("menuitem", { name: /Download ZIP/ }).click();
    const errorCallout = mainAlert(page);
    await expect(errorCallout).toContainText("Could not download the ZIP export: Export failed on purpose.");
    await expect(errorCallout).toContainText("Try again from the Export menu.");
    await expect(page).toHaveURL(new RegExp(`/tasks/${quick.id}$`));
    await expect(page.getByRole("heading", { level: 1, name: QUICK_TITLE })).toBeVisible();
    expect(downloads).toEqual([]);
    await expect(exportTrigger).toBeFocused();
    // The inline alert is the single announcement for the failure.
    await expect(liveRegion).not.toContainText("Could not download");

    // Network error: different retry guidance, still no navigation or download.
    mode = "network";
    await exportTrigger.click();
    await page.getByRole("menuitem", { name: /Download combined Markdown/ }).click();
    await expect(errorCallout).toContainText(
      "Could not download the combined Markdown export",
    );
    await expect(errorCallout).toContainText("Check that the local server is running");
    await expect(page).toHaveURL(new RegExp(`/tasks/${quick.id}$`));
    expect(downloads).toEqual([]);

    // Retrying against the real endpoint succeeds, replaces the error with confirmation, and downloads.
    mode = "pass";
    const downloadPromise = page.waitForEvent("download");
    await exportTrigger.click();
    await page.getByRole("menuitem", { name: /Download ZIP/ }).click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toBe(
      "add-delivery-window-to-click-and-collect-confirm-quick-change-r1.zip",
    );
    await expect(mainAlert(page)).toHaveCount(0);
    await expect(page.getByRole("status").filter({ hasText: "Started ZIP download" })).toBeVisible();
    await expect(exportTrigger).toBeFocused();
    expect(downloads).toEqual(["add-delivery-window-to-click-and-collect-confirm-quick-change-r1.zip"]);
  });

  test("guards header wordmark navigation with unsaved edits, allows backdrop and Escape dismissal, and blocks closing dialogs while submitting", async ({
    page,
    request,
  }) => {
    const quick = await loadSeed(request, "quick-change");
    await page.goto(`/tasks/${quick.id}`);
    await expect(page.getByRole("heading", { level: 1, name: QUICK_TITLE })).toBeVisible();
    const pane = page.getByRole("region", { name: /^Artifact: / });
    const textarea = pane.getByLabel("Markdown");
    const wordmark = page.getByRole("link", { name: "Domain Architect Workbench — dashboard" });
    const discardDialog = page.getByRole("dialog", { name: "Discard unsaved changes?" });

    // Unsaved edits guard the header wordmark just like the Back link.
    await pane.getByRole("button", { name: "Edit", exact: true }).click();
    await expect(textarea).toBeFocused();
    await textarea.fill("# Unsaved draft\n\nDo not lose this when clicking the wordmark.");
    await wordmark.click();
    await expect(discardDialog).toBeVisible();
    await expect(discardDialog).toContainText("leaving for the dashboard");
    await discardDialog.getByRole("button", { name: "Keep editing" }).click();
    await expect(discardDialog).toHaveCount(0);
    await expect(page).toHaveURL(new RegExp(`/tasks/${quick.id}$`));
    await expect(wordmark).toBeFocused();
    await expect(textarea).toHaveValue(/Do not lose this/);

    // Backdrop click dismisses a clean discard confirmation and restores focus to the trigger.
    await wordmark.click();
    await expect(discardDialog).toBeVisible();
    const backdrop = page.locator("[data-dialog-backdrop]");
    const backdropBox = await backdrop.boundingBox();
    expect(backdropBox).not.toBeNull();
    await page.mouse.click(8, 8);
    await expect(discardDialog).toHaveCount(0);
    await expect(wordmark).toBeFocused();
    await expect(textarea).toHaveValue(/Do not lose this/);

    // Escape also cancels; confirming discards, creates no Revision, and lands on the dashboard.
    await wordmark.click();
    await expect(discardDialog).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(discardDialog).toHaveCount(0);
    await wordmark.click();
    await discardDialog.getByRole("button", { name: "Discard changes" }).click();
    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByRole("link", { name: new RegExp(QUICK_TITLE) })).toBeVisible();
    const unchanged = await (await request.get(`/api/tasks/${quick.id}`)).json();
    expect(unchanged.revisions).toHaveLength(1);
    expect(unchanged.latestRevisionNumber).toBe(1);

    // Regenerate dialog: backdrop click closes a non-submitting dialog and returns focus to its trigger.
    await page.getByRole("link", { name: new RegExp(QUICK_TITLE) }).click();
    await expect(page.getByRole("heading", { level: 1, name: QUICK_TITLE })).toBeVisible();
    const regenerateTrigger = page.getByRole("button", { name: "Regenerate", exact: true });
    await regenerateTrigger.click();
    const regenerateDialog = page.getByRole("dialog", { name: /Regenerate Revision 2/ });
    await expect(regenerateDialog).toBeVisible();
    await page.mouse.click(8, 8);
    await expect(regenerateDialog).toHaveCount(0);
    await expect(regenerateTrigger).toBeFocused();

    // Change tier dialog: while a save is in flight, backdrop clicks and Escape cannot dismiss it.
    let releaseTierSave!: () => void;
    const tierSaveGate = new Promise<void>((resolve) => {
      releaseTierSave = resolve;
    });
    await page.route("**/api/tasks/*/tier", async (route) => {
      if (route.request().method() !== "PATCH") {
        await route.continue();
        return;
      }
      await tierSaveGate;
      await route.continue();
    });
    await page.getByRole("tab", { name: "Overview" }).click();
    const changeTierTrigger = page.getByRole("button", { name: "Change tier" });
    await changeTierTrigger.click();
    const tierDialog = page.getByRole("dialog", { name: "Change tier" });
    await expect(tierDialog).toBeVisible();
    await tierDialog.getByLabel("Tier", { exact: true }).selectOption("standard-change");
    await tierDialog
      .getByLabel("Justification", { exact: true })
      .fill("Cross-team scope discovered after intake.");
    await tierDialog.getByRole("button", { name: "Save tier" }).click();
    await expect(tierDialog).toHaveAttribute("aria-busy", "true");
    await expect(tierDialog.getByRole("button", { name: "Saving tier…" })).toBeDisabled();
    await page.mouse.click(8, 8);
    await page.keyboard.press("Escape");
    await page.waitForTimeout(150);
    await expect(tierDialog).toBeVisible();
    await expect(page.getByRole("dialog")).toHaveCount(1);
    releaseTierSave();
    await expect(tierDialog).toHaveCount(0);
    await expect(changeTierTrigger).toBeFocused();
    await expect(page.getByRole("group", { name: "Task status" })).toContainText("Standard Change");
    await expect(page.getByRole("group", { name: "Task status" })).toContainText("Tier Override");
    await expect(page.locator('[role="status"][aria-live="polite"]').first()).toHaveText(
      "Tier Override set. Effective Tier: Standard Change.",
    );
    await page.unroute("**/api/tasks/*/tier");

    // Restore dialog also blocks backdrop/Escape while its request is in flight.
    await request.post(`/api/tasks/${quick.id}/artifacts/task-brief/edit`, {
      data: { markdown: "# Task Brief\n\nSecond revision." },
    });
    await page.reload();
    await expect(page.getByRole("heading", { level: 1, name: QUICK_TITLE })).toBeVisible();
    await page.getByRole("tab", { name: "Revisions" }).click();
    let releaseRestore!: () => void;
    const restoreGate = new Promise<void>((resolve) => {
      releaseRestore = resolve;
    });
    await page.route("**/api/tasks/*/revisions/*/restore", async (route) => {
      await restoreGate;
      await route.continue();
    });
    const restoreTrigger = page.getByRole("button", { name: "Restore Revision 1" });
    await restoreTrigger.click();
    const restoreDialog = page.getByRole("dialog", { name: /Restore Revision 1/ });
    await expect(restoreDialog).toBeVisible();
    await restoreDialog.getByRole("button", { name: "Restore Revision 1" }).click();
    await expect(restoreDialog).toHaveAttribute("aria-busy", "true");
    await page.mouse.click(8, 8);
    await page.keyboard.press("Escape");
    await page.waitForTimeout(150);
    await expect(restoreDialog).toBeVisible();
    releaseRestore();
    await expect(restoreDialog).toHaveCount(0);
    await expect(restoreTrigger).toBeFocused();
    await expect(page.getByText("Revision 3 · Restored").first()).toBeVisible();
    await page.unroute("**/api/tasks/*/revisions/*/restore");
  });

  test("keeps Mermaid failures contained with visible source while the editor stays usable", async ({
    page,
    request,
  }) => {
    const pageErrors: string[] = [];
    page.on("pageerror", (error) => pageErrors.push(error.message));
    const standard = await loadSeed(request, "standard-change");
    await page.goto(`/tasks/${standard.id}`);
    await expect(page.getByRole("heading", { level: 1, name: STANDARD_TITLE })).toBeVisible();
    const pane = page.getByRole("region", { name: /^Artifact: / });
    const navigator = page.getByRole("navigation", { name: "Artifact navigator" });
    await navigator.getByRole("button", { name: /As-Is \/ To-Be View/ }).click();
    await expect(pane.getByRole("heading", { level: 1, name: "As-Is / To-Be View" })).toBeVisible();
    const liveFigures = pane.locator("[data-mermaid-diagram]");
    await expect(liveFigures).toHaveCount(2);
    for (let index = 0; index < 2; index += 1) {
      await expect(liveFigures.nth(index)).toHaveAttribute("data-mermaid-status", "ready", {
        timeout: 20_000,
      });
    }

    await pane.getByRole("button", { name: "Edit", exact: true }).click();
    const textarea = pane.getByLabel("Markdown");
    await expect(textarea).toBeFocused();
    const broken = [
      "# As-Is / To-Be View",
      "",
      "## As-Is Flow",
      "",
      "```mermaid",
      "flowchart LR",
      '  A["Broken --> -->',
      "```",
      "",
      "Still editable while the diagram is broken.",
    ].join("\n");
    await textarea.fill(broken);
    const preview = pane.getByRole("region", { name: "Live preview" });
    const figure = preview.locator("[data-mermaid-diagram]");
    await expect(figure).toHaveCount(1);
    await expect(figure).toHaveAttribute("data-mermaid-status", "error", { timeout: 20_000 });
    await expect(figure.getByRole("alert")).toContainText(/could not be rendered/i);
    await expect(figure.locator("[data-mermaid-source]")).toContainText('A["Broken --> -->');
    // The rest of the workspace is unaffected and the draft is still editable.
    await expect(textarea).toHaveValue(broken);
    await expect(textarea).toBeEditable();
    await expect(page.getByRole("tab", { name: "Overview" })).toBeEnabled();
    await expect(page.getByRole("button", { name: "Save changes" })).toBeEnabled();
    await expect(page.getByRole("button", { name: "Regenerate", exact: true })).toBeEnabled();
    await pane.getByRole("button", { name: "Discard", exact: true }).click();
    await expect(pane.getByRole("heading", { level: 1, name: "As-Is / To-Be View" })).toBeVisible();
    await expect(pane.locator("[data-mermaid-diagram]")).toHaveCount(2);
    await expect(pane.locator('[data-mermaid-status="ready"]')).toHaveCount(2, { timeout: 20_000 });
    expect(pageErrors).toEqual([]);
  });
});
