import { expect, test, type APIRequestContext, type Locator, type Page } from "@playwright/test";

import { resetE2eDatabase } from "./support/database";

const QUICK_TITLE = "Add delivery-window to click-and-collect confirmation email";

const FACTOR_KEYS = [
  "blastRadius",
  "reversibility",
  "dataContractImpact",
  "nfrSecurityCompliance",
  "uncertaintyNovelty",
  "dependencyCoordination",
  "investmentStrategicImpact",
] as const;

function scoresRecord(values: readonly number[]): Record<string, number> {
  return Object.fromEntries(FACTOR_KEYS.map((key, index) => [key, values[index]]));
}

async function loadQuickSeed(page: Page): Promise<void> {
  await page.goto("/");
  await page.getByRole("button", { name: "Load example" }).click();
  await page.getByRole("menuitem", { name: new RegExp(QUICK_TITLE) }).click();
  await expect(page).toHaveURL(/\/tasks\/[0-9a-f-]+$/i);
  await expect(page.getByRole("heading", { level: 1, name: QUICK_TITLE })).toBeVisible();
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

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Resolves a label/value row in a definition list by its exact dt label. */
function row(region: Locator, label: string) {
  return region
    .locator("dt")
    .filter({ hasText: new RegExp(`^${escapeRegExp(label)}$`) })
    .locator("..");
}

test.beforeEach(() => {
  resetE2eDatabase();
});

test.describe("Task Workspace Overview", () => {
  test("opens Overview from an existing Task and shows Task details, the scoring breakdown, and the chronological Audit Trail", async ({
    page,
    request,
  }) => {
    const response = await request.post("/api/tasks", {
      data: {
        title: "Overview Task",
        rawRequest: "Please capture the overview of the Task.\nSecond line of the Raw Request.",
        factorScores: scoresRecord([1, 1, 1, 1, 1, 1, 0]), // total 6 → Standard Change
      },
    });
    expect(response.status()).toBe(201);
    const created = await response.json();

    await page.goto("/");
    await page.getByRole("link", { name: /Overview Task/ }).click();
    await expect(page).toHaveURL(new RegExp(`/tasks/${created.id}$`));

    // Output Pack stays the default view; Overview sits alongside it.
    await expect(page.getByRole("tab", { name: "Output Pack" })).toHaveAttribute("aria-selected", "true");
    await expect(page.getByRole("navigation", { name: "Artifact navigator" })).toBeVisible();
    await expect(mismatchBanner(page)).toHaveCount(0);

    await page.getByRole("tab", { name: "Overview" }).click();
    await expect(page.getByRole("tab", { name: "Overview" })).toHaveAttribute("aria-selected", "true");
    await expect(page.getByRole("tab", { name: "Output Pack" })).toHaveAttribute("aria-selected", "false");
    await expect(page.getByRole("navigation", { name: "Artifact navigator" })).toHaveCount(0);

    // Task details: every Intake field, with empty optional fields shown as Not provided.
    const details = page.getByRole("region", { name: "Task details" });
    await expect(details).toBeVisible();
    for (const label of [
      "Title",
      "Raw Request",
      "Desired Outcome",
      "Requester",
      "Affected Systems & Teams",
      "Known Constraints",
    ]) {
      await expect(details.getByText(label, { exact: true })).toBeVisible();
    }
    await expect(details.getByText("Overview Task", { exact: true })).toBeVisible();
    await expect(details).toContainText("Please capture the overview of the Task.");
    await expect(details).toContainText("Second line of the Raw Request.");
    await expect(details.getByText("Not provided", { exact: true })).toHaveCount(4);

    // Visual scoring breakdown: all seven ratings with anchors, total, band, Tier Recommendation, effective Tier, override state.
    const sizing = page.getByRole("region", { name: "Right-sizing" });
    await expect(sizing).toBeVisible();
    await expect(sizing).toContainText("6 / 21");
    await expect(sizing).toContainText("6–12 → Standard Change");

    const factors = sizing.getByRole("list", { name: "Scoring Factors" });
    await expect(factors.getByRole("listitem")).toHaveCount(7);
    const expectedFactors = [
      { label: "Blast Radius", rating: "1 / 3", anchor: "Multiple components, one team" },
      { label: "Reversibility", rating: "1 / 3", anchor: "Straightforward rollback or forward-fix" },
      { label: "Data & Contract Impact", rating: "1 / 3", anchor: "Additive or internal schema/API change" },
      { label: "NFR, Security & Compliance Impact", rating: "1 / 3", anchor: "Minor performance or operability consideration" },
      { label: "Uncertainty & Novelty", rating: "1 / 3", anchor: "Familiar work with minor unknowns" },
      { label: "Dependency & Coordination", rating: "1 / 3", anchor: "One internal dependency" },
      { label: "Investment & Strategic Impact", rating: "0 / 3", anchor: "Days of effort, no strategic shift" },
    ];
    for (const [index, factor] of expectedFactors.entries()) {
      const item = factors.getByRole("listitem").nth(index);
      await expect(item).toContainText(factor.label);
      await expect(item).toContainText(factor.rating);
      await expect(item).toContainText(factor.anchor);
    }

    await expect(
      sizing.getByText("Tier Recommendation", { exact: true }).locator("..").getByText("Standard Change", { exact: true }),
    ).toBeVisible();
    await expect(
      sizing.getByText("Effective Tier", { exact: true }).locator("..").getByText("Standard Change", { exact: true }),
    ).toBeVisible();
    await expect(row(sizing, "Tier Override")).toContainText(
      "None — the effective Tier follows the Tier Recommendation.",
    );
    await expect(sizing.getByRole("button", { name: "Change tier" })).toBeVisible();

    // Audit Trail: chronological order with timestamp, event type, and details.
    const audit = page.getByRole("region", { name: "Audit Trail" });
    const events = audit.getByRole("list", { name: "Audit Trail timeline" }).getByRole("listitem");
    await expect(events).toHaveCount(2);

    const createdEvent = events.nth(0);
    await expect(createdEvent).toContainText("task_created");
    await expect(createdEvent).toContainText("Task created");
    await expect(createdEvent).toContainText("Effective Tier: Standard Change");
    await expect(createdEvent).toContainText("Tier Recommendation: Standard Change");
    await expect(createdEvent).toContainText("Total score: 6 / 21");
    await expect(createdEvent).toContainText("No initial Tier Override");
    await expect(createdEvent.locator("time")).toHaveAttribute("dateTime", created.createdAt);

    const generatedEvent = events.nth(1);
    await expect(generatedEvent).toContainText("pack_generated");
    await expect(generatedEvent).toContainText("Output Pack generated");
    await expect(generatedEvent).toContainText("Revision 1");
    await expect(generatedEvent).toContainText("Pack Tier: Standard Change");
    await expect(generatedEvent.locator("time")).toHaveAttribute("dateTime", created.createdAt);

    // Tabs are keyboard operable: arrow keys move selection between views.
    await page.getByRole("tab", { name: "Output Pack" }).focus();
    await page.keyboard.press("ArrowLeft");
    await expect(page.getByRole("tab", { name: "Overview" })).toHaveAttribute("aria-selected", "true");
    await expect(page.getByRole("tab", { name: "Overview" })).toBeFocused();

    // Overview stays usable without horizontal overflow at 375px.
    await page.setViewportSize({ width: 375, height: 812 });
    await expect(sizing.getByRole("button", { name: "Change tier" })).toBeVisible();
    const fitsViewport = await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    );
    expect(fitsViewport).toBe(true);
  });

  test("shows an initial Tier Override from Task creation in Overview and the Audit Trail without a mismatch", async ({
    page,
    request,
  }) => {
    const response = await request.post("/api/tasks", {
      data: {
        title: "Initial override Task",
        rawRequest: "Regulated work created with an initial Tier Override.",
        factorScores: scoresRecord([1, 1, 1, 1, 1, 1, 0]), // total 6 → Standard Change
        override: {
          tier: "major-implementation",
          justification: "Regulatory programme needs full governance.",
        },
      },
    });
    expect(response.status()).toBe(201);
    const created = await response.json();

    await page.goto(`/tasks/${created.id}`);
    await expect(
      page.getByRole("heading", { level: 1, name: "Initial override Task" }),
    ).toBeVisible();
    await expect(mismatchBanner(page)).toHaveCount(0);

    const status = taskStatus(page);
    await expect(status.getByText("Major Implementation", { exact: true })).toBeVisible();
    await expect(status.getByText("Tier Override", { exact: true })).toBeVisible();
    await expect(status.getByText("Pack Tier: Major Implementation")).toBeVisible();

    await page.getByRole("tab", { name: "Overview" }).click();
    const sizing = page.getByRole("region", { name: "Right-sizing" });
    await expect(sizing).toContainText("6 / 21");
    await expect(
      row(sizing, "Tier Recommendation").getByText("Standard Change", { exact: true }),
    ).toBeVisible();
    await expect(
      row(sizing, "Effective Tier").getByText("Major Implementation", { exact: true }),
    ).toBeVisible();
    const overrideRow = row(sizing, "Tier Override");
    await expect(overrideRow).toContainText("Active — Major Implementation");
    await expect(overrideRow).toContainText(
      "Justification: Regulatory programme needs full governance.",
    );

    const audit = page.getByRole("region", { name: "Audit Trail" });
    const events = audit.getByRole("list", { name: "Audit Trail timeline" }).getByRole("listitem");
    await expect(events).toHaveCount(2);
    const createdEvent = events.nth(0);
    await expect(createdEvent).toContainText("task_created");
    await expect(createdEvent).toContainText("Effective Tier: Major Implementation");
    await expect(createdEvent).toContainText("Tier Recommendation: Standard Change");
    await expect(createdEvent).toContainText("Initial Tier Override: Major Implementation");
    await expect(createdEvent).toContainText(
      "Justification: Regulatory programme needs full governance.",
    );
  });

  test("Changes to an override Tier with client validation, shows the mismatch banner across reload, then clears the override back to the Tier Recommendation", async ({
    page,
  }) => {
    await loadQuickSeed(page);
    await page.getByRole("tab", { name: "Overview" }).click();

    const details = page.getByRole("region", { name: "Task details" });
    await expect(details).toContainText("Customer Experience team");
    await expect(details).toContainText("Order Notifications");
    await expect(details.getByText("Not provided", { exact: true })).toHaveCount(0);

    let sizing = page.getByRole("region", { name: "Right-sizing" });
    await expect(sizing).toContainText("2 / 21");
    await expect(sizing).toContainText("0–5 → Quick Change");
    await expect(row(sizing, "Tier Override")).toContainText(
      "None — the effective Tier follows the Tier Recommendation.",
    );
    await expect(mismatchBanner(page)).toHaveCount(0);

    let changeTierButton = sizing.getByRole("button", { name: "Change tier" });
    await changeTierButton.click();

    const dialog = page.getByRole("dialog", { name: "Change tier" });
    await expect(dialog).toBeVisible();
    const select = dialog.getByLabel("Tier", { exact: true });
    await expect(select).toBeFocused();
    await expect(select).toHaveValue("quick-change");
    await expect(
      dialog.getByText("Tier Recommendation", { exact: true }).locator("..").getByText("Quick Change", { exact: true }),
    ).toBeVisible();
    // No justification is needed while the Tier Recommendation is selected.
    await expect(dialog.getByLabel("Justification", { exact: true })).toHaveCount(0);

    // Client-side validation: a different Tier requires non-whitespace justification.
    await select.selectOption("standard-change");
    const justification = dialog.getByLabel("Justification", { exact: true });
    await expect(justification).toBeVisible();
    await justification.fill("   \n\t  ");

    let patchRequests = 0;
    page.on("request", (request) => {
      if (request.method() === "PATCH" && request.url().includes("/tier")) {
        patchRequests += 1;
      }
    });

    await dialog.getByRole("button", { name: "Save tier" }).click();
    await expect(
      dialog.getByText("Enter a justification for the Tier Override.", { exact: true }),
    ).toBeVisible();
    await expect(justification).toHaveAttribute("aria-invalid", "true");
    await expect(dialog).toBeVisible();
    expect(patchRequests).toBe(0);

    // The inline error clears as the architect types a valid justification.
    await justification.fill("  Cross-team partner contract needs the Standard Change Artifacts.  ");
    await expect(
      dialog.getByText("Enter a justification for the Tier Override.", { exact: true }),
    ).toHaveCount(0);
    await expect(justification).not.toHaveAttribute("aria-invalid", "true");

    // Observe the loading state while the real PATCH request completes.
    let delayed = false;
    await page.route("**/api/tasks/*/tier", async (route) => {
      if (route.request().method() === "PATCH" && !delayed) {
        delayed = true;
        await new Promise((resolve) => setTimeout(resolve, 300));
      }
      await route.continue();
    });

    await dialog.getByRole("button", { name: "Save tier" }).click();
    const savingButton = dialog.getByRole("button", { name: "Saving tier…" });
    await expect(savingButton).toBeVisible();
    await expect(savingButton).toBeDisabled();
    await expect(dialog).toHaveCount(0);
    await page.unroute("**/api/tasks/*/tier");
    expect(delayed).toBe(true);
    expect(patchRequests).toBe(1);

    // Focus returns to the trigger and the live region confirms the change.
    changeTierButton = page
      .getByRole("region", { name: "Right-sizing" })
      .getByRole("button", { name: "Change tier" });
    await expect(changeTierButton).toBeFocused();
    await expect(liveAnnouncement(page)).toHaveText(
      "Tier Override set. Effective Tier: Standard Change.",
    );

    const status = taskStatus(page);
    await expect(status.getByText("Standard Change", { exact: true })).toBeVisible();
    await expect(status.getByText("Tier Override", { exact: true })).toBeVisible();
    await expect(status.getByText("Pack Tier: Quick Change")).toBeVisible();
    await expect(status.getByText("Revision 1")).toBeVisible();

    sizing = page.getByRole("region", { name: "Right-sizing" });
    const overrideRow = row(sizing, "Tier Override");
    await expect(overrideRow).toContainText("Active");
    await expect(overrideRow).toContainText("Standard Change");
    await expect(overrideRow).toContainText(
      "Justification: Cross-team partner contract needs the Standard Change Artifacts.",
    );
    await expect(
      sizing.getByText("Tier Recommendation", { exact: true }).locator("..").getByText("Quick Change", { exact: true }),
    ).toBeVisible();

    // Persistent mismatch banner explains the pack/effective Tier difference.
    let mismatch = mismatchBanner(page);
    await expect(mismatch).toBeVisible();
    await expect(mismatch).toContainText("generated for Quick Change");
    await expect(mismatch).toContainText("effective Tier is Standard Change");
    await expect(mismatch).toContainText("remains until a later Revision's pack Tier matches");
    await expect(mismatch).toContainText("Revision 1");

    let audit = page.getByRole("region", { name: "Audit Trail" });
    let events = audit.getByRole("list", { name: "Audit Trail timeline" }).getByRole("listitem");
    await expect(events).toHaveCount(3);
    const overrideEvent = events.nth(2);
    await expect(overrideEvent).toContainText("tier_overridden");
    await expect(overrideEvent).toContainText("Tier Override set");
    await expect(overrideEvent).toContainText("Quick Change → Standard Change");
    await expect(overrideEvent).toContainText(
      "Justification: Cross-team partner contract needs the Standard Change Artifacts.",
    );
    await expect(overrideEvent.locator("time")).toBeVisible();

    // The Output Pack is untouched: still Revision 1 with 8 Quick Change Artifacts, mismatch visible.
    await page.getByRole("tab", { name: "Output Pack" }).click();
    await expect(page.getByRole("navigation", { name: "Artifact navigator" }).getByRole("button")).toHaveCount(8);
    await expect(page.getByRole("heading", { level: 1, name: "Task Brief" })).toBeVisible();
    await expect(mismatch).toBeVisible();
    await page.getByRole("navigation", { name: "Artifact navigator" }).getByRole("button").nth(1).click();
    await expect(page.getByRole("region", { name: /Artifact/ })).toContainText("Total score: 2 / 21");
    await expect(mismatch).toBeVisible();

    // Reload: mismatch, override state, and Audit Trail persist.
    await page.reload();
    await expect(page.getByRole("heading", { level: 1, name: QUICK_TITLE })).toBeVisible();
    mismatch = mismatchBanner(page);
    await expect(mismatch).toBeVisible();
    await expect(taskStatus(page).getByText("Standard Change", { exact: true })).toBeVisible();
    await expect(taskStatus(page).getByText("Tier Override", { exact: true })).toBeVisible();
    await expect(taskStatus(page).getByText("Pack Tier: Quick Change")).toBeVisible();
    await expect(taskStatus(page).getByText("Revision 1")).toBeVisible();

    // Clear the Tier Override by selecting the Tier Recommendation again.
    await page.getByRole("tab", { name: "Overview" }).click();
    sizing = page.getByRole("region", { name: "Right-sizing" });
    changeTierButton = sizing.getByRole("button", { name: "Change tier" });
    await changeTierButton.click();
    const clearDialog = page.getByRole("dialog", { name: "Change tier" });
    await expect(clearDialog).toBeVisible();
    const clearSelect = clearDialog.getByLabel("Tier", { exact: true });
    await expect(clearSelect).toHaveValue("standard-change");
    await expect(clearDialog.getByLabel("Justification", { exact: true })).toHaveValue(
      "Cross-team partner contract needs the Standard Change Artifacts.",
    );
    await expect(
      clearDialog.getByText("Tier Recommendation", { exact: true }).locator("..").getByText("Quick Change", { exact: true }),
    ).toBeVisible();

    await clearSelect.selectOption("quick-change");
    await expect(clearDialog.getByLabel("Justification", { exact: true })).toHaveCount(0);
    await expect(clearDialog).toContainText("clears the current Tier Override");
    await clearDialog.getByRole("button", { name: "Save tier" }).click();
    await expect(clearDialog).toHaveCount(0);
    await expect(changeTierButton).toBeFocused();
    await expect(liveAnnouncement(page)).toHaveText(
      "Tier Override cleared. Effective Tier: Quick Change.",
    );

    sizing = page.getByRole("region", { name: "Right-sizing" });
    await expect(row(sizing, "Tier Override")).toContainText(
      "None — the effective Tier follows the Tier Recommendation.",
    );
    const clearedStatus = taskStatus(page);
    await expect(clearedStatus.getByText("Tier Override", { exact: true })).toHaveCount(0);
    await expect(clearedStatus.getByText("Quick Change", { exact: true })).toBeVisible();
    await expect(clearedStatus.getByText("Pack Tier: Quick Change")).toBeVisible();
    await expect(mismatchBanner(page)).toHaveCount(0);

    audit = page.getByRole("region", { name: "Audit Trail" });
    events = audit.getByRole("list", { name: "Audit Trail timeline" }).getByRole("listitem");
    await expect(events).toHaveCount(4);
    const clearedEvent = events.nth(3);
    await expect(clearedEvent).toContainText("tier_override_cleared");
    await expect(clearedEvent).toContainText("Tier Override cleared");
    await expect(clearedEvent).toContainText("Standard Change → Quick Change");
    await expect(clearedEvent).toContainText("Tier Recommendation");
    await expect(clearedEvent.locator("time")).toBeVisible();

    // Reload: cleared override and Audit Trail persist, and no mismatch banner returns.
    await page.reload();
    await expect(page.getByRole("heading", { level: 1, name: QUICK_TITLE })).toBeVisible();
    await expect(mismatchBanner(page)).toHaveCount(0);
    await expect(taskStatus(page).getByText("Quick Change", { exact: true })).toBeVisible();
    await expect(taskStatus(page).getByText("Tier Override", { exact: true })).toHaveCount(0);
    await page.getByRole("tab", { name: "Overview" }).click();
    const auditAfterReload = page.getByRole("region", { name: "Audit Trail" });
    const eventsAfterReload = auditAfterReload
      .getByRole("list", { name: "Audit Trail timeline" })
      .getByRole("listitem");
    await expect(eventsAfterReload).toHaveCount(4);
    await expect(eventsAfterReload.nth(3)).toContainText("tier_override_cleared");
    await expect(
      row(page.getByRole("region", { name: "Right-sizing" }), "Tier Override"),
    ).toContainText("None — the effective Tier follows the Tier Recommendation.");
  });

  test("shows server validation errors inline in the Change tier dialog, handles general failures, and closes on Escape returning focus", async ({
    page,
  }) => {
    await loadQuickSeed(page);
    await page.getByRole("tab", { name: "Overview" }).click();

    const sizing = page.getByRole("region", { name: "Right-sizing" });
    const trigger = sizing.getByRole("button", { name: "Change tier" });
    await trigger.click();
    const dialog = page.getByRole("dialog", { name: "Change tier" });
    await expect(dialog).toBeVisible();

    await dialog.getByLabel("Tier", { exact: true }).selectOption("major-implementation");
    const justification = dialog.getByLabel("Justification", { exact: true });
    await justification.fill("Valid override justification.");

    // Server rejects with a structured 400: the error renders inline on the field.
    await page.route("**/api/tasks/*/tier", async (route) => {
      if (route.request().method() !== "PATCH") {
        await route.continue();
        return;
      }
      await route.fulfill({
        status: 400,
        contentType: "application/json",
        body: JSON.stringify({
          code: "VALIDATION_ERROR",
          message: "The Tier change contains invalid or missing fields.",
          fields: { justification: "Enter a justification for the Tier Override." },
        }),
      });
    });
    await dialog.getByRole("button", { name: "Save tier" }).click();
    await expect(
      dialog.getByText("Enter a justification for the Tier Override.", { exact: true }),
    ).toBeVisible();
    await expect(justification).toHaveAttribute("aria-invalid", "true");
    await expect(justification).toBeFocused();
    await expect(dialog.getByRole("button", { name: "Save tier" })).toBeEnabled();
    await expect(dialog).toBeVisible();

    // A general server failure keeps the dialog open with an alert and re-enables saving.
    await page.unroute("**/api/tasks/*/tier");
    await page.route("**/api/tasks/*/tier", async (route) => {
      if (route.request().method() !== "PATCH") {
        await route.continue();
        return;
      }
      await route.fulfill({
        status: 500,
        contentType: "application/json",
        body: JSON.stringify({ code: "INTERNAL_ERROR", message: "An unexpected error occurred." }),
      });
    });
    await justification.fill("Updated override justification.");
    await dialog.getByRole("button", { name: "Save tier" }).click();
    await expect(dialog.getByRole("alert")).toContainText("An unexpected error occurred.");
    await expect(dialog.getByRole("button", { name: "Save tier" })).toBeEnabled();
    await expect(dialog).toBeVisible();
    await page.unroute("**/api/tasks/*/tier");

    // Escape closes the dialog, returns focus to the trigger, and leaves the Task unchanged.
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(trigger).toBeFocused();
    await expect(mismatchBanner(page)).toHaveCount(0);
    await expect(
      page.getByRole("region", { name: "Audit Trail" }).getByRole("listitem"),
    ).toHaveCount(2);
  });
});

test.describe("PATCH /api/tasks/:id/tier HTTP contract", () => {
  async function createQuickTask(request: APIRequestContext) {
    const response = await request.post("/api/tasks", {
      data: {
        title: "Tier change API Task",
        rawRequest: "A Quick Change Task used to exercise PATCH tier.",
        factorScores: scoresRecord([1, 0, 1, 0, 0, 0, 0]), // total 2 → Quick Change
      },
    });
    expect(response.status()).toBe(201);
    return response.json();
  }

  test("validates strictly with structured 400 field details, returns 404 for an unknown Task, sets/clears overrides with Audit Trail events, creates no Revision, and keeps no-ops idempotent", async ({
    request,
  }) => {
    const created = await createQuickTask(request);
    const initialDetailResponse = await request.get(`/api/tasks/${created.id}`);
    expect(initialDetailResponse.status()).toBe(200);
    const initial = await initialDetailResponse.json();

    const invalidCases: Array<{ name: string; data: unknown; fields: string[] }> = [
      { name: "empty body", data: {}, fields: ["tier"] },
      { name: "invalid Tier", data: { tier: "enterprise", justification: "Scope." }, fields: ["tier"] },
      { name: "missing justification for a different Tier", data: { tier: "standard-change" }, fields: ["justification"] },
      {
        name: "whitespace-only justification for a different Tier",
        data: { tier: "major-implementation", justification: "  \n\t " },
        fields: ["justification"],
      },
      {
        name: "non-string justification",
        data: { tier: "standard-change", justification: 42 },
        fields: ["justification"],
      },
      {
        name: "unknown field",
        data: { tier: "standard-change", justification: "Cross-team.", extra: true },
        fields: ["extra"],
      },
    ];

    for (const testCase of invalidCases) {
      const response = await request.patch(`/api/tasks/${created.id}/tier`, { data: testCase.data });
      expect(response.status(), testCase.name).toBe(400);
      const error = await response.json();
      expect(error.code, testCase.name).toBe("VALIDATION_ERROR");
      expect(typeof error.message, testCase.name).toBe("string");
      expect(Object.keys(error.fields ?? {}).sort(), testCase.name).toEqual([...testCase.fields].sort());
      for (const field of testCase.fields) {
        expect(error.fields[field], `${testCase.name} → ${field}`).toBeTruthy();
      }
    }

    const malformed = await request.patch(`/api/tasks/${created.id}/tier`, {
      headers: { "Content-Type": "application/json" },
      data: "{ not json",
    });
    expect(malformed.status()).toBe(400);
    expect(await malformed.json()).toMatchObject({
      code: "VALIDATION_ERROR",
      fields: { body: expect.any(String) },
    });

    const nonObject = await request.patch(`/api/tasks/${created.id}/tier`, { data: ["standard-change"] });
    expect(nonObject.status()).toBe(400);
    expect(await nonObject.json()).toMatchObject({
      code: "VALIDATION_ERROR",
      fields: { body: expect.any(String) },
    });

    const unknownTaskResponse = await request.patch("/api/tasks/does-not-exist/tier", {
      data: { tier: "standard-change", justification: "Cross-team scope." },
    });
    expect(unknownTaskResponse.status()).toBe(404);
    expect(await unknownTaskResponse.json()).toEqual({
      code: "NOT_FOUND",
      message: expect.any(String),
    });

    // Nothing above changed the Task.
    expect(await (await request.get(`/api/tasks/${created.id}`)).json()).toEqual(initial);

    // Set a Tier Override with surrounding whitespace: trimmed, recorded, no new Revision.
    const overrideResponse = await request.patch(`/api/tasks/${created.id}/tier`, {
      data: {
        tier: "standard-change",
        justification: "  Cross-team partner contract needs the Standard Artifacts.  ",
      },
    });
    expect(overrideResponse.status()).toBe(200);
    const overridden = await overrideResponse.json();
    expect(overridden).toMatchObject({
      id: created.id,
      tierRecommendation: "quick-change",
      tierOverride: {
        tier: "standard-change",
        justification: "Cross-team partner contract needs the Standard Artifacts.",
        decidedAt: expect.any(String),
      },
      effectiveTier: "standard-change",
      latestRevisionNumber: 1,
      packTierMismatch: true,
      updatedAt: expect.any(String),
      createdAt: initial.createdAt,
    });
    expect(overridden.updatedAt).not.toBe(initial.updatedAt);
    expect(overridden.latestRevision).toEqual(initial.latestRevision);
    expect(overridden.revisions).toEqual(initial.revisions);
    expect(overridden.latestRevision.packTier).toBe("quick-change");
    expect(overridden.latestRevision.artifacts).toEqual(initial.latestRevision.artifacts);
    expect(overridden.auditTrail.map((event: { type: string }) => event.type)).toEqual([
      "task_created",
      "pack_generated",
      "tier_overridden",
    ]);
    expect(overridden.auditTrail[2]).toMatchObject({
      revisionNumber: null,
      timestamp: overridden.updatedAt,
      details: {
        fromTier: "quick-change",
        toTier: "standard-change",
        justification: "Cross-team partner contract needs the Standard Artifacts.",
      },
    });

    // Re-sending the identical override state is a pure no-op.
    const identicalResponse = await request.patch(`/api/tasks/${created.id}/tier`, {
      data: {
        tier: "standard-change",
        justification: "Cross-team partner contract needs the Standard Artifacts.",
      },
    });
    expect(identicalResponse.status()).toBe(200);
    expect(await identicalResponse.json()).toEqual(overridden);

    // The summary reports the effective Tier and override flag, while packTier stays the latest Revision's pack Tier.
    const summaryAfterOverride = (
      (await (await request.get("/api/tasks")).json()) as Array<{
        id: string;
        effectiveTier: string;
        tierRecommendation: string;
        hasOverride: boolean;
        latestRevisionNumber: number;
        packTier: string;
        updatedAt: string;
      }>
    ).find((task) => task.id === created.id);
    expect(summaryAfterOverride).toMatchObject({
      id: created.id,
      effectiveTier: "standard-change",
      tierRecommendation: "quick-change",
      hasOverride: true,
      latestRevisionNumber: 1,
      packTier: "quick-change",
      updatedAt: overridden.updatedAt,
    });

    // Selecting the Tier Recommendation clears the override and records tier_override_cleared.
    const clearResponse = await request.patch(`/api/tasks/${created.id}/tier`, {
      data: { tier: "quick-change" },
    });
    expect(clearResponse.status()).toBe(200);
    const cleared = await clearResponse.json();
    expect(cleared).toMatchObject({
      id: created.id,
      tierOverride: null,
      effectiveTier: "quick-change",
      tierRecommendation: "quick-change",
      latestRevisionNumber: 1,
      packTierMismatch: false,
      createdAt: initial.createdAt,
    });
    expect(cleared.updatedAt).not.toBe(overridden.updatedAt);
    expect(cleared.latestRevision).toEqual(initial.latestRevision);
    expect(cleared.revisions).toEqual(initial.revisions);
    expect(cleared.auditTrail.map((event: { type: string }) => event.type)).toEqual([
      "task_created",
      "pack_generated",
      "tier_overridden",
      "tier_override_cleared",
    ]);
    expect(cleared.auditTrail[3]).toMatchObject({
      revisionNumber: null,
      timestamp: cleared.updatedAt,
      details: { fromTier: "standard-change", toTier: "quick-change" },
    });

    // Sending the recommendation with no override is a pure no-op: no event, updatedAt unchanged.
    const noopResponse = await request.patch(`/api/tasks/${created.id}/tier`, {
      data: { tier: "quick-change" },
    });
    expect(noopResponse.status()).toBe(200);
    expect(await noopResponse.json()).toEqual(cleared);

    const listAfterClear = await (await request.get("/api/tasks")).json();
    expect(listAfterClear).toHaveLength(1);
    expect(listAfterClear[0]).toMatchObject({
      id: created.id,
      effectiveTier: "quick-change",
      hasOverride: false,
      packTier: "quick-change",
      updatedAt: cleared.updatedAt,
    });
  });
});
