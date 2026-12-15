import { DatabaseSync } from "node:sqlite";

import { expect, test, type APIRequestContext } from "@playwright/test";

import { e2eDatabasePath, resetE2eDatabase } from "./support/database";
import {
  discardDialog,
  editButton,
  editor,
  loadSeedFromMenu,
  pane,
  saveButton,
  taskIdFromUrl,
} from "./support/workspace";

const QUICK_TITLE = "Add delivery-window to click-and-collect confirmation email";
const QUICK_SLUG = "add-delivery-window-to-click-and-collect-confirm";

declare global {
  interface Window {
    __reportPopupBlocked?: boolean;
    __exportMenuReportPrintCalls?: number;
  }
}

const REPORT_ACTION = /Print \/ Save as PDF/;

interface TaskDetailSnapshot {
  id: string;
  updatedAt: string;
  latestRevisionNumber: number;
  latestRevision: {
    number: number;
    artifacts: Array<{ key: string; markdown: string }>;
  };
  revisions: unknown[];
  auditTrail: unknown[];
}

/** Stubs print dialogs and lets tests simulate a browser blocking new tabs. */
function stubReportBrowser(): void {
  const originalOpen = window.open.bind(window);
  window.open = (...args: Parameters<typeof window.open>) =>
    window.__reportPopupBlocked ? null : originalOpen(...args);
  window.__exportMenuReportPrintCalls = 0;
  window.print = () => {
    window.__exportMenuReportPrintCalls =
      (window.__exportMenuReportPrintCalls ?? 0) + 1;
  };
}

function readDatabaseSnapshot(taskId: string): {
  revisions: number;
  auditEvents: number;
  updatedAt: string;
} {
  const db = new DatabaseSync(e2eDatabasePath());
  try {
    const revisions = db
      .prepare("SELECT COUNT(*) AS count FROM revisions WHERE task_id = ?")
      .get(taskId) as { count: number };
    const auditEvents = db
      .prepare("SELECT COUNT(*) AS count FROM audit_events WHERE task_id = ?")
      .get(taskId) as { count: number };
    const task = db.prepare("SELECT updated_at FROM tasks WHERE id = ?").get(taskId) as {
      updated_at: string;
    };
    return {
      revisions: Number(revisions.count),
      auditEvents: Number(auditEvents.count),
      updatedAt: task.updated_at,
    };
  } finally {
    db.close();
  }
}

async function fetchTask(
  request: APIRequestContext,
  taskId: string,
): Promise<TaskDetailSnapshot> {
  const response = await request.get(`/api/tasks/${taskId}`);
  expect(response.status()).toBe(200);
  return (await response.json()) as TaskDetailSnapshot;
}

test.beforeEach(async ({ context }) => {
  resetE2eDatabase();
  await context.addInitScript(stubReportBrowser);
});

test.describe("Export menu Task Report integration", () => {
  test("exposes Print / Save as PDF with menu keyboard semantics, opens the latest Task Report in a new tab, announces it, and leaves the Export endpoint contract unchanged", async ({
    page,
    context,
    request,
  }) => {
    await loadSeedFromMenu(page, QUICK_TITLE);
    const taskId = taskIdFromUrl(page);
    const before = await fetchTask(request, taskId);
    const dbBefore = readDatabaseSnapshot(taskId);

    // The server export contract is unchanged: PDF is not a server export format.
    const pdfResponse = await request.get(`/api/tasks/${taskId}/export?format=pdf`);
    expect(pdfResponse.status()).toBe(400);
    const pdfError = (await pdfResponse.json()) as {
      code: string;
      fields?: Record<string, string>;
    };
    expect(pdfError.code).toBe("VALIDATION_ERROR");
    expect(pdfError.fields?.format).toBeTruthy();

    const requests: string[] = [];
    page.on("request", (req) => {
      const url = new URL(req.url());
      if (url.pathname.startsWith("/api/")) {
        requests.push(`${req.method()} ${url.pathname}${url.search}`);
      }
    });

    const trigger = page.getByRole("button", { name: "Export", exact: true });
    await trigger.focus();
    await page.keyboard.press("Enter");
    const menu = page.getByRole("menu", { name: "Export latest Revision" });
    await expect(menu).toBeVisible();
    await expect(trigger).toHaveAttribute("aria-expanded", "true");

    const items = menu.getByRole("menuitem");
    await expect(items).toHaveCount(3);
    await expect(items.nth(0)).toContainText("Download ZIP");
    await expect(items.nth(1)).toContainText("Download combined Markdown");
    await expect(items.nth(2)).toContainText("Print / Save as PDF");
    await expect(items.nth(2)).toContainText("Task Report");
    await expect(items.nth(2)).toContainText("latest Revision");
    await expect(items.nth(2)).toContainText("new tab");
    await expect(items.nth(2)).toContainText("Save as PDF");

    // Arrow, Home/End, and Escape semantics stay intact with the third action.
    await expect(items.nth(0)).toBeFocused();
    await page.keyboard.press("End");
    await expect(items.nth(2)).toBeFocused();
    await page.keyboard.press("ArrowDown");
    await expect(items.nth(0)).toBeFocused();
    await page.keyboard.press("ArrowUp");
    await expect(items.nth(2)).toBeFocused();
    await page.keyboard.press("Home");
    await expect(items.nth(0)).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(menu).toHaveCount(0);
    await expect(trigger).toBeFocused();

    // Activating the third action with the keyboard opens the Task Report tab.
    await page.keyboard.press("Enter");
    await expect(items.nth(0)).toBeFocused();
    await page.keyboard.press("End");
    await expect(items.nth(2)).toBeFocused();
    const popupPromise = page.waitForEvent("popup");
    await page.keyboard.press("Enter");
    const report = await popupPromise;

    await expect(report).toHaveURL(new RegExp(`/tasks/${taskId}/report$`));
    await expect(report).toHaveTitle(`${QUICK_SLUG}-quick-change-r1`);
    await expect(
      report.getByRole("heading", { level: 1, name: QUICK_TITLE }),
    ).toBeVisible();
    await expect(
      report.getByRole("heading", { level: 1, name: "Task Brief" }),
    ).toBeVisible();

    // The workspace stays put, announces the new tab in the live region, and
    // the Export menu never fetches the server Export endpoint.
    await expect(page).toHaveURL(new RegExp(`/tasks/${taskId}$`));
    await expect(menu).toHaveCount(0);
    await expect(
      page
        .getByRole("status")
        .filter({ hasText: "Opened the Task Report for Revision 1 in a new tab." }),
    ).toContainText("Save as PDF");
    await expect(page.locator("main").getByRole("alert")).toHaveCount(0);
    expect(requests.filter((entry) => entry.includes("/export"))).toEqual([]);

    // Opening the Task Report is read-only and mutates nothing.
    expect(await fetchTask(request, taskId)).toEqual(before);
    expect(readDatabaseSnapshot(taskId)).toEqual(dbBefore);

    await report.close();
    expect(context.pages()).toHaveLength(1);
  });

  test("leaves unsaved Artifact text, selected Artifact, scroll position, and the navigation guard untouched while the report uses the latest stored Revision", async ({
    page,
    request,
  }) => {
    await loadSeedFromMenu(page, QUICK_TITLE);
    const taskId = taskIdFromUrl(page);

    const storedMarkdown = [
      "# Edited Task Brief",
      "",
      "## Stored content",
      "",
      "Stored Revision 2 marker.",
      "",
    ].join("\n");
    const editResponse = await request.post(
      `/api/tasks/${taskId}/artifacts/task-brief/edit`,
      { data: { markdown: storedMarkdown } },
    );
    expect(editResponse.status()).toBe(200);
    await page.reload();
    await expect(
      page.getByRole("heading", { level: 1, name: QUICK_TITLE }),
    ).toBeVisible();
    await expect(page.getByRole("group", { name: "Task status" })).toContainText(
      "Revision 2 · Edited",
    );

    const before = await fetchTask(request, taskId);
    const dbBefore = readDatabaseSnapshot(taskId);

    const navigator = page.getByRole("navigation", { name: "Artifact navigator" });
    await navigator.getByRole("button", { name: /Sizing Rationale/ }).click();
    await expect(pane(page)).toHaveAccessibleName("Artifact: Sizing Rationale");
    await editButton(page).click();
    const textarea = editor(page);
    const draft = "# Sizing Rationale\n\nUNSAVED DRAFT MARKER";
    await textarea.fill(draft);
    await expect(textarea).toHaveValue(draft);

    const workspaceUrl = page.url();
    const trigger = page.getByRole("button", { name: "Export", exact: true });
    await trigger.click();
    await expect(page.getByRole("menu", { name: "Export latest Revision" })).toBeVisible();
    await page.evaluate(() => window.scrollTo(0, 60));
    const scrollBefore = await page.evaluate(() => window.scrollY);

    const popupPromise = page.waitForEvent("popup");
    await page.getByRole("menuitem", { name: REPORT_ACTION }).click();
    const report = await popupPromise;

    // The report reflects the latest stored Revision and excludes unsaved text.
    await expect(report).toHaveURL(new RegExp(`/tasks/${taskId}/report$`));
    await expect(report).toHaveTitle(`${QUICK_SLUG}-quick-change-r2`);
    await expect(
      report.getByRole("heading", { level: 1, name: "Edited Task Brief" }),
    ).toBeVisible();
    await expect(report.getByText("Stored Revision 2 marker.")).toBeVisible();
    await expect(report.getByText("UNSAVED DRAFT MARKER")).toHaveCount(0);

    // The workspace, editor draft, selection, scroll, and guard are untouched.
    await expect(page).toHaveURL(workspaceUrl);
    await expect(page.getByRole("heading", { level: 1, name: QUICK_TITLE })).toBeVisible();
    await expect(pane(page)).toHaveAccessibleName("Artifact: Sizing Rationale");
    await expect(textarea).toHaveValue(draft);
    await expect(discardDialog(page)).toHaveCount(0);
    expect(await page.evaluate(() => window.scrollY)).toBe(scrollBefore);
    await expect(
      page
        .getByRole("status")
        .filter({ hasText: "Opened the Task Report for Revision 2 in a new tab." }),
    ).toBeVisible();

    // The unsaved-change navigation guard still intercepts in-app navigation.
    await page
      .getByRole("link", { name: "Domain Architect Workbench — dashboard" })
      .click();
    await expect(discardDialog(page)).toBeVisible();
    await expect(textarea).toHaveValue(draft);
    await discardDialog(page).getByRole("button", { name: "Keep editing" }).click();
    await expect(discardDialog(page)).toHaveCount(0);
    await expect(page).toHaveURL(workspaceUrl);
    await expect(textarea).toHaveValue(draft);

    expect(await fetchTask(request, taskId)).toEqual(before);
    expect(readDatabaseSnapshot(taskId)).toEqual(dbBefore);
    await report.close();
  });

  test("shows an actionable inline error when the browser blocks the new tab, then succeeds when retried", async ({
    page,
    context,
    request,
  }) => {
    await loadSeedFromMenu(page, QUICK_TITLE);
    const taskId = taskIdFromUrl(page);
    await page.evaluate(() => {
      window.__reportPopupBlocked = true;
    });

    const pagesBefore = context.pages().length;
    const trigger = page.getByRole("button", { name: "Export", exact: true });
    await trigger.click();
    await page.getByRole("menuitem", { name: REPORT_ACTION }).click();

    const error = page.locator("main").getByRole("alert").filter({
      hasText: "Could not open the Task Report in a new tab",
    });
    await expect(error).toBeVisible();
    await expect(error).toContainText("blocked pop-ups");
    await expect(error).toContainText("Allow pop-ups for this site");
    await expect(error).toContainText("try again from the Export menu");
    await expect(page.getByRole("menu", { name: "Export latest Revision" })).toHaveCount(0);
    await expect(trigger).toBeFocused();
    await expect(
      page.getByRole("status").filter({ hasText: "Opened the Task Report" }),
    ).toHaveCount(0);
    expect(context.pages()).toHaveLength(pagesBefore);
    await expect(page).toHaveURL(new RegExp(`/tasks/${taskId}$`));

    // Allowing pop-ups and retrying from the Export menu clears the error.
    await page.evaluate(() => {
      window.__reportPopupBlocked = false;
    });
    const popupPromise = page.waitForEvent("popup");
    await trigger.click();
    await page.getByRole("menuitem", { name: REPORT_ACTION }).click();
    const report = await popupPromise;
    await expect(report).toHaveURL(new RegExp(`/tasks/${taskId}/report$`));
    await expect(page.locator("main").getByRole("alert")).toHaveCount(0);
    await expect(
      page
        .getByRole("status")
        .filter({ hasText: "Opened the Task Report for Revision 1 in a new tab." }),
    ).toBeVisible();
    expect(await fetchTask(request, taskId)).toMatchObject({
      latestRevisionNumber: 1,
    });
    await report.close();
  });

  test("keeps the action disabled while another Export is prepared or an Artifact save is in progress", async ({
    page,
  }) => {
    await loadSeedFromMenu(page, QUICK_TITLE);

    // While a ZIP Export is prepared, the menu cannot open and the trigger
    // exposes its busy state.
    let releaseExport!: () => void;
    const exportGate = new Promise<void>((resolve) => {
      releaseExport = resolve;
    });
    await page.route("**/api/tasks/*/export*", async (route) => {
      await exportGate;
      await route.continue();
    });
    const trigger = page.getByRole("button", { name: "Export", exact: true });
    await trigger.click();
    const downloadPromise = page.waitForEvent("download");
    await page.getByRole("menuitem", { name: /Download ZIP/ }).click();

    const preparing = page.getByRole("button", { name: "Preparing ZIP…" });
    await expect(preparing).toBeVisible();
    await expect(preparing).toHaveAttribute("aria-busy", "true");
    await expect(preparing).toHaveAttribute("aria-disabled", "true");
    await preparing.focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("menu", { name: "Export latest Revision" })).toHaveCount(0);

    releaseExport();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toBe(
      `${QUICK_SLUG}-quick-change-r1.zip`,
    );
    await expect(trigger).toBeVisible();
    await expect(trigger).not.toHaveAttribute("aria-busy", "true");
    await page.unroute("**/api/tasks/*/export*");

    // While an Artifact save is saving, Export is disabled and the menu is closed.
    let releaseSave!: () => void;
    const saveGate = new Promise<void>((resolve) => {
      releaseSave = resolve;
    });
    await page.route("**/api/tasks/*/artifacts/*/edit", async (route) => {
      await saveGate;
      await route.continue();
    });
    await pane(page).getByRole("button", { name: "Edit", exact: true }).click();
    await editor(page).fill("# Busy Task Brief\n\n## Notes\n\nSaving now.\n");
    await saveButton(page).click();
    await expect(pane(page).getByRole("button", { name: "Saving…" })).toBeVisible();
    await expect(trigger).toBeDisabled();
    await expect(page.getByRole("menu", { name: "Export latest Revision" })).toHaveCount(0);

    releaseSave();
    await expect(
      page.getByRole("note").filter({ hasText: "Artifact saved as Revision 2" }),
    ).toBeVisible();
    await expect(trigger).toBeEnabled();
    await trigger.click();
    await expect(page.getByRole("menuitem", { name: REPORT_ACTION })).toBeEnabled();
    await page.keyboard.press("Escape");
    await page.unroute("**/api/tasks/*/artifacts/*/edit");
  });
});
