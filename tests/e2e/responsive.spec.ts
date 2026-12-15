import { expect, test, type APIRequestContext, type Page } from "@playwright/test";

import { resetE2eDatabase } from "./support/database";
import { taskStatus } from "./support/workspace";

const QUICK_TITLE = "Add delivery-window to click-and-collect confirmation email";
const STANDARD_TITLE = "Expose real-time stock availability to partner marketplace API";
const MAJOR_TITLE = "Launch usage-based subscription billing in a new region";

async function expectNoHorizontalOverflow(page: Page, label: string): Promise<void> {
  await page.waitForTimeout(80);
  const metrics = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(
    metrics.scrollWidth,
    `${label}: page scrollWidth ${metrics.scrollWidth} exceeds viewport ${metrics.innerWidth}`,
  ).toBeLessThanOrEqual(metrics.innerWidth);
}

async function expectWithinViewport(
  page: Page,
  locator: ReturnType<Page["locator"]>,
  label: string,
): Promise<void> {
  const box = await locator.boundingBox();
  expect(box, `${label}: no bounding box`).not.toBeNull();
  if (!box) {
    return;
  }
  const viewport = page.viewportSize();
  expect(viewport).not.toBeNull();
  if (!viewport) {
    return;
  }
  expect(box.x, `${label}: left edge ${box.x}`).toBeGreaterThanOrEqual(-1);
  expect(box.y, `${label}: top edge ${box.y}`).toBeGreaterThanOrEqual(-1);
  expect(box.x + box.width, `${label}: right edge`).toBeLessThanOrEqual(viewport.width + 1);
  expect(box.y + box.height, `${label}: bottom edge`).toBeLessThanOrEqual(viewport.height + 1);
}

async function loadSeed(
  request: APIRequestContext,
  key: "quick-change" | "standard-change" | "major-implementation",
): Promise<{ id: string; title: string }> {
  const response = await request.post(`/api/examples/${key}/load`);
  expect(response.status()).toBe(201);
  return (await response.json()) as { id: string; title: string };
}

test.beforeEach(() => {
  resetE2eDatabase();
});

test.describe("Responsive drafting desk at 375px", () => {
  test.use({ viewport: { width: 375, height: 812 } });

  test("completes the mobile workspace loop: dashboard cards, picker, edit/save, Change tier, Regenerate, Restore, and exports", async ({
    page,
    request,
  }) => {
    test.setTimeout(90_000);
    await loadSeed(request, "quick-change");
    await loadSeed(request, "standard-change");
    const major = await loadSeed(request, "major-implementation");

    // Dashboard becomes a list of cards with labelled metadata and no table header.
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1, name: "Tasks" })).toBeVisible();
    const taskLinks = page.locator('main section a[href^="/tasks/"]');
    await expect(taskLinks).toHaveCount(3);
    const columnHeader = page.locator('div[aria-hidden="true"]').filter({ hasText: "Last updated" });
    await expect(columnHeader).toBeHidden();
    const majorLink = page.getByRole("link", { name: new RegExp(MAJOR_TITLE) });
    await expect(majorLink).toBeVisible();
    await expect(majorLink).toContainText("Effective Tier");
    await expect(majorLink).toContainText("Override");
    await expect(majorLink).toContainText("Latest Revision");
    await expect(majorLink).toContainText("Last updated");
    await expectWithinViewport(page, majorLink, "mobile task card");
    await expectNoHorizontalOverflow(page, "dashboard at 375px");

    // Load example menu fits inside the viewport and closes on Escape.
    const loadTrigger = page.getByRole("button", { name: "Load example" });
    await loadTrigger.click();
    const loadMenu = page.getByRole("menu", { name: "Load example" });
    await expect(loadMenu).toBeVisible();
    await expectWithinViewport(page, loadMenu, "load example menu at 375px");
    await page.keyboard.press("Escape");
    await expect(loadMenu).toHaveCount(0);
    await expect(loadTrigger).toBeFocused();

    // Open the Major Implementation Task from its card.
    await majorLink.click();
    await expect(page).toHaveURL(new RegExp(`/tasks/${major.id}$`));
    await expect(page.getByRole("heading", { level: 1, name: MAJOR_TITLE })).toBeVisible();
    await expectNoHorizontalOverflow(page, "workspace at 375px");

    const pane = page.getByRole("region", { name: /^Artifact: / });
    await expect(pane.getByRole("heading", { level: 1, name: "Task Brief" })).toBeVisible();
    await expect(page.getByRole("navigation", { name: "Artifact navigator" })).toBeHidden();
    await expect(page.getByRole("tablist", { name: "Task Workspace views" })).toBeVisible();
    await expectNoHorizontalOverflow(page, "workspace with tabs at 375px");

    // Artifact picker dialog fits the viewport, is keyboard reachable, and selects.
    const picker = page.getByRole("button", { name: /Task Brief/ });
    await picker.click();
    const pickerDialog = page.getByRole("dialog", { name: "Artifacts" });
    await expect(pickerDialog).toBeVisible();
    await expectWithinViewport(page, pickerDialog, "artifact picker dialog at 375px");
    await pickerDialog.getByRole("button", { name: /Sizing Rationale/ }).click();
    await expect(pickerDialog).toHaveCount(0);
    await expect(pane.getByRole("heading", { level: 1, name: "Sizing Rationale" })).toBeVisible();
    await expect(pane.getByRole("table")).toBeVisible();
    await expectNoHorizontalOverflow(page, "Sizing Rationale table at 375px");
    // The table scrolls inside its own labelled region, not the page.
    const tableRegion = pane.getByRole("region", { name: /Table/ });
    await expect(tableRegion).toBeVisible();

    // Edit and save at 375px: editor stacks above the live preview.
    await pane.getByRole("button", { name: "Edit", exact: true }).click();
    const textarea = pane.getByLabel("Markdown");
    await expect(textarea).toBeFocused();
    const textareaBox = await textarea.boundingBox();
    const previewBox = await pane.getByRole("region", { name: "Live preview" }).boundingBox();
    expect(textareaBox).not.toBeNull();
    expect(previewBox).not.toBeNull();
    if (textareaBox && previewBox) {
      expect(previewBox.y).toBeGreaterThanOrEqual(textareaBox.y + textareaBox.height - 1);
    }
    const mobileMarkdown = "# Mobile Sizing Notes\n\nEdited on a narrow screen.";
    await textarea.fill(mobileMarkdown);
    await expectNoHorizontalOverflow(page, "editor at 375px");
    await pane.getByRole("button", { name: "Save changes" }).click();
    await expect(page.getByRole("note").filter({ hasText: "Artifact saved as Revision 2" })).toBeVisible();
    await expect(page.getByText("Revision 2 · Edited").first()).toBeVisible();
    await expect(pane.getByRole("heading", { level: 1, name: "Mobile Sizing Notes" })).toBeVisible();
    await expect(pane.getByRole("button", { name: "Edit", exact: true })).toBeFocused();
    await expectNoHorizontalOverflow(page, "saved workspace at 375px");

    // Discard also returns focus deterministically to Edit at 375px.
    await pane.getByRole("button", { name: "Edit", exact: true }).click();
    const discardTextarea = pane.getByLabel("Markdown");
    await expect(discardTextarea).toBeFocused();
    await discardTextarea.fill("# Discard me\n\nUnsaved narrow-screen draft.");
    await pane.getByRole("button", { name: "Discard", exact: true }).click();
    await expect(pane.getByLabel("Markdown")).toHaveCount(0);
    await expect(pane.getByRole("button", { name: "Edit", exact: true })).toBeFocused();
    await expect(taskStatus(page)).toContainText("Revision 2 · Edited");

    // Change tier dialog fits, validates, and saves an override.
    await page.getByRole("tab", { name: "Overview" }).click();
    await expect(page.getByRole("region", { name: "Right-sizing" })).toBeVisible();
    await expectNoHorizontalOverflow(page, "overview at 375px");
    await page.getByRole("button", { name: "Change tier" }).click();
    const changeTier = page.getByRole("dialog", { name: "Change tier" });
    await expect(changeTier).toBeVisible();
    await expectWithinViewport(page, changeTier, "change tier dialog at 375px");
    await changeTier.getByLabel("Tier", { exact: true }).selectOption("standard-change");
    const justification = changeTier.getByLabel("Justification", { exact: true });
    await expect(justification).toBeVisible();
    await justification.scrollIntoViewIfNeeded();
    await expectWithinViewport(page, justification, "justification field at 375px");
    await justification.fill("Narrow-screen override to Standard Change.");
    await expectWithinViewport(
      page,
      changeTier.getByRole("button", { name: "Save tier" }),
      "save tier button at 375px",
    );
    await changeTier.getByRole("button", { name: "Save tier" }).click();
    await expect(changeTier).toHaveCount(0);
    const mismatch = page.getByRole("status", { name: "Output Pack Tier mismatch" });
    await expect(mismatch).toBeVisible();
    await expectNoHorizontalOverflow(page, "overview with mismatch banner at 375px");

    // Regenerate dialog fits and creates Revision 3 for Standard Change.
    await page.getByRole("button", { name: "Regenerate", exact: true }).click();
    const regenerate = page.getByRole("dialog", { name: /Regenerate Revision 3/ });
    await expect(regenerate).toBeVisible();
    await expectWithinViewport(page, regenerate, "regenerate dialog at 375px");
    await expect(regenerate.getByRole("button", { name: "Cancel", exact: true })).toBeFocused();
    await expectWithinViewport(
      page,
      regenerate.getByRole("button", { name: "Regenerate Revision 3" }),
      "regenerate confirm button at 375px",
    );
    await regenerate.getByRole("button", { name: "Regenerate Revision 3" }).click();
    await expect(regenerate).toHaveCount(0);
    await expect(page.getByText("Revision 3 · Regenerated").first()).toBeVisible();
    await expect(mismatch).toHaveCount(0);
    await expectNoHorizontalOverflow(page, "regenerated workspace at 375px");

    // Revisions list and Restore dialog fit; Restore creates Revision 4.
    await page.getByRole("tab", { name: "Revisions" }).click();
    await expect(page.getByRole("heading", { level: 2, name: "Revisions" })).toBeVisible();
    await expectNoHorizontalOverflow(page, "revisions list at 375px");
    const restoreTrigger = page.getByRole("button", { name: "Restore Revision 1" });
    await restoreTrigger.scrollIntoViewIfNeeded();
    await restoreTrigger.click();
    const restore = page.getByRole("dialog", { name: /Restore Revision 1/ });
    await expect(restore).toBeVisible();
    await expectWithinViewport(page, restore, "restore dialog at 375px");
    await restore.getByRole("button", { name: "Restore Revision 1" }).click();
    await expect(restore).toHaveCount(0);
    await expect(page.getByText("Revision 4 · Restored").first()).toBeVisible();
    await expectNoHorizontalOverflow(page, "restored workspace at 375px");

    // Export menu fits inside the viewport and both downloads start with confirmation.
    const exportTrigger = page.getByRole("button", { name: "Export", exact: true });
    await exportTrigger.click();
    const exportMenu = page.getByRole("menu", { name: "Export latest Revision" });
    await expect(exportMenu).toBeVisible();
    await expectWithinViewport(page, exportMenu, "export menu at 375px");
    const zipDownload = page.waitForEvent("download");
    await exportMenu.getByRole("menuitem", { name: /Download ZIP/ }).click();
    const zip = await zipDownload;
    // Revision 4 is a Restored copy of Revision 1, so its pack Tier is Major Implementation.
    expect(zip.suggestedFilename()).toBe(
      "launch-usage-based-subscription-billing-in-a-new-major-implementation-r4.zip",
    );
    await expect(page.getByRole("status").filter({ hasText: "Started ZIP download" })).toBeVisible();
    await expectNoHorizontalOverflow(page, "export confirmation at 375px");

    await exportTrigger.click();
    const mdDownload = page.waitForEvent("download");
    await page.getByRole("menuitem", { name: /Download combined Markdown/ }).click();
    const markdown = await mdDownload;
    expect(markdown.suggestedFilename()).toBe(
      "launch-usage-based-subscription-billing-in-a-new-major-implementation-r4.md",
    );
    await expect(
      page.getByRole("status").filter({ hasText: "Started combined Markdown download" }),
    ).toBeVisible();
  });

  test("creates a Task through the full wizard at 375px: Intake, scoring cards, override, review, create", async ({
    page,
    request,
  }) => {
    test.setTimeout(60_000);
    await page.goto("/tasks/new");
    await expect(page.getByRole("heading", { level: 1, name: "New Task" })).toBeVisible();
    await expectNoHorizontalOverflow(page, "wizard intake step at 375px");

    // Step 1: Intake with add/remove Affected Systems & Teams.
    await page.getByLabel("Title", { exact: true }).fill("Mobile checkout confirmation change");
    await page.getByLabel("Raw Request", { exact: true }).fill("Please add a delivery window to the confirmation.");
    await page.getByLabel("Desired Outcome", { exact: true }).fill("Customers see a delivery window.");
    await page.getByLabel("Requester", { exact: true }).fill("Retail Operations");
    const systemInput = page.getByLabel("Add a system or team");
    await systemInput.fill("Checkout API");
    await page.getByRole("button", { name: "Add", exact: true }).click();
    await systemInput.fill("Temporary Entry");
    await systemInput.press("Enter");
    await systemInput.fill("Payments Team");
    await page.getByRole("button", { name: "Add", exact: true }).click();
    const removeButtons = page.getByRole("button", { name: /^Remove / });
    await expect(removeButtons).toHaveCount(3);
    await page.getByRole("button", { name: "Remove Temporary Entry" }).click();
    await expect(removeButtons).toHaveCount(2);
    await expect(systemInput).toBeFocused();
    await page.getByLabel("Known Constraints", { exact: true }).fill("Launch remains in four weeks.");
    await expectNoHorizontalOverflow(page, "wizard intake step with entries at 375px");
    await page.getByRole("button", { name: "Continue to Right-size" }).click();

    // Step 2: all seven scoring cards and live summary fit at 375px.
    await expect(page.getByRole("heading", { level: 2, name: "Right-size" })).toBeFocused();
    await expect(page.getByRole("region", { name: "Right-sizing summary" })).toBeVisible();
    for (let index = 0; index < 7; index += 1) {
      const group = page.getByRole("group").filter({ has: page.locator(`input[type="radio"][name]`) }).nth(index);
      await expect(group.getByRole("radio")).toHaveCount(4);
    }
    await expectNoHorizontalOverflow(page, "wizard right-size step at 375px");
    const factors = [
      "blastRadius",
      "reversibility",
      "dataContractImpact",
      "nfrSecurityCompliance",
      "uncertaintyNovelty",
      "dependencyCoordination",
      "investmentStrategicImpact",
    ] as const;
    for (const key of factors) {
      const radio = page.locator(`input[name="${key}"]`).nth(1);
      await radio.scrollIntoViewIfNeeded();
      await radio.check({ force: true });
    }
    const summary = page.getByRole("region", { name: "Right-sizing summary" });
    await expect(summary).toContainText("7 / 21");
    await expect(summary).toContainText("Standard Change");
    await expectNoHorizontalOverflow(page, "wizard right-size ratings at 375px");

    // Override to Quick Change with justification at 375px.
    await page.getByRole("radio", { name: "Override Tier Recommendation" }).check();
    await page.getByLabel("Override Tier", { exact: true }).selectOption("quick-change");
    const overrideJustification = page.getByLabel("Justification", { exact: true });
    await overrideJustification.scrollIntoViewIfNeeded();
    await overrideJustification.fill("Small reversible change despite the broad checklist.");
    await expect(summary).toContainText("Quick Change");
    await expectNoHorizontalOverflow(page, "wizard override fields at 375px");
    await page.getByRole("button", { name: "Continue to Review" }).click();

    // Step 3: Review shows Intake, effective Tier, catalog count, and Create Task.
    await expect(page.getByRole("heading", { level: 2, name: "Review & generate" })).toBeFocused();
    await expectNoHorizontalOverflow(page, "wizard review step at 375px");
    const catalog = page.getByRole("region", { name: "Artifact Catalog preview" });
    await expect(catalog).toContainText("8 Artifacts");
    await expect(catalog.locator("li")).toHaveCount(8);
    await expect(page.getByText("Generated for Quick Change because of the Tier Override.")).toBeVisible();
    await expect(page.getByText("Quick Change", { exact: true }).first()).toBeVisible();
    const createButton = page.getByRole("button", { name: "Create Task" });
    await createButton.scrollIntoViewIfNeeded();
    await expectWithinViewport(page, createButton, "Create Task button at 375px");
    await createButton.click();

    // Lands on the populated Task Workspace without horizontal overflow.
    await expect(page).toHaveURL(/\/tasks\/[0-9a-f-]+$/i);
    await expect(
      page.getByRole("heading", { level: 1, name: "Mobile checkout confirmation change" }),
    ).toBeVisible();
    const status = page.getByRole("group", { name: "Task status" });
    await expect(status).toContainText("Quick Change");
    await expect(status).toContainText("Tier Override");
    await expect(status).toContainText("Revision 1 · Generated");
    await expect(page.getByRole("region", { name: /^Artifact: / }).getByRole("heading", { level: 1, name: "Task Brief" })).toBeVisible();
    await expectNoHorizontalOverflow(page, "workspace after mobile creation at 375px");

    // The new Task is persisted with the override and the 8-Artifact pack.
    const tasks = (await (await request.get("/api/tasks")).json()) as Array<{ id: string; title: string }>;
    const created = tasks.find((task) => task.title === "Mobile checkout confirmation change");
    expect(created).toBeTruthy();
    const detail = await (await request.get(`/api/tasks/${created!.id}`)).json();
    expect(detail.effectiveTier).toBe("quick-change");
    expect(detail.tierOverride).toMatchObject({ tier: "quick-change" });
    expect(detail.latestRevision.artifacts).toHaveLength(8);
    expect(detail.affectedSystems).toEqual(["Checkout API", "Payments Team"]);
  });
});

test.describe("Responsive breakpoints between mobile and desktop", () => {
  test("collapses the Artifact navigator below 1024px, stacks editor and preview below 700px, and switches dashboard cards below 768px", async ({
    page,
    request,
  }) => {
    test.setTimeout(90_000);
    await loadSeed(request, "standard-change");
    const standard = await loadSeed(request, "quick-change");
    await page.goto("/");
    await expect(page.getByRole("link", { name: new RegExp(STANDARD_TITLE) })).toBeVisible();

    // Dashboard: cards at 699px, table at 768px and above.
    await page.setViewportSize({ width: 699, height: 900 });
    await expect(
      page.locator('div[aria-hidden="true"]').filter({ hasText: "Last updated" }),
    ).toBeHidden();
    await expectNoHorizontalOverflow(page, "dashboard at 699px");
    await page.setViewportSize({ width: 768, height: 900 });
    await expect(
      page.locator('div[aria-hidden="true"]').filter({ hasText: "Last updated" }),
    ).toBeVisible();
    await expectNoHorizontalOverflow(page, "dashboard at 768px");

    // 900px: navigator is a picker dialog; selecting works and the page never overflows.
    await page.setViewportSize({ width: 900, height: 900 });
    await page.getByRole("link", { name: new RegExp(STANDARD_TITLE) }).click();
    await expect(page.getByRole("heading", { level: 1, name: STANDARD_TITLE })).toBeVisible();
    await expect(page.getByRole("navigation", { name: "Artifact navigator" })).toBeHidden();
    await expectNoHorizontalOverflow(page, "workspace at 900px");
    const picker = page.getByRole("button", { name: /Task Brief/ });
    await expect(picker).toBeVisible();
    await picker.click();
    const dialog = page.getByRole("dialog", { name: "Artifacts" });
    await expect(dialog).toBeVisible();
    await expectWithinViewport(page, dialog, "artifact picker at 900px");
    await dialog.getByRole("button", { name: /As-Is \/ To-Be View/ }).click();
    const pane = page.getByRole("region", { name: /^Artifact: / });
    await expect(pane.getByRole("heading", { level: 1, name: "As-Is / To-Be View" })).toBeVisible();
    await expectNoHorizontalOverflow(page, "diagram Artifact at 900px");

    // 768px: still collapsed, picker still works on a tablet-width viewport.
    await page.setViewportSize({ width: 768, height: 900 });
    await expect(page.getByRole("navigation", { name: "Artifact navigator" })).toBeHidden();
    await expect(page.getByRole("tablist", { name: "Task Workspace views" })).toBeVisible();
    await expectNoHorizontalOverflow(page, "workspace at 768px");

    // 1023px: still collapsed; 1024px: persistent navigator returns.
    await page.setViewportSize({ width: 1023, height: 900 });
    await expect(page.getByRole("navigation", { name: "Artifact navigator" })).toBeHidden();
    await page.setViewportSize({ width: 1024, height: 900 });
    const navigator = page.getByRole("navigation", { name: "Artifact navigator" });
    await expect(navigator).toBeVisible();
    await expect(page.getByRole("button", { name: /Artifacts$/ }).filter({ hasText: "As-Is / To-Be View" })).toHaveCount(0);
    await expectNoHorizontalOverflow(page, "workspace at 1024px");
    // Comfortable reading measure on desktop: the Markdown column is capped at 72ch
    // (the browser resolves that to a fixed pixel width instead of letting text span the pane).
    const measure = await pane.locator(".draft-prose").first().evaluate((element) => {
      const style = getComputedStyle(element);
      return {
        maxWidth: Number.parseFloat(style.maxWidth),
        width: element.getBoundingClientRect().width,
      };
    });
    expect(measure.maxWidth).toBeGreaterThan(500);
    expect(measure.maxWidth).toBeLessThanOrEqual(760);
    expect(measure.width).toBeLessThanOrEqual(measure.maxWidth + 1);
    await navigator.getByRole("button", { name: /Sizing Rationale/ }).click();
    await expect(pane.getByRole("heading", { level: 1, name: "Sizing Rationale" })).toBeVisible();

    // Editor and preview: side by side at 700px, stacked at 699px.
    await page.setViewportSize({ width: 700, height: 900 });
    await expect(page.getByRole("navigation", { name: "Artifact navigator" })).toBeHidden();
    await pane.getByRole("button", { name: "Edit", exact: true }).click();
    const textarea = pane.getByLabel("Markdown");
    await expect(textarea).toBeFocused();
    let textareaBox = await textarea.boundingBox();
    let previewBox = await pane.getByRole("region", { name: "Live preview" }).boundingBox();
    expect(textareaBox).not.toBeNull();
    expect(previewBox).not.toBeNull();
    if (textareaBox && previewBox) {
      expect(previewBox.x).toBeGreaterThanOrEqual(textareaBox.x + textareaBox.width - 1);
    }
    await expectNoHorizontalOverflow(page, "editor at 700px");

    await page.setViewportSize({ width: 699, height: 900 });
    textareaBox = await textarea.boundingBox();
    previewBox = await pane.getByRole("region", { name: "Live preview" }).boundingBox();
    expect(textareaBox).not.toBeNull();
    expect(previewBox).not.toBeNull();
    if (textareaBox && previewBox) {
      expect(previewBox.y).toBeGreaterThanOrEqual(textareaBox.y + textareaBox.height - 1);
    }
    await expectNoHorizontalOverflow(page, "editor at 699px");
    await pane.getByRole("button", { name: "Discard", exact: true }).click();
    await expect(pane.getByLabel("Markdown")).toHaveCount(0);

    // Quick Change Task also fits at the small end of the intermediate range.
    await page.setViewportSize({ width: 820, height: 900 });
    await page.goto(`/tasks/${standard.id}`);
    await expect(page.getByRole("heading", { level: 1, name: QUICK_TITLE })).toBeVisible();
    await expect(page.getByRole("navigation", { name: "Artifact navigator" })).toBeHidden();
    await expectNoHorizontalOverflow(page, "Quick Change workspace at 820px");
  });

  test("settings page and both provider panels fit at 375px with visible controls", async ({
    page,
  }) => {
    await page.goto("/settings");
    await expect(page.getByRole("heading", { level: 1, name: "Settings" })).toBeVisible();
    await expect(page.getByRole("heading", { level: 2, name: "AI status" })).toBeVisible();
    await expectNoHorizontalOverflow(page, "settings manual provider at 375px");
    const baseUrl = page.getByLabel("Base URL", { exact: true });
    await baseUrl.scrollIntoViewIfNeeded();
    await expectWithinViewport(page, baseUrl, "settings base URL at 375px");
    const save = page.getByRole("button", { name: "Save settings" });
    await save.scrollIntoViewIfNeeded();
    await expectWithinViewport(page, save, "settings save button at 375px");

    await page.getByRole("radio", { name: /OpenCode \(local login\)/ }).check();
    await expect(page.getByLabel("Model", { exact: true })).toBeVisible();
    await expectNoHorizontalOverflow(page, "settings OpenCode provider at 375px");
    const clear = page.getByRole("button", { name: "Clear saved settings" });
    await clear.scrollIntoViewIfNeeded();
    await expectWithinViewport(page, clear, "settings clear button at 375px");
    const suggestions = page.getByText(/Model suggestions from the local CLI/);
    await suggestions.scrollIntoViewIfNeeded();
    await expectWithinViewport(page, suggestions, "settings model suggestions at 375px");
    await expectNoHorizontalOverflow(page, "settings environment fallback at 375px");
  });
});
