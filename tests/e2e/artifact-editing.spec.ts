import { expect, test } from "@playwright/test";

import { resetE2eDatabase } from "./support/database";
import {
  artifactNavigator,
  discardButton,
  discardDialog,
  editButton,
  editor,
  escapeRegExp,
  liveAnnouncement,
  livePreview,
  loadSeedFromMenu,
  pane,
  saveButton,
  taskIdFromUrl,
  taskStatus,
} from "./support/workspace";

const QUICK_TITLE = "Add delivery-window to click-and-collect confirmation email";
const STANDARD_TITLE = "Expose real-time stock availability to partner marketplace API";

test.beforeEach(() => {
  resetE2eDatabase();
});

test.describe("Artifact editing with live preview", () => {
  test("edits an Artifact with live preview, saves a new edited Revision, and updates the workspace, Audit Trail, and API", async ({
    page,
    request,
  }) => {
    await loadSeedFromMenu(page, QUICK_TITLE);
    const taskId = taskIdFromUrl(page);
    const initial = await (await request.get(`/api/tasks/${taskId}`)).json();

    await expect(taskStatus(page)).toContainText("Revision 1 · Generated");
    await expect(pane(page).getByRole("heading", { level: 1, name: "Task Brief" })).toBeVisible();

    const edit = editButton(page);
    await expect(edit).toHaveAttribute("aria-pressed", "false");
    await edit.click();
    await expect(edit).toHaveAttribute("aria-pressed", "true");

    const textarea = editor(page);
    await expect(textarea).toBeVisible();
    await expect(textarea).toHaveValue(/# Task Brief/);
    const preview = livePreview(page);
    await expect(preview.getByRole("heading", { level: 1, name: "Task Brief" })).toBeVisible();

    // Desktop layout places the editor and live preview side by side.
    const textareaBox = await textarea.boundingBox();
    const previewBox = await preview.boundingBox();
    expect(textareaBox).not.toBeNull();
    expect(previewBox).not.toBeNull();
    if (textareaBox && previewBox) {
      expect(previewBox.x).toBeGreaterThanOrEqual(textareaBox.x + textareaBox.width - 1);
    }

    const newMarkdown = [
      "# Edited Task Brief",
      "",
      "## Architect Notes",
      "",
      "Delivery window confirmed by **operations**.",
      "",
      "- [ ] Confirm final copy",
    ].join("\n");
    const submittedDraft = `  \n${newMarkdown}\n  `;
    await textarea.fill(submittedDraft);

    // The live preview updates while typing, before anything is saved.
    await expect(preview.getByRole("heading", { level: 1, name: "Edited Task Brief" })).toBeVisible();
    await expect(preview.getByText("Delivery window confirmed by", { exact: false })).toBeVisible();
    await expect(preview.getByRole("checkbox")).toBeVisible();
    await expect(taskStatus(page)).toContainText("Revision 1 · Generated");

    // Delay the real save once so the saving state is observable.
    let delayed = false;
    const editRequests: string[] = [];
    await page.route("**/api/tasks/*/artifacts/*/edit", async (route) => {
      editRequests.push(route.request().postData() ?? "");
      if (!delayed) {
        delayed = true;
        await new Promise((resolve) => setTimeout(resolve, 300));
      }
      await route.continue();
    });
    await saveButton(page).click();
    const savingButton = pane(page).getByRole("button", { name: "Saving…" });
    await expect(savingButton).toBeVisible();
    await expect(savingButton).toBeDisabled();

    await expect(taskStatus(page)).toContainText("Revision 2 · Edited");
    await page.unroute("**/api/tasks/*/artifacts/*/edit");
    await expect(pane(page).getByText("Markdown · Revision 2")).toBeVisible();
    expect(delayed).toBe(true);
    expect(editRequests).toHaveLength(1);
    expect(JSON.parse(editRequests[0])).toEqual({ markdown: submittedDraft });

    // Save closes the editor, returns focus to Edit, shows saved feedback, announces via the live region, and renders saved content.
    await expect(editor(page)).toHaveCount(0);
    await expect(editButton(page)).toHaveAttribute("aria-pressed", "false");
    await expect(editButton(page)).toBeFocused();
    await expect(liveAnnouncement(page)).toHaveText("Artifact edit saved as Revision 2.");
    // The saved notice is a visible, non-live echo; the global live region above is the single announcement.
    const savedNotice = pane(page).getByRole("note");
    await expect(savedNotice).toContainText("Revision 2");
    await expect(savedNotice).not.toHaveAttribute("aria-live");
    await expect(
      pane(page).getByRole("heading", { level: 1, name: "Edited Task Brief" }),
    ).toBeVisible();
    await expect(pane(page).getByText("Delivery window confirmed by", { exact: false })).toBeVisible();

    // The server persisted the trimmed Markdown as an edited Revision copied from Revision 1.
    const saved = await (await request.get(`/api/tasks/${taskId}`)).json();
    expect(saved).toMatchObject({
      id: initial.id,
      latestRevisionNumber: 2,
      packTierMismatch: false,
      createdAt: initial.createdAt,
    });
    expect(saved.updatedAt).not.toBe(initial.updatedAt);
    expect(saved.latestRevision).toMatchObject({
      taskId: initial.id,
      number: 2,
      source: "edited",
      baseRevisionNumber: 1,
      packTier: initial.latestRevision.packTier,
      createdAt: saved.updatedAt,
      aiTailoring: initial.latestRevision.aiTailoring,
    });
    expect(saved.latestRevision.artifacts[0]).toEqual({
      ...initial.latestRevision.artifacts[0],
      markdown: newMarkdown,
    });
    expect(saved.latestRevision.artifacts.slice(1)).toEqual(
      initial.latestRevision.artifacts.slice(1),
    );
    expect(saved.revisions[0]).toMatchObject({
      number: 2,
      source: "edited",
      baseRevisionNumber: 1,
      createdAt: saved.updatedAt,
      aiTailoring: initial.latestRevision.aiTailoring,
    });
    expect(saved.revisions.slice(1)).toEqual(initial.revisions);
    expect(saved.auditTrail.slice(0, 2)).toEqual(initial.auditTrail);
    expect(saved.auditTrail).toHaveLength(3);
    expect(saved.auditTrail[2]).toMatchObject({
      taskId: initial.id,
      type: "artifact_edited",
      revisionNumber: 2,
      timestamp: saved.updatedAt,
      details: {
        artifactKey: "task-brief",
        baseRevisionNumber: 1,
        revisionNumber: 2,
      },
    });

    // The Audit Trail in Overview shows the Artifact edit.
    await page.getByRole("tab", { name: "Overview" }).click();
    const audit = page.getByRole("region", { name: "Audit Trail" });
    const events = audit.getByRole("list", { name: "Audit Trail timeline" }).getByRole("listitem");
    await expect(events).toHaveCount(3);
    const editEvent = events.nth(2);
    await expect(editEvent).toContainText("artifact_edited");
    await expect(editEvent).toContainText("Artifact edited");
    await expect(editEvent).toContainText("task-brief");
    await expect(editEvent).toContainText("Revision: 2 (from Revision 1)");

    // Switching Artifacts after a save is clean: no warning, and the saved content persists across reload.
    await page.getByRole("tab", { name: "Output Pack" }).click();
    await artifactNavigator(page).getByRole("button", { name: /Sizing Rationale/ }).click();
    await expect(discardDialog(page)).toHaveCount(0);
    await expect(pane(page).getByRole("heading", { level: 1, name: "Sizing Rationale" })).toBeVisible();
    await artifactNavigator(page).getByRole("button", { name: /Task Brief/ }).click();
    await expect(
      pane(page).getByRole("heading", { level: 1, name: "Edited Task Brief" }),
    ).toBeVisible();

    await page.reload();
    await expect(page.getByRole("heading", { level: 1, name: QUICK_TITLE })).toBeVisible();
    await expect(taskStatus(page)).toContainText("Revision 2 · Edited");
    await expect(
      pane(page).getByRole("heading", { level: 1, name: "Edited Task Brief" }),
    ).toBeVisible();
  });

  test("discards unsaved changes without creating a Revision or calling the edit endpoint", async ({
    page,
    request,
  }) => {
    await loadSeedFromMenu(page, QUICK_TITLE);
    const taskId = taskIdFromUrl(page);
    const initial = await (await request.get(`/api/tasks/${taskId}`)).json();
    let editRequests = 0;
    page.on("request", (req) => {
      if (req.method() === "POST" && req.url().includes("/edit")) {
        editRequests += 1;
      }
    });

    await editButton(page).click();
    const textarea = editor(page);
    await textarea.fill("# Scratch draft\n\nNot saved.");
    await expect(
      livePreview(page).getByRole("heading", { level: 1, name: "Scratch draft" }),
    ).toBeVisible();

    await discardButton(page).click();

    await expect(editor(page)).toHaveCount(0);
    await expect(editButton(page)).toHaveAttribute("aria-pressed", "false");
    await expect(pane(page).getByRole("heading", { level: 1, name: "Task Brief" })).toBeVisible();
    await expect(pane(page).getByText("Scratch draft")).toHaveCount(0);
    await expect(taskStatus(page)).toContainText("Revision 1 · Generated");
    expect(editRequests).toBe(0);

    const after = await (await request.get(`/api/tasks/${taskId}`)).json();
    expect(after).toEqual(initial);
    expect(after.revisions).toHaveLength(1);
    expect(after.auditTrail).toHaveLength(2);
  });

  test("shows inline validation and server errors while preserving the editor text, then saves cleanly on retry", async ({
    page,
    request,
  }) => {
    await loadSeedFromMenu(page, QUICK_TITLE);
    const taskId = taskIdFromUrl(page);

    await editButton(page).click();
    const textarea = editor(page);
    await textarea.fill("   \n\t  ");
    await expect(livePreview(page).getByText("Nothing to preview yet.")).toBeVisible();

    // The real server rejects whitespace-only Markdown with 400 field details.
    await saveButton(page).click();
    await expect(pane(page).getByText("Enter non-empty Markdown for the Artifact.")).toBeVisible();
    await expect(textarea).toHaveAttribute("aria-invalid", "true");
    await expect(textarea).toHaveValue("   \n\t  ");
    await expect(textarea).toBeFocused();
    await expect(editor(page)).toBeVisible();
    await expect(taskStatus(page)).toContainText("Revision 1 · Generated");
    expect((await (await request.get(`/api/tasks/${taskId}`)).json()).revisions).toHaveLength(1);

    // Typing clears the inline field error.
    const draft = "# Recovered Brief\n\nAttempted after a validation error.";
    await textarea.fill(draft);
    await expect(pane(page).getByText("Enter non-empty Markdown for the Artifact.")).toHaveCount(0);
    await expect(textarea).not.toHaveAttribute("aria-invalid", "true");

    // A general server failure shows an inline alert and keeps the editor text.
    await page.route("**/api/tasks/*/artifacts/*/edit", async (route) => {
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
    await saveButton(page).click();
    await expect(pane(page).getByRole("alert")).toContainText("An unexpected error occurred.");
    await expect(textarea).toBeVisible();
    await expect(textarea).toHaveValue(draft);
    await expect(textarea).toBeEditable();
    await expect(saveButton(page)).toBeEnabled();
    await expect(taskStatus(page)).toContainText("Revision 1 · Generated");
    await page.unroute("**/api/tasks/*/artifacts/*/edit");

    // Retrying against the real server saves the edit.
    await saveButton(page).click();
    await expect(taskStatus(page)).toContainText("Revision 2 · Edited");
    await expect(
      pane(page).getByRole("heading", { level: 1, name: "Recovered Brief" }),
    ).toBeVisible();
    await expect(livePreview(page)).toHaveCount(0);
    await expect(pane(page).getByRole("alert")).toHaveCount(0);
  });
});

test.describe("unsaved-change protection", () => {
  test("warns before switching Artifacts with unsaved changes; cancelling preserves text and confirming discards and switches", async ({
    page,
    request,
  }) => {
    await loadSeedFromMenu(page, QUICK_TITLE);
    const taskId = taskIdFromUrl(page);
    const navigator = artifactNavigator(page);
    const taskBriefButton = navigator.getByRole("button", { name: /Task Brief/ });
    const sizingButton = navigator.getByRole("button", { name: /Sizing Rationale/ });

    await editButton(page).click();
    const textarea = editor(page);
    const draft = "# Unsaved Task Brief\n\nKeep this draft while editing.";
    await textarea.fill(draft);
    await expect(
      livePreview(page).getByRole("heading", { level: 1, name: "Unsaved Task Brief" }),
    ).toBeVisible();

    await sizingButton.click();
    const dialog = discardDialog(page);
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText("Task Brief");
    await expect(dialog).toContainText("switching to “Sizing Rationale”");
    await expect(dialog.getByRole("button", { name: "Keep editing" })).toBeFocused();

    // Escape cancels: selection, editor, and unsaved text stay intact.
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(taskBriefButton).toHaveAttribute("aria-current", "true");
    await expect(sizingButton).not.toHaveAttribute("aria-current", "true");
    await expect(textarea).toBeVisible();
    await expect(textarea).toHaveValue(draft);
    await expect(
      livePreview(page).getByRole("heading", { level: 1, name: "Unsaved Task Brief" }),
    ).toBeVisible();
    await expect(taskStatus(page)).toContainText("Revision 1 · Generated");
    await expect(sizingButton).toBeFocused();

    // The Keep editing button also cancels and preserves the draft.
    await sizingButton.click();
    await expect(dialog).toBeVisible();
    await dialog.getByRole("button", { name: "Keep editing" }).click();
    await expect(dialog).toHaveCount(0);
    await expect(textarea).toHaveValue(draft);
    await expect(sizingButton).toBeFocused();

    // Confirming discards the draft, switches Artifact, and creates no Revision.
    await sizingButton.click();
    await expect(dialog).toBeVisible();
    await dialog.getByRole("button", { name: "Discard changes" }).click();
    await expect(dialog).toHaveCount(0);
    await expect(sizingButton).toHaveAttribute("aria-current", "true");
    await expect(
      pane(page).getByRole("heading", { level: 1, name: "Sizing Rationale" }),
    ).toBeVisible();
    await expect(editor(page)).toHaveCount(0);
    await expect(pane(page).getByText("Unsaved Task Brief")).toHaveCount(0);
    await expect(taskStatus(page)).toContainText("Revision 1 · Generated");

    // Returning to the original Artifact shows displayed Revision content with no warning.
    await taskBriefButton.click();
    await expect(discardDialog(page)).toHaveCount(0);
    await expect(pane(page).getByRole("heading", { level: 1, name: "Task Brief" })).toBeVisible();
    await expect(pane(page).getByText("Keep this draft while editing.")).toHaveCount(0);

    const detail = await (await request.get(`/api/tasks/${taskId}`)).json();
    expect(detail.revisions).toHaveLength(1);
    expect(detail.latestRevisionNumber).toBe(1);
    expect(detail.auditTrail).toHaveLength(2);
  });

  test("warns before switching views with unsaved changes, keeps text on cancel, guards page leave, and stays quiet when clean", async ({
    page,
    request,
  }) => {
    await loadSeedFromMenu(page, QUICK_TITLE);
    const taskId = taskIdFromUrl(page);
    const initial = await (await request.get(`/api/tasks/${taskId}`)).json();
    const originalBrief: string = initial.latestRevision.artifacts[0].markdown;

    const beforeUnloadPrevented = () =>
      page.evaluate(() => {
        const event = new Event("beforeunload", { cancelable: true });
        window.dispatchEvent(event);
        return event.defaultPrevented;
      });

    await editButton(page).click();
    const textarea = editor(page);
    const draft = "# Draft before view switch\n\nStill working.";
    await textarea.fill(draft);
    expect(await beforeUnloadPrevented()).toBe(true);

    const overviewTab = page.getByRole("tab", { name: "Overview" });
    await overviewTab.click();
    const dialog = discardDialog(page);
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText("switching to the Overview view");
    await expect(dialog.getByRole("button", { name: "Keep editing" })).toBeFocused();

    await dialog.getByRole("button", { name: "Keep editing" }).click();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByRole("tab", { name: "Output Pack" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await expect(textarea).toBeVisible();
    await expect(textarea).toHaveValue(draft);
    await expect(
      livePreview(page).getByRole("heading", { level: 1, name: "Draft before view switch" }),
    ).toBeVisible();
    expect(await beforeUnloadPrevented()).toBe(true);

    // Confirming switches views, discards the client-only draft, and releases the page-leave guard.
    await overviewTab.click();
    await expect(dialog).toBeVisible();
    await dialog.getByRole("button", { name: "Discard changes" }).click();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByRole("tab", { name: "Overview" })).toHaveAttribute("aria-selected", "true");
    await expect(page.getByRole("region", { name: "Task details" })).toBeVisible();
    expect(await beforeUnloadPrevented()).toBe(false);

    await page.getByRole("tab", { name: "Output Pack" }).click();
    await expect(editor(page)).toHaveCount(0);
    await expect(pane(page).getByRole("heading", { level: 1, name: "Task Brief" })).toBeVisible();
    await expect(taskStatus(page)).toContainText("Revision 1 · Generated");

    // Clean state: switching Artifacts and views never warns.
    await artifactNavigator(page).getByRole("button", { name: /Sizing Rationale/ }).click();
    await expect(discardDialog(page)).toHaveCount(0);
    await expect(
      pane(page).getByRole("heading", { level: 1, name: "Sizing Rationale" }),
    ).toBeVisible();
    await page.getByRole("tab", { name: "Overview" }).click();
    await expect(discardDialog(page)).toHaveCount(0);
    await expect(page.getByRole("region", { name: "Task details" })).toBeVisible();
    await page.getByRole("tab", { name: "Output Pack" }).click();
    await artifactNavigator(page).getByRole("button", { name: /Task Brief/ }).click();

    // A draft that has been edited back to the displayed Revision content is clean again.
    await editButton(page).click();
    await textarea.fill("# Temporary change");
    expect(await beforeUnloadPrevented()).toBe(true);
    await textarea.fill(originalBrief);
    expect(await beforeUnloadPrevented()).toBe(false);
    await page.getByRole("tab", { name: "Overview" }).click();
    await expect(discardDialog(page)).toHaveCount(0);
    await expect(page.getByRole("region", { name: "Task details" })).toBeVisible();

    const detail = await (await request.get(`/api/tasks/${taskId}`)).json();
    expect(detail.revisions).toHaveLength(1);
    expect(detail.auditTrail).toHaveLength(2);
  });

  test("guards browser Back history navigation with unsaved changes, preserves the draft on cancel, and discards on confirm", async ({
    page,
    request,
  }) => {
    await loadSeedFromMenu(page, QUICK_TITLE);
    const taskId = taskIdFromUrl(page);

    await editButton(page).click();
    const textarea = editor(page);
    const draft = "# History draft\n\nDo not lose me on browser Back.";
    await textarea.fill(draft);
    await expect(
      livePreview(page).getByRole("heading", { level: 1, name: "History draft" }),
    ).toBeVisible();

    // Back is cancelled while the discard dialog is open; the draft stays intact.
    const firstBack = page.goBack({ timeout: 1000 }).catch(() => null);
    const dialog = discardDialog(page);
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText("going back");
    await expect(dialog.getByRole("button", { name: "Keep editing" })).toBeFocused();
    await expect(page).toHaveURL(new RegExp(`/tasks/${taskId}$`));
    await expect(textarea).toHaveValue(draft);
    expect(
      await page.evaluate(() => {
        const event = new Event("beforeunload", { cancelable: true });
        window.dispatchEvent(event);
        return event.defaultPrevented;
      }),
    ).toBe(true);

    await dialog.getByRole("button", { name: "Keep editing" }).click();
    await firstBack;
    await expect(dialog).toHaveCount(0);
    await expect(page).toHaveURL(new RegExp(`/tasks/${taskId}$`));
    await expect(textarea).toHaveValue(draft);
    await expect(
      livePreview(page).getByRole("heading", { level: 1, name: "History draft" }),
    ).toBeVisible();

    // History remains sane after cancel: a second Back asks again and Discard leaves.
    const secondBack = page.goBack({ timeout: 1000 }).catch(() => null);
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText("going back");
    await dialog.getByRole("button", { name: "Discard changes" }).click();
    await secondBack;
    await expect(dialog).toHaveCount(0);
    await expect(page).toHaveURL(/\/$/);
    await expect(
      page.getByRole("link", { name: new RegExp(escapeRegExp(QUICK_TITLE)) }),
    ).toBeVisible();

    const detail = await (await request.get(`/api/tasks/${taskId}`)).json();
    expect(detail.revisions).toHaveLength(1);
    expect(detail.latestRevisionNumber).toBe(1);
  });

  test("guards browser Back with unsaved changes when the Navigation API is unavailable", async ({
    page,
  }) => {
    await page.addInitScript(() => {
      Object.defineProperty(window, "navigation", { value: undefined, configurable: true });
    });
    await loadSeedFromMenu(page, QUICK_TITLE);
    const taskId = taskIdFromUrl(page);
    expect(
      await page.evaluate(
        () => typeof (window as unknown as { navigation?: unknown }).navigation,
      ),
    ).toBe("undefined");

    await editButton(page).click();
    const textarea = editor(page);
    const draft = "# Fallback draft\n\nKeep me through history fallback.";
    await textarea.fill(draft);

    const dialog = discardDialog(page);
    await page.evaluate(() => window.history.back());
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole("button", { name: "Keep editing" })).toBeFocused();
    await dialog.getByRole("button", { name: "Keep editing" }).click();
    await expect(dialog).toHaveCount(0);
    await expect(page).toHaveURL(new RegExp(`/tasks/${taskId}$`));
    await expect(textarea).toHaveValue(draft);

    await page.evaluate(() => window.history.back());
    await expect(dialog).toBeVisible();
    await dialog.getByRole("button", { name: "Discard changes" }).click();
    await expect(dialog).toHaveCount(0);
    await expect(page).toHaveURL(/\/$/);
    await expect(
      page.getByRole("link", { name: new RegExp(escapeRegExp(QUICK_TITLE)) }),
    ).toBeVisible();
  });

  test("allows clean browser Back and Forward without warning and guards Forward while editing", async ({
    page,
  }) => {
    await loadSeedFromMenu(page, QUICK_TITLE);
    const taskId = taskIdFromUrl(page);
    const taskHeading = page.getByRole("heading", { level: 1, name: QUICK_TITLE });
    const dialog = discardDialog(page);

    // Clean Back and Forward traverse history without any dialog.
    await page.goBack();
    await expect(page).toHaveURL(/\/$/);
    await expect(
      page.getByRole("link", { name: new RegExp(escapeRegExp(QUICK_TITLE)) }),
    ).toBeVisible();
    await expect(dialog).toHaveCount(0);
    await page.goForward();
    await expect(page).toHaveURL(new RegExp(`/tasks/${taskId}$`));
    await expect(taskHeading).toBeVisible();
    await expect(dialog).toHaveCount(0);

    // Create a forward history entry (Back to dashboard via the app link), then
    // return to the Task with clean browser Back so Forward targets the dashboard.
    await page.getByRole("link", { name: /Back to dashboard/i }).click();
    await expect(page).toHaveURL(/\/$/);
    await page.goBack();
    await expect(page).toHaveURL(new RegExp(`/tasks/${taskId}$`));
    await expect(taskHeading).toBeVisible();
    await expect(dialog).toHaveCount(0);

    await editButton(page).click();
    const textarea = editor(page);
    const draft = "# Forward draft\n\nKeep me while moving forward.";
    await textarea.fill(draft);

    const firstForward = page.goForward({ timeout: 1000 }).catch(() => null);
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText("going forward");
    await expect(dialog.getByRole("button", { name: "Keep editing" })).toBeFocused();
    await expect(page).toHaveURL(new RegExp(`/tasks/${taskId}$`));
    await dialog.getByRole("button", { name: "Keep editing" }).click();
    await firstForward;
    await expect(dialog).toHaveCount(0);
    await expect(page).toHaveURL(new RegExp(`/tasks/${taskId}$`));
    await expect(textarea).toHaveValue(draft);

    const secondForward = page.goForward({ timeout: 1000 }).catch(() => null);
    await expect(dialog).toBeVisible();
    await dialog.getByRole("button", { name: "Discard changes" }).click();
    await secondForward;
    await expect(dialog).toHaveCount(0);
    await expect(page).toHaveURL(/\/$/);
    await expect(
      page.getByRole("link", { name: new RegExp(escapeRegExp(QUICK_TITLE)) }),
    ).toBeVisible();
  });

  test("warns before leaving for the dashboard with unsaved changes and preserves the editor on cancel", async ({
    page,
    request,
  }) => {
    await loadSeedFromMenu(page, QUICK_TITLE);
    const taskId = taskIdFromUrl(page);

    await editButton(page).click();
    const textarea = editor(page);
    const draft = "# Leaving draft\n\nDo not lose me.";
    await textarea.fill(draft);

    const backLink = page.getByRole("link", { name: /Back to dashboard/i });
    await backLink.click();
    const dialog = discardDialog(page);
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText("leaving for the dashboard");
    await expect(dialog).toContainText("does not create a Revision");

    await dialog.getByRole("button", { name: "Keep editing" }).click();
    await expect(dialog).toHaveCount(0);
    await expect(page).toHaveURL(new RegExp(`/tasks/${taskId}$`));
    await expect(textarea).toHaveValue(draft);
    await expect(
      livePreview(page).getByRole("heading", { level: 1, name: "Leaving draft" }),
    ).toBeVisible();

    await backLink.click();
    await expect(dialog).toBeVisible();
    await dialog.getByRole("button", { name: "Discard changes" }).click();
    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByRole("link", { name: new RegExp(escapeRegExp(QUICK_TITLE)) })).toBeVisible();

    const detail = await (await request.get(`/api/tasks/${taskId}`)).json();
    expect(detail.revisions).toHaveLength(1);
    expect(detail.latestRevisionNumber).toBe(1);
  });

  test("live preview renders Mermaid diagrams, shows a graceful error for broken diagram source, and the Edit toggle guards unsaved changes", async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    page.on("pageerror", (error) => pageErrors.push(error.message));

    await loadSeedFromMenu(page, STANDARD_TITLE);
    await artifactNavigator(page)
      .getByRole("button", { name: /As-Is \/ To-Be View/ })
      .click();
    const artifactPane = pane(page);
    await expect(
      artifactPane.getByRole("heading", { level: 1, name: "As-Is / To-Be View" }),
    ).toBeVisible();

    await editButton(page).click();
    const textarea = editor(page);
    await expect(textarea).toHaveValue(/# As-Is \/ To-Be View/);

    const preview = livePreview(page);
    const previewFigures = preview.locator("[data-mermaid-diagram]");
    await expect(previewFigures).toHaveCount(2);
    for (let index = 0; index < 2; index += 1) {
      const figure = previewFigures.nth(index);
      await expect(figure).toHaveAttribute("data-mermaid-status", "ready", { timeout: 20_000 });
      await expect(figure.locator("[data-mermaid-canvas] svg").first()).toBeVisible();
    }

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
      "Still editing while the diagram is broken.",
    ].join("\n");
    await textarea.fill(broken);

    const figure = preview.locator("[data-mermaid-diagram]");
    await expect(figure).toHaveCount(1);
    await expect(figure).toHaveAttribute("data-mermaid-status", "error", { timeout: 20_000 });
    await expect(figure.getByRole("alert")).toContainText(/could not be rendered/i);
    await expect(figure.locator("[data-mermaid-source]")).toContainText('A["Broken --> -->');
    await expect(textarea).toHaveValue(broken);

    // Closing the Edit toggle while dirty asks before discarding; Keep editing keeps the text.
    await editButton(page).click();
    const dialog = discardDialog(page);
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText("closing the editor");
    await dialog.getByRole("button", { name: "Keep editing" }).click();
    await expect(dialog).toHaveCount(0);
    await expect(textarea).toHaveValue(broken);
    await expect(livePreview(page)).toBeVisible();

    // Discard reverts to the displayed Revision content without creating a Revision.
    await discardButton(page).click();
    await expect(editor(page)).toHaveCount(0);
    await expect(taskStatus(page)).toContainText("Revision 1 · Generated");
    await expect(
      artifactPane.getByRole("heading", { level: 1, name: "As-Is / To-Be View" }),
    ).toBeVisible();
    await expect(artifactPane.locator("[data-mermaid-diagram]")).toHaveCount(2);
    expect(pageErrors).toEqual([]);
  });

  test("mobile viewport stacks the editor and preview and guards Artifact switching through the Artifact picker", async ({
    browser,
  }) => {
    const context = await browser.newContext({ viewport: { width: 375, height: 812 } });
    const page = await context.newPage();

    await loadSeedFromMenu(page, QUICK_TITLE);
    await editButton(page).click();
    const textarea = editor(page);
    const preview = livePreview(page);
    const draft = "# Mobile draft\n\nStacked below the editor.";
    await textarea.fill(draft);
    await expect(
      preview.getByRole("heading", { level: 1, name: "Mobile draft" }),
    ).toBeVisible();

    const textareaBox = await textarea.boundingBox();
    const previewBox = await preview.boundingBox();
    expect(textareaBox).not.toBeNull();
    expect(previewBox).not.toBeNull();
    if (textareaBox && previewBox) {
      expect(previewBox.y).toBeGreaterThanOrEqual(textareaBox.y + textareaBox.height - 1);
    }
    const fitsViewport = await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    );
    expect(fitsViewport).toBe(true);

    const picker = page.getByRole("button", { name: /Task Brief/ });
    await picker.click();
    const navigatorDialog = page.getByRole("dialog", { name: "Artifacts" });
    await expect(navigatorDialog).toBeVisible();
    await navigatorDialog.getByRole("button", { name: /Sizing Rationale/ }).click();

    const dialog = discardDialog(page);
    await expect(dialog).toBeVisible();
    await expect(navigatorDialog).toHaveCount(0);
    await dialog.getByRole("button", { name: "Keep editing" }).click();
    await expect(dialog).toHaveCount(0);
    await expect(textarea).toBeVisible();
    await expect(textarea).toHaveValue(draft);
    await expect(taskStatus(page)).toContainText("Revision 1 · Generated");

    await picker.click();
    await expect(navigatorDialog).toBeVisible();
    await navigatorDialog.getByRole("button", { name: /Sizing Rationale/ }).click();
    await expect(dialog).toBeVisible();
    await dialog.getByRole("button", { name: "Discard changes" }).click();
    await expect(dialog).toHaveCount(0);
    await expect(
      pane(page).getByRole("heading", { level: 1, name: "Sizing Rationale" }),
    ).toBeVisible();
    await expect(editor(page)).toHaveCount(0);
    await expect(taskStatus(page)).toContainText("Revision 1 · Generated");
    await context.close();
  });
});

test.describe("POST /api/tasks/:id/artifacts/:key/edit HTTP contract", () => {
  test("validates the body strictly, returns 404 for unknown Tasks and Artifact keys, and saves trimmed Markdown as a new edited Revision", async ({
    request,
  }) => {
    const loadResponse = await request.post("/api/examples/quick-change/load");
    expect(loadResponse.status()).toBe(201);
    const created = await loadResponse.json();
    const initialResponse = await request.get(`/api/tasks/${created.id}`);
    expect(initialResponse.status()).toBe(200);
    const initial = await initialResponse.json();

    const invalidCases: Array<{ name: string; data: unknown; fields: string[] }> = [
      { name: "empty body", data: {}, fields: ["markdown"] },
      { name: "empty markdown", data: { markdown: "" }, fields: ["markdown"] },
      { name: "whitespace-only markdown", data: { markdown: "  \n\t " }, fields: ["markdown"] },
      { name: "null markdown", data: { markdown: null }, fields: ["markdown"] },
      { name: "non-string markdown", data: { markdown: 42 }, fields: ["markdown"] },
      {
        name: "unknown field",
        data: { markdown: "Valid content.", extra: true },
        fields: ["extra"],
      },
      {
        name: "aggregated failures",
        data: { markdown: false, extra: "nope" },
        fields: ["markdown", "extra"],
      },
    ];

    for (const testCase of invalidCases) {
      const response = await request.post(
        `/api/tasks/${created.id}/artifacts/task-brief/edit`,
        { data: testCase.data },
      );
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

    const malformed = await request.post(
      `/api/tasks/${created.id}/artifacts/task-brief/edit`,
      { headers: { "Content-Type": "application/json" }, data: "{ not json" },
    );
    expect(malformed.status()).toBe(400);
    expect(await malformed.json()).toMatchObject({
      code: "VALIDATION_ERROR",
      fields: { body: expect.any(String) },
    });

    const nonObject = await request.post(
      `/api/tasks/${created.id}/artifacts/task-brief/edit`,
      { data: ["markdown"] },
    );
    expect(nonObject.status()).toBe(400);
    expect(await nonObject.json()).toMatchObject({
      code: "VALIDATION_ERROR",
      fields: { body: expect.any(String) },
    });

    const unknownTask = await request.post(
      "/api/tasks/does-not-exist/artifacts/task-brief/edit",
      { data: { markdown: "Valid content." } },
    );
    expect(unknownTask.status()).toBe(404);
    expect(await unknownTask.json()).toEqual({
      code: "NOT_FOUND",
      message: expect.any(String),
    });

    for (const key of ["missing-key", "domain-context"]) {
      const unknownKey = await request.post(
        `/api/tasks/${created.id}/artifacts/${key}/edit`,
        { data: { markdown: "Valid content." } },
      );
      expect(unknownKey.status(), key).toBe(404);
      expect(await unknownKey.json()).toEqual({
        code: "NOT_FOUND",
        message: expect.any(String),
      });
    }

    // Nothing above changed the Task, created a Revision, or wrote an Audit Trail event.
    expect(await (await request.get(`/api/tasks/${created.id}`)).json()).toEqual(initial);

    // Valid edit: surrounding whitespace is trimmed before persistence.
    const savedResponse = await request.post(
      `/api/tasks/${created.id}/artifacts/task-brief/edit`,
      { data: { markdown: "  # Custom Brief\n\nTrimmed body.  \n" } },
    );
    expect(savedResponse.status()).toBe(200);
    const saved = await savedResponse.json();
    expect(saved).toMatchObject({
      id: created.id,
      latestRevisionNumber: 2,
      packTierMismatch: false,
      createdAt: initial.createdAt,
      updatedAt: expect.any(String),
    });
    expect(saved.updatedAt).not.toBe(initial.updatedAt);
    expect(saved.latestRevision).toMatchObject({
      taskId: created.id,
      number: 2,
      source: "edited",
      baseRevisionNumber: 1,
      packTier: "quick-change",
      createdAt: saved.updatedAt,
      aiTailoring: initial.latestRevision.aiTailoring,
    });
    expect(saved.latestRevision.artifacts[0]).toEqual({
      ...initial.latestRevision.artifacts[0],
      markdown: "# Custom Brief\n\nTrimmed body.",
    });
    expect(saved.latestRevision.artifacts.slice(1)).toEqual(
      initial.latestRevision.artifacts.slice(1),
    );
    expect(saved.revisions[0]).toMatchObject({
      number: 2,
      source: "edited",
      baseRevisionNumber: 1,
      packTier: "quick-change",
      createdAt: saved.updatedAt,
      aiTailoring: initial.latestRevision.aiTailoring,
    });
    expect(saved.revisions.slice(1)).toEqual(initial.revisions);
    expect(saved.auditTrail.slice(0, 2)).toEqual(initial.auditTrail);
    expect(saved.auditTrail).toHaveLength(3);
    expect(saved.auditTrail[2]).toMatchObject({
      taskId: created.id,
      type: "artifact_edited",
      revisionNumber: 2,
      timestamp: saved.updatedAt,
      details: {
        artifactKey: "task-brief",
        baseRevisionNumber: 1,
        revisionNumber: 2,
      },
    });
    expect(await (await request.get(`/api/tasks/${created.id}`)).json()).toEqual(saved);
  });
});
