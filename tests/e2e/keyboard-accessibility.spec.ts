import { expect, test, type Locator, type Page } from "@playwright/test";

import { resetE2eDatabase } from "./support/database";
import { liveAnnouncement } from "./support/workspace";

const QUICK_TITLE = "Add delivery-window to click-and-collect confirmation email";
const STANDARD_TITLE = "Expose real-time stock availability to partner marketplace API";

const FACTORS = [
  "blastRadius",
  "reversibility",
  "dataContractImpact",
  "nfrSecurityCompliance",
  "uncertaintyNovelty",
  "dependencyCoordination",
  "investmentStrategicImpact",
] as const;

/** Presses Tab (or Shift+Tab) until the single-match locator is the active element. */
async function tabUntil(
  page: Page,
  target: Locator,
  options: { shift?: boolean; max?: number } = {},
): Promise<void> {
  const max = options.max ?? 60;
  for (let attempt = 0; attempt < max; attempt += 1) {
    await page.keyboard.press(options.shift ? "Shift+Tab" : "Tab");
    const focused = await target.evaluate((element) => document.activeElement === element);
    if (focused) {
      return;
    }
  }
  const active = await page.evaluate(() => {
    const element = document.activeElement;
    if (!element) return "none";
    return `${element.tagName} ${element.getAttribute("aria-label") ?? ""} ${(element.textContent ?? "").trim().slice(0, 40)}`;
  });
  throw new Error(
    `Could not reach ${await target.evaluate((element) => element.outerHTML.slice(0, 120))} within ${max} Tab presses. Active: ${active}`,
  );
}

async function loadSeed(
  request: import("@playwright/test").APIRequestContext,
  key: "quick-change" | "standard-change" | "major-implementation",
): Promise<{ id: string; title: string }> {
  const response = await request.post(`/api/examples/${key}/load`);
  expect(response.status()).toBe(201);
  return (await response.json()) as { id: string; title: string };
}

test.beforeEach(() => {
  resetE2eDatabase();
});

test.describe("Keyboard-only core workflows", () => {
  test("loads a Seed Example from the dashboard menu and opens the Task using only the keyboard", async ({
    page,
  }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1, name: "Tasks" })).toBeVisible();

    // Tab from the top of the page to the Load example trigger.
    const loadTrigger = page.getByRole("button", { name: "Load example" });
    await tabUntil(page, loadTrigger, { max: 8 });
    await page.keyboard.press("Enter");
    const menu = page.getByRole("menu", { name: "Load example" });
    await expect(menu).toBeVisible();
    const items = menu.getByRole("menuitem");
    await expect(items.nth(0)).toBeFocused();

    // Arrow keys move through the Seed Examples; Enter loads Standard Change.
    await page.keyboard.press("ArrowDown");
    await expect(items.nth(1)).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/tasks\/[0-9a-f-]+$/i);
    await expect(page.getByRole("heading", { level: 1, name: STANDARD_TITLE })).toBeVisible();
    await expect(page.getByRole("group", { name: "Task status" })).toContainText("Revision 1 · Generated");

    // Return to the dashboard through the keyboard-reachable Back link.
    const backLink = page.getByRole("link", { name: /Back to dashboard/i });
    await tabUntil(page, backLink, { max: 10 });
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/$/);
    const taskLink = page.getByRole("link", { name: new RegExp(STANDARD_TITLE) });
    await expect(taskLink).toBeVisible();

    // Open the Task from the dashboard Task list with Tab + Enter.
    await tabUntil(page, taskLink, { max: 12 });
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/tasks\/[0-9a-f-]+$/i);
    await expect(page.getByRole("heading", { level: 1, name: STANDARD_TITLE })).toBeVisible();
    await expect(page.getByRole("heading", { level: 1, name: "Task Brief" })).toBeVisible();
  });

  test("opens Settings from the header and saves an OpenCode model using only the keyboard", async ({
    page,
  }) => {
    await page.goto("/");
    const settingsLink = page.getByRole("link", { name: "Settings" });
    await tabUntil(page, settingsLink, { max: 8 });
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/settings$/);
    await expect(page.getByRole("heading", { level: 1, name: "Settings" })).toBeVisible();
    await expect(page.getByRole("heading", { level: 2, name: "AI status" })).toBeVisible();

    const manualRadio = page.getByRole("radio", { name: /OpenAI-compatible endpoint/ });
    await tabUntil(page, manualRadio, { max: 20 });
    await expect(manualRadio).toBeChecked();
    await page.keyboard.press("ArrowUp");
    await expect(page.getByRole("radio", { name: /OpenCode \(local login\)/ })).toBeChecked();
    await page.keyboard.press("Tab");
    const model = page.getByLabel("Model", { exact: true });
    await expect(model).toBeFocused();
    await page.keyboard.type("kimi-k3");
    const save = page.getByRole("button", { name: "Save settings" });
    await tabUntil(page, save, { max: 8 });
    await page.keyboard.press("Enter");
    await expect(page.getByRole("status").filter({ hasText: "AI settings saved." })).toBeVisible();
    await expect(page.locator('header [aria-label="AI available: kimi-k3"]')).toBeVisible();
  });

  test("completes the full New Task wizard by keyboard, including affected systems, scoring radios, override, review, and creation", async ({
    page,
    request,
  }) => {
    test.setTimeout(60_000);
    await page.goto("/tasks/new");
    await expect(page.getByRole("heading", { level: 1, name: "New Task" })).toBeVisible();

    // Step 1: submitting an empty step by keyboard announces the error and moves
    // focus to the first highlighted field (Title).
    const title = page.getByLabel("Title", { exact: true });
    const continueToRightSize = page.getByRole("button", { name: "Continue to Right-size" });
    await tabUntil(page, continueToRightSize, { max: 12 });
    await page.keyboard.press("Enter");
    await expect(
      page.getByRole("alert").filter({ hasText: "Check the highlighted fields" }),
    ).toBeVisible();
    await expect(title).toBeFocused();
    await expect(title).toHaveAttribute("aria-invalid", "true");
    await page.keyboard.type("Keyboard checkout confirmation Task");
    await page.keyboard.press("Tab");
    await expect(page.getByLabel("Raw Request", { exact: true })).toBeFocused();
    await page.keyboard.type("Add a delivery window to the confirmation email.");
    await page.keyboard.press("Tab");
    await page.keyboard.type("Customers see a delivery window.");
    await page.keyboard.press("Tab");
    await page.keyboard.type("Retail Operations");
    await page.keyboard.press("Tab");
    const systemInput = page.getByLabel("Add a system or team");
    await expect(systemInput).toBeFocused();
    await page.keyboard.type("Checkout API");
    await page.keyboard.press("Enter");
    await page.keyboard.type("Payments Team");
    await page.keyboard.press("Enter");
    await expect(page.getByRole("button", { name: /^Remove / })).toHaveCount(2);
    await expect(systemInput).toBeFocused();
    // Shift+Tab reaches the Remove button of the last entry; Enter removes it and
    // returns focus to the entry input.
    await page.keyboard.press("Shift+Tab");
    await expect(page.getByRole("button", { name: "Remove Payments Team" })).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("button", { name: /^Remove / })).toHaveCount(1);
    await expect(systemInput).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(page.getByLabel("Known Constraints", { exact: true })).toBeFocused();
    await page.keyboard.type("Must ship this quarter.");
    await page.keyboard.press("Tab");
    await expect(page.getByRole("link", { name: "Cancel", exact: true })).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(page.getByRole("button", { name: "Continue to Right-size" })).toBeFocused();
    await page.keyboard.press("Enter");

    // Step 2: the heading receives focus; rate all seven Scoring Factors with Tab + ArrowDown.
    await expect(page.getByRole("heading", { level: 2, name: "Right-size" })).toBeFocused();
    for (const key of FACTORS) {
      await page.keyboard.press("Tab");
      const focusedInput = await page.evaluate(() => {
        const active = document.activeElement as HTMLInputElement | null;
        return { name: active?.name ?? "", value: active?.value ?? "" };
      });
      expect(focusedInput, `first Tab stop for ${key}`).toEqual({ name: key, value: "0" });
      await page.keyboard.press("ArrowDown");
      const checkedValue = await page.locator(`input[name="${key}"]:checked`).inputValue();
      expect(checkedValue, `ArrowDown selects rating 1 for ${key}`).toBe("1");
    }
    const summary = page.getByRole("region", { name: "Right-sizing summary" });
    await expect(summary).toContainText("7 / 21");
    await expect(summary).toContainText("Tier Recommendation: Standard Change");

    // Enable Tier Override with the keyboard and choose Quick Change.
    await page.keyboard.press("Tab");
    await expect(page.getByRole("radio", { name: "Keep Tier Recommendation" })).toBeFocused();
    await page.keyboard.press("ArrowDown");
    await expect(
      page.getByRole("radio", { name: "Override Tier Recommendation" }),
    ).toBeChecked();
    await page.keyboard.press("Tab");
    const overrideTier = page.getByLabel("Override Tier", { exact: true });
    await expect(overrideTier).toBeFocused();
    await page.keyboard.press("ArrowDown");
    await expect(overrideTier).toHaveValue("quick-change");
    await page.keyboard.press("Tab");
    const justification = page.getByLabel("Justification", { exact: true });
    await expect(justification).toBeFocused();
    await page.keyboard.type("Local reversible copy change.");
    await expect(summary).toContainText("Quick Change");
    await page.keyboard.press("Tab");
    await expect(page.getByRole("button", { name: "Back to Intake" })).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(page.getByRole("button", { name: "Continue to Review" })).toBeFocused();
    await page.keyboard.press("Enter");

    // Step 3: Review heading focused, then Back and Create are reachable in order.
    await expect(page.getByRole("heading", { level: 2, name: "Review & generate" })).toBeFocused();
    await expect(
      page.getByRole("region", { name: "Artifact Catalog preview" }),
    ).toContainText("8 Artifacts");
    await page.keyboard.press("Tab");
    await expect(page.getByRole("button", { name: "Back to Right-size" })).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(page.getByRole("button", { name: "Create Task" })).toBeFocused();
    await page.keyboard.press("Enter");

    // Land on the populated Task Workspace.
    await expect(page).toHaveURL(/\/tasks\/[0-9a-f-]+$/i);
    await expect(
      page.getByRole("heading", { level: 1, name: "Keyboard checkout confirmation Task" }),
    ).toBeVisible();
    const status = page.getByRole("group", { name: "Task status" });
    await expect(status).toContainText("Quick Change");
    await expect(status).toContainText("Tier Override");
    await expect(status).toContainText("Revision 1 · Generated");

    const tasks = (await (await request.get("/api/tasks")).json()) as Array<{
      id: string;
      title: string;
    }>;
    const created = tasks.find((task) => task.title === "Keyboard checkout confirmation Task");
    expect(created).toBeTruthy();
    const detail = await (await request.get(`/api/tasks/${created!.id}`)).json();
    expect(detail.affectedSystems).toEqual(["Checkout API"]);
    expect(detail.tierOverride).toMatchObject({ tier: "quick-change" });
    expect(detail.latestRevision.artifacts).toHaveLength(8);
  });

  test("completes workspace review, view switching, Copy, export, editing save/discard, dialogs, and Restore by keyboard", async ({
    page,
    request,
  }) => {
    test.setTimeout(120_000);
    const context = page.context();
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    const quick = await loadSeed(request, "quick-change");
    await page.goto(`/tasks/${quick.id}`);
    await expect(page.getByRole("heading", { level: 1, name: QUICK_TITLE })).toBeVisible();
    const pane = page.getByRole("region", { name: /^Artifact: / });
    const artifactNav = page.getByRole("navigation", { name: "Artifact navigator" });

    // Copy Markdown with the keyboard; the global live region is the single announcement.
    const copyButton = pane.getByRole("button", { name: "Copy Markdown" });
    await tabUntil(page, copyButton, { max: 60 });
    await page.keyboard.press("Enter");
    const copiedNote = pane.getByRole("note").filter({ hasText: "Copied Markdown" });
    await expect(copiedNote).toBeVisible();
    await expect(copiedNote).not.toHaveAttribute("aria-live");
    await expect(await liveAnnouncement(page)).toContainText("Copied Markdown");
    expect(await page.evaluate(() => navigator.clipboard.readText())).toContain("# Task Brief");

    // View switching with arrow keys. Tabs precede the navigator and pane, so Shift+Tab back to the tablist.
    const outputPackTab = page.getByRole("tab", { name: "Output Pack" });
    await tabUntil(page, outputPackTab, { shift: true, max: 20 });
    await expect(outputPackTab).toHaveAttribute("aria-selected", "true");
    await page.keyboard.press("ArrowLeft");
    const overviewTab = page.getByRole("tab", { name: "Overview" });
    await expect(overviewTab).toHaveAttribute("aria-selected", "true");
    await expect(overviewTab).toBeFocused();
    await expect(page.getByRole("region", { name: "Task details" })).toBeVisible();
    await page.keyboard.press("ArrowRight");
    await expect(outputPackTab).toHaveAttribute("aria-selected", "true");
    await expect(outputPackTab).toBeFocused();
    await expect(pane).toBeVisible();

    // Export via the menu using Arrow keys and Enter.
    const exportTrigger = page.getByRole("button", { name: "Export", exact: true });
    await tabUntil(page, exportTrigger, { shift: true, max: 8 });
    await page.keyboard.press("Enter");
    const exportMenu = page.getByRole("menu", { name: "Export latest Revision" });
    await expect(exportMenu).toBeVisible();
    await expect(exportMenu.getByRole("menuitem").nth(0)).toBeFocused();
    await page.keyboard.press("ArrowDown");
    await expect(exportMenu.getByRole("menuitem").nth(1)).toBeFocused();
    const downloadPromise = page.waitForEvent("download");
    await page.keyboard.press("Enter");
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toBe(
      "add-delivery-window-to-click-and-collect-confirm-quick-change-r1.md",
    );
    await expect(
      page.getByRole("status").filter({ hasText: "Started combined Markdown download" }),
    ).toBeVisible();
    await expect(exportTrigger).toBeFocused();

    // Edit, type, save: textarea receives focus; Save is reached with Shift+Tab; focus returns to Edit.
    const editButton = pane.getByRole("button", { name: "Edit", exact: true });
    await tabUntil(page, editButton, { max: 20 });
    await page.keyboard.press("Enter");
    const textarea = pane.getByLabel("Markdown");
    await expect(textarea).toBeFocused();
    await page.keyboard.press("Control+A");
    const savedDraft = "# Keyboard Brief\n\nSaved without a mouse.\n\n- [x] Keyboard checked";
    await page.keyboard.type(savedDraft);
    await expect(pane.getByRole("region", { name: "Live preview" }).getByRole("heading", { level: 1, name: "Keyboard Brief" })).toBeVisible();
    await page.keyboard.press("Shift+Tab");
    await expect(copyButton).toBeFocused();
    await page.keyboard.press("Shift+Tab");
    const saveButton = pane.getByRole("button", { name: "Save changes" });
    await expect(saveButton).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page.getByText("Revision 2 · Edited").first()).toBeVisible();
    const savedNote = pane.getByRole("note").filter({ hasText: "Artifact saved as Revision 2" });
    await expect(savedNote).toBeVisible();
    await expect(savedNote).not.toHaveAttribute("aria-live");
    await expect(await liveAnnouncement(page)).toHaveText("Artifact edit saved as Revision 2.");
    await expect(editButton).toBeFocused();
    await expect(pane.getByRole("heading", { level: 1, name: "Keyboard Brief" })).toBeVisible();

    // Edit then Discard with the keyboard.
    await page.keyboard.press("Enter");
    await expect(textarea).toBeFocused();
    await page.keyboard.type("\n\nTemporary line to discard.");
    await page.keyboard.press("Shift+Tab"); // Copy Markdown
    await page.keyboard.press("Shift+Tab"); // Save changes
    await page.keyboard.press("Shift+Tab"); // Discard
    const discardButton = pane.getByRole("button", { name: "Discard", exact: true });
    await expect(discardButton).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(pane.getByLabel("Markdown")).toHaveCount(0);
    await expect(editButton).toBeFocused();
    await expect(await liveAnnouncement(page)).toContainText("Discarded unsaved changes");
    await expect(pane.getByRole("heading", { level: 1, name: "Keyboard Brief" })).toBeVisible();

    // Dirty guard: switching Artifacts opens the discard dialog, whose focus is trapped; Escape returns focus to the trigger.
    await page.keyboard.press("Enter");
    await expect(textarea).toBeFocused();
    await page.keyboard.type("\n\nUnsaved keyboard draft.");
    const sizingNav = artifactNav.getByRole("button", { name: /Sizing Rationale/ });
    await tabUntil(page, sizingNav, { shift: true, max: 16 });
    await page.keyboard.press("Enter");
    const discardDialog = page.getByRole("dialog", { name: "Discard unsaved changes?" });
    await expect(discardDialog).toBeVisible();
    const keepEditing = discardDialog.getByRole("button", { name: "Keep editing" });
    const confirmDiscard = discardDialog.getByRole("button", { name: "Discard changes" });
    await expect(keepEditing).toBeFocused();
    await page.keyboard.press("Shift+Tab");
    await expect(confirmDiscard).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(keepEditing).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(confirmDiscard).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(discardDialog).toHaveCount(0);
    await expect(sizingNav).toBeFocused();
    await expect(textarea).toHaveValue(/Unsaved keyboard draft\./);
    await page.keyboard.press("Enter");
    await expect(discardDialog).toBeVisible();
    await expect(keepEditing).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(confirmDiscard).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(discardDialog).toHaveCount(0);
    await expect(sizingNav).toBeFocused();
    await expect(pane.getByRole("heading", { level: 1, name: "Sizing Rationale" })).toBeVisible();
    await expect(pane.getByLabel("Markdown")).toHaveCount(0);
    await expect(page.getByText("Revision 2 · Edited").first()).toBeVisible();

    // Change tier dialog: opened with Enter, focus starts on the Tier select, Tab/Shift+Tab stay inside, Escape returns focus.
    const changeTierTrigger = page.getByRole("button", { name: "Change tier" });
    // From the focused Sizing Rationale navigator button, Shift+Tab reaches the
    // selected Output Pack tab; ArrowLeft moves to Overview and selects it.
    await tabUntil(page, outputPackTab, { shift: true, max: 8 });
    await page.keyboard.press("ArrowLeft");
    await expect(overviewTab).toHaveAttribute("aria-selected", "true");
    await expect(overviewTab).toBeFocused();
    await tabUntil(page, changeTierTrigger, { max: 30 });
    await page.keyboard.press("Enter");
    let dialog = page.getByRole("dialog", { name: "Change tier" });
    await expect(dialog).toBeVisible();
    const tierSelect = dialog.getByLabel("Tier", { exact: true });
    await expect(tierSelect).toBeFocused();
    await page.keyboard.press("Shift+Tab");
    await expect(dialog.getByRole("button", { name: "Close" })).toBeFocused();
    await page.keyboard.press("Shift+Tab");
    await expect(dialog.getByRole("button", { name: "Save tier" })).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(dialog.getByRole("button", { name: "Close" })).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(tierSelect).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(changeTierTrigger).toBeFocused();

    // Regenerate dialog: focus starts on Cancel, Tab cycles inside, Escape returns focus to Regenerate.
    const regenerateTrigger = page.getByRole("button", { name: "Regenerate", exact: true });
    await tabUntil(page, regenerateTrigger, { shift: true, max: 10 });
    await page.keyboard.press("Enter");
    dialog = page.getByRole("dialog", { name: /Regenerate Revision 3/ });
    await expect(dialog).toBeVisible();
    const regenerateCancel = dialog.getByRole("button", { name: "Cancel", exact: true });
    const regenerateConfirm = dialog.getByRole("button", { name: "Regenerate Revision 3" });
    await expect(regenerateCancel).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(regenerateConfirm).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(dialog.getByRole("button", { name: "Close" })).toBeFocused();
    await page.keyboard.press("Shift+Tab");
    await expect(regenerateConfirm).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(regenerateTrigger).toBeFocused();

    // Move to the Revisions view with the keyboard: Tab reaches the selected
    // Overview tab, and two ArrowRight presses pass through Output Pack to Revisions.
    await tabUntil(page, overviewTab, { max: 8 });
    await page.keyboard.press("ArrowRight");
    await expect(page.getByRole("tab", { name: "Output Pack" })).toBeFocused();
    await page.keyboard.press("ArrowRight");
    const revisionsTab = page.getByRole("tab", { name: "Revisions" });
    await expect(revisionsTab).toBeFocused();
    await expect(revisionsTab).toHaveAttribute("aria-selected", "true");
    await expect(page.getByRole("heading", { level: 2, name: "Revisions" })).toBeVisible();

    // Restore dialog: focus trap, Escape returns to trigger, and confirm creates Revision 3.
    const restoreTrigger = page.getByRole("button", { name: "Restore Revision 1" });
    await tabUntil(page, restoreTrigger, { max: 10 });
    await page.keyboard.press("Enter");
    dialog = page.getByRole("dialog", { name: /Restore Revision 1/ });
    await expect(dialog).toBeVisible();
    const restoreCancel = dialog.getByRole("button", { name: "Cancel", exact: true });
    const restoreConfirm = dialog.getByRole("button", { name: "Restore Revision 1" });
    await expect(restoreCancel).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(restoreConfirm).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(dialog.getByRole("button", { name: "Close" })).toBeFocused();
    await page.keyboard.press("Shift+Tab");
    await expect(restoreConfirm).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(restoreTrigger).toBeFocused();

    // View an earlier Revision read-only: focus moves to the read-only banner, and Back to current restores focus.
    await page.keyboard.press("Shift+Tab");
    const viewRevisionOne = page.getByRole("button", { name: "View Revision 1" });
    await expect(viewRevisionOne).toBeFocused();
    await page.keyboard.press("Enter");
    const readOnlyBanner = page.getByRole("region", { name: "Read-only Revision" });
    await expect(readOnlyBanner).toBeVisible();
    await expect(readOnlyBanner).toBeFocused();
    await expect(await liveAnnouncement(page)).toContainText("Viewing Revision 1 read-only");
    await page.keyboard.press("Tab");
    await expect(readOnlyBanner.getByRole("button", { name: "Restore" })).toBeFocused();
    await page.keyboard.press("Tab");
    const backToCurrent = readOnlyBanner.getByRole("button", { name: "Back to current" });
    await expect(backToCurrent).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(readOnlyBanner).toHaveCount(0);
    await expect(await liveAnnouncement(page)).toContainText("Returned to the current Revision");
    await expect(editButton).toBeFocused();

    // Return to Revisions via the keyboard and confirm Restore with Enter.
    const outputPackTab2 = page.getByRole("tab", { name: "Output Pack" });
    await tabUntil(page, outputPackTab2, { shift: true, max: 16 });
    await page.keyboard.press("ArrowRight");
    await expect(revisionsTab).toBeFocused();
    await expect(revisionsTab).toHaveAttribute("aria-selected", "true");
    const restoreTrigger2 = page.getByRole("button", { name: "Restore Revision 1" });
    await tabUntil(page, restoreTrigger2, { max: 10 });
    await page.keyboard.press("Enter");
    dialog = page.getByRole("dialog", { name: /Restore Revision 1/ });
    await expect(dialog).toBeVisible();
    await expect(restoreCancel).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(restoreConfirm).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(dialog).toHaveCount(0);
    await expect(page.getByText("Revision 3 · Restored").first()).toBeVisible();
    await expect(await liveAnnouncement(page)).toHaveText("Revision 1 restored as Revision 3.");
    // Earlier Revisions remain listed and the latest Revision cannot be restored.
    await expect(page.getByRole("button", { name: "View Revision 2" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Restore Revision 3" })).toBeDisabled();
  });
});
