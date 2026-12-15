import { expect, test, type Locator } from "@playwright/test";

import { resetE2eDatabase } from "./support/database";
import {
  escapeRegExp,
  loadSeedFromMenu,
  revisionComparison,
  revisionItems,
  revisionsPanel,
  taskIdFromUrl,
} from "./support/workspace";

const QUICK_TITLE = "Add delivery-window to click-and-collect confirmation email";

test.beforeEach(() => {
  resetE2eDatabase();
});

function artifactToggle(comparison: Locator, title: string): Locator {
  return comparison
    .getByRole("heading", { level: 3, name: new RegExp(escapeRegExp(title)) })
    .getByRole("button");
}

function summaryOf(comparison: Locator): Locator {
  return comparison.locator("dl").filter({ hasText: "Changed Artifacts" }).first();
}

function tierSummaryOf(comparison: Locator): Locator {
  return comparison.locator("dl").filter({ hasText: "Pack Tier" }).first();
}

async function expectComparisonCount(
  comparison: Locator,
  label: "Changed Artifacts" | "Added Artifacts" | "Removed Artifacts",
  value: number,
): Promise<void> {
  await expect(
    summaryOf(comparison).getByText(label, { exact: true }).locator("..").locator("dd"),
  ).toHaveText(String(value));
}

test.describe("Revision Comparison", () => {
  test("disables Compare with a clear explanation when the Task has only one Revision", async ({
    page,
  }) => {
    await loadSeedFromMenu(page, QUICK_TITLE);
    await page.getByRole("tab", { name: "Revisions" }).click();

    const compare = page.getByRole("button", { name: "Compare Revision 1" });
    await expect(compare).toBeDisabled();
    await expect(compare).toHaveAttribute(
      "title",
      "Compare requires at least two Revisions.",
    );
    await expect(revisionsPanel(page)).toContainText(
      "Compare becomes available once this Task has at least two Revisions.",
    );
    await expect(revisionComparison(page)).toHaveCount(0);
  });

  test("Compare on a later Revision opens previous → selected with the inline diff, collapsed unchanged Artifacts, read-only review, and Back focus return", async ({
    page,
    request,
  }) => {
    await loadSeedFromMenu(page, QUICK_TITLE);
    const taskId = taskIdFromUrl(page);
    const beforeMarkdown = [
      "# Task Brief",
      "",
      "## Notes",
      "",
      "Old line",
      "Keep me",
      "",
    ].join("\n").trim();
    const afterMarkdown = [
      "# Task Brief",
      "",
      "## Notes",
      "",
      "New line",
      "Keep me",
      "",
    ].join("\n").trim();
    expect(
      (
        await request.post(`/api/tasks/${taskId}/artifacts/task-brief/edit`, {
          data: { markdown: beforeMarkdown },
        })
      ).status(),
    ).toBe(200);
    expect(
      (
        await request.post(`/api/tasks/${taskId}/artifacts/task-brief/edit`, {
          data: { markdown: afterMarkdown },
        })
      ).status(),
    ).toBe(200);
    const before = await (await request.get(`/api/tasks/${taskId}`)).json();

    await page.reload();
    await page.getByRole("tab", { name: "Revisions" }).click();
    const mutationRequests: string[] = [];
    page.on("request", (req) => {
      if (req.method() !== "GET") {
        mutationRequests.push(`${req.method()} ${req.url()}`);
      }
    });

    // Compare Revision 3 opens Revision 2 → Revision 3.
    await page.getByRole("button", { name: "Compare Revision 3" }).click();
    const comparison = revisionComparison(page);
    await expect(comparison).toBeVisible();
    await expect(
      comparison.getByRole("heading", { level: 2, name: "Revision Comparison" }),
    ).toBeFocused();
    // Keyboard order moves from the heading through the controls to the first Artifact toggle.
    await page.keyboard.press("Tab");
    await expect(comparison.getByRole("button", { name: "Back to revisions" })).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(comparison.getByLabel("Base Revision")).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(comparison.getByLabel("Target Revision")).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(comparison.getByRole("button", { name: "All changes" })).toBeFocused();
    await page.keyboard.press("Tab");
    const brief = artifactToggle(comparison, "Task Brief");
    await expect(brief).toBeFocused();
    await expect(comparison.getByLabel("Base Revision")).toHaveValue("2");
    await expect(comparison.getByLabel("Target Revision")).toHaveValue("3");
    await expect(comparison.getByRole("button", { name: "All changes" })).toBeEnabled();

    // Keyboard Enter and Space toggle the focused Artifact entry's expanded state.
    await page.keyboard.press("Enter");
    await expect(brief).toHaveAttribute("aria-expanded", "false");
    await page.keyboard.press("Space");
    await expect(brief).toHaveAttribute("aria-expanded", "true");

    // Revision context and summary show both Revisions and the changed Artifact count.
    await expect(comparison).toContainText("Generated");
    await expect(comparison).toContainText("Edited");
    await expect(comparison).toContainText("Not requested");
    await expectComparisonCount(comparison, "Changed Artifacts", 1);
    await expectComparisonCount(comparison, "Added Artifacts", 0);
    await expectComparisonCount(comparison, "Removed Artifacts", 0);
    await expect(comparison.getByText("Tier changed")).toHaveCount(0);

    // The changed Artifact starts expanded with exact line-level changes and counts.
    await expect(brief).toHaveAttribute("aria-expanded", "true");
    await expect(brief).toContainText("Changed");
    await expect(brief).toContainText("+1 −1");
    const diff = comparison.getByRole("group", { name: "Line changes for Task Brief" });
    await expect(diff).toBeVisible();
    await expect(
      diff.getByRole("listitem").filter({ hasText: "Removed line:" }).filter({ hasText: "Old line" }),
    ).toHaveCount(1);
    await expect(
      diff.getByRole("listitem").filter({ hasText: "Added line:" }).filter({ hasText: "New line" }),
    ).toHaveCount(1);
    await expect(diff.getByText("Keep me", { exact: true })).toBeVisible();

    // All other Artifacts are unchanged, show zero line counts, stay collapsed, and expand to an explicit no-change message.
    const sizing = artifactToggle(comparison, "Sizing Rationale");
    await expect(sizing).toHaveAttribute("aria-expanded", "false");
    await expect(sizing).toContainText("+0 −0");
    await expect(comparison.getByText("No changes in this Artifact.")).toHaveCount(0);
    await sizing.click();
    await expect(sizing).toHaveAttribute("aria-expanded", "true");
    await expect(comparison.getByText("No changes in this Artifact.")).toBeVisible();

    // The comparison is review-only: no mutating actions inside it.
    await expect(
      comparison.getByRole("button", {
        name: /Restore|Edit|Regenerate|Change tier|Copy Markdown|Export/i,
      }),
    ).toHaveCount(0);
    expect(mutationRequests).toEqual([]);
    expect(await (await request.get(`/api/tasks/${taskId}`)).json()).toEqual(before);

    // Back to revisions returns to the list and restores focus to the triggering Compare action.
    await comparison.getByRole("button", { name: "Back to revisions" }).click();
    await expect(revisionComparison(page)).toHaveCount(0);
    await expect(revisionsPanel(page)).toBeVisible();
    await expect(page.getByRole("button", { name: "Compare Revision 3" })).toBeFocused();
    await expect(revisionItems(page)).toHaveCount(3);
    expect(mutationRequests).toEqual([]);
    expect(await (await request.get(`/api/tasks/${taskId}`)).json()).toEqual(before);
  });

  test("Revision 1 Compare opens all changes, selectors stay valid, changing the pair refreshes cumulatively, and All changes resets the range", async ({
    page,
    request,
  }) => {
    await loadSeedFromMenu(page, QUICK_TITLE);
    const taskId = taskIdFromUrl(page);
    const temporaryMarkdown = "# Task Brief\n\n## Notes\n\nTemporary line.";
    const sizingMarkdown = "# Sizing Rationale\n\n## Notes\n\nSizing Revision 4 body.";

    expect(
      (
        await request.post(`/api/tasks/${taskId}/artifacts/task-brief/edit`, {
          data: { markdown: temporaryMarkdown },
        })
      ).status(),
    ).toBe(200);
    // Restore Revision 1 exactly (Revision 3), then edit Sizing Rationale as Revision 4.
    expect((await request.post(`/api/tasks/${taskId}/revisions/1/restore`)).status()).toBe(200);
    expect(
      (
        await request.post(`/api/tasks/${taskId}/artifacts/sizing-rationale/edit`, {
          data: { markdown: sizingMarkdown },
        })
      ).status(),
    ).toBe(200);
    const before = await (await request.get(`/api/tasks/${taskId}`)).json();
    expect(before.latestRevisionNumber).toBe(4);

    await page.reload();
    await page.getByRole("tab", { name: "Revisions" }).click();
    const mutationRequests: string[] = [];
    page.on("request", (req) => {
      if (req.method() !== "GET") {
        mutationRequests.push(`${req.method()} ${req.url()}`);
      }
    });

    await page.getByRole("button", { name: "Compare Revision 1" }).click();
    const comparison = revisionComparison(page);
    const baseSelect = comparison.getByLabel("Base Revision");
    const targetSelect = comparison.getByLabel("Target Revision");
    const allChanges = comparison.getByRole("button", { name: "All changes" });

    // Revision 1 defaults to 1 → latest, so All changes is already active.
    await expect(comparison).toBeVisible();
    await expect(baseSelect).toHaveValue("1");
    await expect(targetSelect).toHaveValue("4");
    await expect(allChanges).toBeDisabled();
    await expect(baseSelect.locator("option")).toHaveText([
      "Revision 1 · Generated",
      "Revision 2 · Edited",
      "Revision 3 · Restored",
    ]);
    await expect(targetSelect.locator("option")).toHaveText([
      "Revision 2 · Edited",
      "Revision 3 · Restored",
      "Revision 4 · Edited",
    ]);

    // Cumulative 1 → 4: the temporary Revision 2 edit and Restore are netted out, so only Sizing Rationale differs.
    await expectComparisonCount(comparison, "Changed Artifacts", 1);
    await expectComparisonCount(comparison, "Added Artifacts", 0);
    await expectComparisonCount(comparison, "Removed Artifacts", 0);
    const headings = comparison.getByRole("heading", { level: 3 });
    await expect(headings.nth(0)).toContainText("Sizing Rationale");
    await expect(headings.nth(1)).toContainText("Task Brief");
    await expect(artifactToggle(comparison, "Sizing Rationale")).toHaveAttribute(
      "aria-expanded",
      "true",
    );
    await expect(artifactToggle(comparison, "Task Brief")).toHaveAttribute(
      "aria-expanded",
      "false",
    );
    await expect(comparison).not.toContainText("Temporary line.");

    // Choosing base Revision 2 refreshes to 2 → 4: Task Brief now differs too (temporary edit present).
    await baseSelect.selectOption("2");
    await expect(baseSelect).toHaveValue("2");
    await expect(targetSelect).toHaveValue("4");
    await expect(allChanges).toBeEnabled();
    await expect(targetSelect.locator("option")).toHaveText([
      "Revision 3 · Restored",
      "Revision 4 · Edited",
    ]);
    await expect(artifactToggle(comparison, "Task Brief")).toHaveAttribute(
      "aria-expanded",
      "true",
    );
    await expect(
      comparison.getByRole("group", { name: "Line changes for Task Brief" }),
    ).toContainText("Temporary line.");
    await expectComparisonCount(comparison, "Changed Artifacts", 2);

    // Choosing target Revision 3 refreshes to 2 → 3: only Task Brief differs; Sizing Rationale is unchanged.
    await targetSelect.selectOption("3");
    await expect(baseSelect).toHaveValue("2");
    await expect(targetSelect).toHaveValue("3");
    await expect(baseSelect.locator("option")).toHaveText([
      "Revision 1 · Generated",
      "Revision 2 · Edited",
    ]);
    await expectComparisonCount(comparison, "Changed Artifacts", 1);
    await expect(artifactToggle(comparison, "Sizing Rationale")).toHaveAttribute(
      "aria-expanded",
      "false",
    );
    const taskBriefDiff = comparison.getByRole("group", {
      name: "Line changes for Task Brief",
    });
    await expect(taskBriefDiff).toContainText("Temporary line.");
    await expect(
      taskBriefDiff.getByRole("listitem").filter({ hasText: "Removed line:" }).filter({
        hasText: "Temporary line.",
      }),
    ).toHaveCount(1);

    // All changes returns to 1 → latest and disables itself.
    await allChanges.click();
    await expect(baseSelect).toHaveValue("1");
    await expect(targetSelect).toHaveValue("4");
    await expect(allChanges).toBeDisabled();
    await expectComparisonCount(comparison, "Changed Artifacts", 1);
    await expect(artifactToggle(comparison, "Task Brief")).toHaveAttribute(
      "aria-expanded",
      "false",
    );
    await expect(artifactToggle(comparison, "Sizing Rationale")).toHaveAttribute(
      "aria-expanded",
      "true",
    );

    expect(mutationRequests).toEqual([]);
    expect(await (await request.get(`/api/tasks/${taskId}`)).json()).toEqual(before);

    await comparison.getByRole("button", { name: "Back to revisions" }).click();
    await expect(page.getByRole("button", { name: "Compare Revision 1" })).toBeFocused();
  });

  test("reports pack Tier, added, and removed Artifacts after a Tier change and Regeneration", async ({
    page,
    request,
  }) => {
    await loadSeedFromMenu(page, QUICK_TITLE);
    const taskId = taskIdFromUrl(page);

    expect(
      (
        await request.patch(`/api/tasks/${taskId}/tier`, {
          data: {
            tier: "standard-change",
            justification: "Cross-team partner contract needs the Standard Artifacts.",
          },
        })
      ).status(),
    ).toBe(200);
    expect((await request.post(`/api/tasks/${taskId}/revisions`)).status()).toBe(201);

    await page.reload();
    await page.getByRole("tab", { name: "Revisions" }).click();
    await page.getByRole("button", { name: "Compare Revision 2" }).click();
    let comparison = revisionComparison(page);

    // Revision 1 (Quick Change) → Revision 2 (Standard Change) adds the Standard Artifacts.
    await expect(comparison.getByLabel("Base Revision")).toHaveValue("1");
    await expect(comparison.getByLabel("Target Revision")).toHaveValue("2");
    await expect(tierSummaryOf(comparison)).toContainText("Quick Change");
    await expect(tierSummaryOf(comparison)).toContainText("Standard Change");
    await expect(tierSummaryOf(comparison)).toContainText("Tier changed");
    await expectComparisonCount(comparison, "Added Artifacts", 9);
    await expectComparisonCount(comparison, "Removed Artifacts", 0);
    await expect(comparison.getByRole("heading", { level: 3 })).toHaveCount(17);

    const addedTitle = "Domain Context & Glossary Deltas";
    const added = artifactToggle(comparison, addedTitle);
    await expect(added).toContainText("Added");
    await expect(added).toHaveAttribute("aria-expanded", "true");
    const addedDiff = comparison.getByRole("group", {
      name: `Line changes for ${addedTitle}`,
    });
    await expect(
      addedDiff.getByRole("listitem").filter({ hasText: "Added line:" }).first(),
    ).toBeVisible();
    await expect(
      addedDiff.getByRole("listitem").filter({ hasText: "Removed line:" }),
    ).toHaveCount(0);

    await comparison.getByRole("button", { name: "Back to revisions" }).click();

    // Clear the Tier Override and Regenerate back to Quick Change: Revision 3 removes the Standard Artifacts.
    expect(
      (
        await request.patch(`/api/tasks/${taskId}/tier`, {
          data: { tier: "quick-change" },
        })
      ).status(),
    ).toBe(200);
    expect((await request.post(`/api/tasks/${taskId}/revisions`)).status()).toBe(201);
    await page.reload();
    await page.getByRole("tab", { name: "Revisions" }).click();
    await page.getByRole("button", { name: "Compare Revision 3" }).click();
    comparison = revisionComparison(page);

    await expect(comparison.getByLabel("Base Revision")).toHaveValue("2");
    await expect(comparison.getByLabel("Target Revision")).toHaveValue("3");
    await expect(tierSummaryOf(comparison)).toContainText("Standard Change");
    await expect(tierSummaryOf(comparison)).toContainText("Quick Change");
    await expect(tierSummaryOf(comparison)).toContainText("Tier changed");
    await expectComparisonCount(comparison, "Added Artifacts", 0);
    await expectComparisonCount(comparison, "Removed Artifacts", 9);
    await expect(comparison.getByRole("heading", { level: 3 })).toHaveCount(17);

    const removed = artifactToggle(comparison, addedTitle);
    await expect(removed).toContainText("Removed");
    await expect(removed).toHaveAttribute("aria-expanded", "true");
    const removedDiff = comparison.getByRole("group", {
      name: `Line changes for ${addedTitle}`,
    });
    await expect(
      removedDiff.getByRole("listitem").filter({ hasText: "Removed line:" }).first(),
    ).toBeVisible();
    await expect(
      removedDiff.getByRole("listitem").filter({ hasText: "Added line:" }),
    ).toHaveCount(0);
  });

  test("Revisions with identical Output Packs after Restore open with No changes to the Output Pack and zero counts", async ({
    page,
    request,
  }) => {
    await loadSeedFromMenu(page, QUICK_TITLE);
    const taskId = taskIdFromUrl(page);
    expect(
      (
        await request.post(`/api/tasks/${taskId}/artifacts/task-brief/edit`, {
          data: { markdown: "# Task Brief\n\nChanged before Restore." },
        })
      ).status(),
    ).toBe(200);
    expect((await request.post(`/api/tasks/${taskId}/revisions/1/restore`)).status()).toBe(200);

    await page.reload();
    await page.getByRole("tab", { name: "Revisions" }).click();
    await page.getByRole("button", { name: "Compare Revision 3" }).click();
    const comparison = revisionComparison(page);
    await expect(comparison.getByLabel("Base Revision")).toHaveValue("2");
    await expect(comparison.getByLabel("Target Revision")).toHaveValue("3");

    // Compare Revision 1 with restored Revision 3: both hold the original Output Pack.
    await comparison.getByLabel("Base Revision").selectOption("1");
    await expect(comparison.getByText("No changes to the Output Pack")).toBeVisible();
    await expect(comparison).toContainText("Restored");
    await expect(comparison).toContainText("Base Revision 1");
    await expect(tierSummaryOf(comparison)).toContainText("Quick Change");
    await expect(tierSummaryOf(comparison)).not.toContainText("Tier changed");
    await expectComparisonCount(comparison, "Changed Artifacts", 0);
    await expectComparisonCount(comparison, "Added Artifacts", 0);
    await expectComparisonCount(comparison, "Removed Artifacts", 0);
    await expect(comparison.getByRole("heading", { level: 3 })).toHaveCount(8);
    await expect(artifactToggle(comparison, "Task Brief")).toHaveAttribute(
      "aria-expanded",
      "false",
    );

    await artifactToggle(comparison, "Task Brief").click();
    await expect(comparison.getByText("No changes in this Artifact.")).toBeVisible();

    await comparison.getByRole("button", { name: "Back to revisions" }).click();
    await expect(page.getByRole("button", { name: "Compare Revision 3" })).toBeFocused();
  });

  test("shows loading and a retryable error for a failed Revision read, then succeeds on Try again", async ({
    page,
    request,
  }) => {
    await loadSeedFromMenu(page, QUICK_TITLE);
    const taskId = taskIdFromUrl(page);
    expect(
      (
        await request.post(`/api/tasks/${taskId}/artifacts/task-brief/edit`, {
          data: { markdown: "# Task Brief\n\nRevision 2 body." },
        })
      ).status(),
    ).toBe(200);
    expect(
      (
        await request.post(`/api/tasks/${taskId}/artifacts/task-brief/edit`, {
          data: { markdown: "# Task Brief\n\nRevision 3 body." },
        })
      ).status(),
    ).toBe(200);

    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let markStarted!: () => void;
    const started = new Promise<void>((resolve) => {
      markStarted = resolve;
    });
    await page.route(`**/api/tasks/${taskId}/revisions/2`, async (route) => {
      if (route.request().method() !== "GET") {
        await route.continue();
        return;
      }
      markStarted();
      await gate;
      await route.fulfill({
        status: 500,
        contentType: "application/json",
        body: JSON.stringify({ code: "INTERNAL_ERROR", message: "An unexpected error occurred." }),
      });
    });

    await page.reload();
    await page.getByRole("tab", { name: "Revisions" }).click();
    await page.getByRole("button", { name: "Compare Revision 3" }).click();
    await started;

    const comparison = revisionComparison(page);
    await expect(comparison.getByText("Loading Revision Comparison…")).toBeVisible();
    await expect(comparison.getByLabel("Base Revision")).toHaveValue("2");
    await expect(comparison.getByLabel("Target Revision")).toHaveValue("3");

    release();
    await expect(comparison.getByRole("alert")).toContainText(
      "Could not load Revision 2 for comparison",
    );
    await expect(comparison.getByRole("alert")).toContainText("An unexpected error occurred.");
    await expect(comparison.getByLabel("Base Revision")).toHaveValue("2");
    await expect(comparison.getByLabel("Target Revision")).toHaveValue("3");

    await page.unroute(`**/api/tasks/${taskId}/revisions/2`);
    await comparison.getByRole("button", { name: "Try again" }).click();
    await expect(comparison.getByRole("alert")).toHaveCount(0);
    await expect(comparison.getByRole("heading", { level: 3 })).toHaveCount(8);
    await expect(artifactToggle(comparison, "Task Brief")).toHaveAttribute(
      "aria-expanded",
      "true",
    );
    await expect(
      comparison.getByRole("group", { name: "Line changes for Task Brief" }),
    ).toContainText("Revision 2 body.");
    await expect(
      comparison.getByRole("group", { name: "Line changes for Task Brief" }),
    ).toContainText("Revision 3 body.");
  });

  test("discards an earlier selection's response when the architect changes base Revision before it resolves", async ({
    page,
    request,
  }) => {
    await loadSeedFromMenu(page, QUICK_TITLE);
    const taskId = taskIdFromUrl(page);
    const edit = async (key: string, markdown: string) => {
      const response = await request.post(`/api/tasks/${taskId}/artifacts/${key}/edit`, {
        data: { markdown },
      });
      expect(response.status()).toBe(200);
    };
    await edit("task-brief", "# Task Brief\n\nRev2 unique body.");
    await edit("task-brief", "# Task Brief\n\nRev3 unique body.");
    await edit("sizing-rationale", "# Sizing Rationale\n\nRev4 sizing body.");

    let releaseRevisionOne!: () => void;
    const revisionOneGate = new Promise<void>((resolve) => {
      releaseRevisionOne = resolve;
    });
    let markRevisionOneStarted!: () => void;
    const revisionOneStarted = new Promise<void>((resolve) => {
      markRevisionOneStarted = resolve;
    });
    await page.route(`**/api/tasks/${taskId}/revisions/1`, async (route) => {
      if (route.request().method() !== "GET") {
        await route.continue();
        return;
      }
      markRevisionOneStarted();
      await revisionOneGate;
      await route.continue();
    });

    await page.reload();
    await page.getByRole("tab", { name: "Revisions" }).click();
    await page.getByRole("button", { name: "Compare Revision 4" }).click();
    const comparison = revisionComparison(page);
    await expect(comparison.getByLabel("Base Revision")).toHaveValue("3");
    await expect(comparison.getByLabel("Target Revision")).toHaveValue("4");
    await expectComparisonCount(comparison, "Changed Artifacts", 1);

    // Start loading 1 → 4 (Revision 1 is slow), then switch to 2 → 4 before it resolves.
    await comparison.getByLabel("Base Revision").selectOption("1");
    await revisionOneStarted;
    await comparison.getByLabel("Base Revision").selectOption("2");
    await expect(comparison.getByLabel("Base Revision")).toHaveValue("2");
    await expect(comparison.getByLabel("Target Revision")).toHaveValue("4");
    await expect(
      comparison.getByRole("group", { name: "Line changes for Task Brief" }),
    ).toContainText("Rev2 unique body.");
    await expectComparisonCount(comparison, "Changed Artifacts", 2);

    // The obsolete Revision 1 response arriving later must not replace the current 2 → 4 comparison.
    const staleResponse = page.waitForResponse(
      (response) =>
        response.url().endsWith(`/api/tasks/${taskId}/revisions/1`) &&
        response.request().method() === "GET" &&
        response.status() === 200,
    );
    releaseRevisionOne();
    await staleResponse;
    await page.waitForTimeout(100);
    await expect(comparison.getByLabel("Base Revision")).toHaveValue("2");
    await expect(comparison.getByLabel("Target Revision")).toHaveValue("4");
    await expect(
      comparison.getByRole("group", { name: "Line changes for Task Brief" }),
    ).toContainText("Rev2 unique body.");

    await page.unroute(`**/api/tasks/${taskId}/revisions/1`);
  });

  test("closes an open comparison when leaving the Revisions tab and after Regeneration creates a new Revision", async ({
    page,
    request,
  }) => {
    await loadSeedFromMenu(page, QUICK_TITLE);
    const taskId = taskIdFromUrl(page);
    expect(
      (
        await request.post(`/api/tasks/${taskId}/artifacts/task-brief/edit`, {
          data: { markdown: "# Task Brief\n\nRevision 2 body." },
        })
      ).status(),
    ).toBe(200);

    await page.reload();
    await page.getByRole("tab", { name: "Revisions" }).click();
    await page.getByRole("button", { name: "Compare Revision 2" }).click();
    await expect(revisionComparison(page)).toBeVisible();

    // Leaving the Revisions tab discards the comparison; returning shows the list again.
    await page.getByRole("tab", { name: "Output Pack" }).click();
    await expect(revisionComparison(page)).toHaveCount(0);
    await page.getByRole("tab", { name: "Revisions" }).click();
    await expect(revisionComparison(page)).toHaveCount(0);
    await expect(revisionsPanel(page)).toBeVisible();

    // Regeneration from the workspace header creates a new Revision and closes the comparison.
    await page.getByRole("button", { name: "Compare Revision 2" }).click();
    await expect(revisionComparison(page)).toBeVisible();
    await page.getByRole("button", { name: "Regenerate", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Regenerate Revision 3?" });
    await expect(dialog).toBeVisible();
    await dialog.getByRole("button", { name: "Regenerate Revision 3" }).click();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByRole("group", { name: "Task status" })).toContainText(
      "Revision 3 · Regenerated",
    );
    await expect(revisionComparison(page)).toHaveCount(0);
    await expect(revisionsPanel(page)).toBeVisible();
    await expect(revisionItems(page)).toHaveCount(3);
  });
});

test.describe("Revision Comparison at 375px", () => {
  test.use({ viewport: { width: 375, height: 812 } });

  test("keeps the page within the viewport while diff lines scroll inside their Artifact panel", async ({
    page,
    request,
  }) => {
    await loadSeedFromMenu(page, QUICK_TITLE);
    const taskId = taskIdFromUrl(page);
    const longLine = `Long unbroken line ${"x".repeat(240)}`;
    expect(
      (
        await request.post(`/api/tasks/${taskId}/artifacts/task-brief/edit`, {
          data: { markdown: `# Task Brief\n\n${longLine}` },
        })
      ).status(),
    ).toBe(200);

    await page.reload();
    await page.getByRole("tab", { name: "Revisions" }).click();
    await page.getByRole("button", { name: "Compare Revision 2" }).click();
    const comparison = revisionComparison(page);
    await expect(comparison).toBeVisible();
    await expect(artifactToggle(comparison, "Task Brief")).toHaveAttribute(
      "aria-expanded",
      "true",
    );

    const diff = comparison.getByRole("group", { name: "Line changes for Task Brief" });
    const diffMetrics = await diff.evaluate((element) => ({
      scrollWidth: element.scrollWidth,
      clientWidth: element.clientWidth,
    }));
    expect(diffMetrics.scrollWidth).toBeGreaterThan(diffMetrics.clientWidth);

    await page.waitForTimeout(80);
    const pageMetrics = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    }));
    expect(pageMetrics.scrollWidth).toBeLessThanOrEqual(pageMetrics.innerWidth);
  });
});
