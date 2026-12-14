import { expect, test } from "@playwright/test";

import { resetE2eDatabase } from "./support/database";

const SEED_TITLE = "Add delivery-window to click-and-collect confirmation email";

const SEED_EXAMPLES = [
  {
    key: "quick-change",
    title: SEED_TITLE,
    tier: "quick-change",
    totalScore: 2,
  },
  {
    key: "standard-change",
    title: "Expose real-time stock availability to partner marketplace API",
    tier: "standard-change",
    totalScore: 11,
  },
  {
    key: "major-implementation",
    title: "Launch usage-based subscription billing in a new region",
    tier: "major-implementation",
    totalScore: 20,
  },
] as const;

// The Playwright run shares one temporary database, so each test starts from a
// clean state regardless of which spec file ran before it.
test.beforeEach(() => {
  resetE2eDatabase();
});

const CORE_ARTIFACTS = [
  { key: "task-brief", title: "Task Brief" },
  { key: "sizing-rationale", title: "Sizing Rationale" },
  { key: "impact-checklist", title: "Impact Checklist" },
  { key: "affected-components-owners", title: "Affected Components & Owners" },
  { key: "acceptance-criteria", title: "Acceptance Criteria" },
  { key: "implementation-checklist", title: "Implementation Checklist" },
  { key: "decision-note", title: "Lightweight Decision Note" },
  { key: "review-checklist", title: "PR & Review Checklist" },
] as const;

const CORE_ARTIFACT_TITLES = CORE_ARTIFACTS.map((artifact) => artifact.title);

test.describe("Walking skeleton — Quick Change Seed Example to readable Output Pack", () => {
  test("shows the empty dashboard, loads the Quick Change Seed Example into eight Core Artifacts, and reopens the Task", async ({
    page,
  }) => {
    await page.goto("/");

    await expect(page).toHaveTitle(/Domain Architect Workbench/);
    await expect(page.getByRole("link", { name: /Domain Architect Workbench/i })).toBeVisible();
    await expect(page.getByRole("button", { name: /switch to (dark|light) theme/i })).toBeVisible();
    await expect(page.getByText("AI unavailable")).toBeVisible();

    await expect(page.getByRole("heading", { name: "No Tasks on the desk yet" })).toBeVisible();
    await expect(page.getByText("Load the Quick Change Seed Example", { exact: false })).toBeVisible();

    await page.getByRole("button", { name: "Load example" }).click();
    const menuItem = page.getByRole("menuitem", { name: new RegExp(SEED_TITLE) });
    await expect(menuItem).toBeVisible();
    await expect(menuItem).toContainText("Quick Change");
    await expect(menuItem).toContainText("2 / 21");
    await menuItem.click();

    await expect(page).toHaveURL(/\/tasks\/[0-9a-f-]+$/i);
    await expect(page.getByRole("heading", { level: 1, name: SEED_TITLE })).toBeVisible();
    await expect(page.getByText("Quick Change").first()).toBeVisible();
    await expect(page.getByText("Revision 1").first()).toBeVisible();

    const navigator = page.getByRole("navigation", { name: "Artifact navigator" });
    await expect(navigator).toBeVisible();
    await expect(navigator.getByRole("heading", { name: "Core" })).toBeVisible();
    await expect(navigator.getByRole("heading", { name: "Standard" })).toHaveCount(0);
    await expect(navigator.getByRole("heading", { name: "Major" })).toHaveCount(0);

    const artifactButtons = navigator.getByRole("button");
    await expect(artifactButtons).toHaveCount(8);
    for (const [index, title] of CORE_ARTIFACT_TITLES.entries()) {
      await expect(artifactButtons.nth(index)).toContainText(String(index + 1).padStart(2, "0"));
      await expect(artifactButtons.nth(index)).toContainText(title);
    }
    await expect(artifactButtons.nth(0)).toHaveAttribute("aria-current", "true");

    const artifactPane = page.getByRole("region", { name: /Artifact/ });
    await expect(artifactPane).toBeVisible();
    await expect(artifactPane.getByText("01", { exact: true })).toBeVisible();
    await expect(artifactPane.getByText("task-brief", { exact: true })).toBeVisible();
    await expect(artifactPane.getByText("Core", { exact: true })).toBeVisible();
    await expect(artifactPane.getByRole("heading", { level: 1, name: "Task Brief" })).toBeVisible();
    await expect(artifactPane.getByRole("heading", { level: 2, name: "Request Summary" })).toBeVisible();
    await expect(
      artifactPane.getByText("Customers who choose click-and-collect receive an order confirmation email"),
    ).toBeVisible();

    // GFM table preview in Sizing Rationale
    await artifactButtons.nth(1).click();
    await expect(artifactButtons.nth(1)).toHaveAttribute("aria-current", "true");
    await expect(artifactButtons.nth(0)).not.toHaveAttribute("aria-current", "true");
    await expect(artifactPane.getByRole("heading", { level: 1, name: "Sizing Rationale" })).toBeVisible();
    await expect(artifactPane.getByRole("table")).toBeVisible();
    await expect(artifactPane.getByText("2 / 21").first()).toBeVisible();
    await expect(artifactPane.getByText("Tier Recommendation: Quick Change")).toBeVisible();
    await expect(artifactPane.getByText("No Tier Override.")).toBeVisible();

    // GFM task lists preview in Implementation Checklist
    await artifactButtons.nth(5).click();
    await expect(artifactPane.getByRole("heading", { level: 1, name: "Implementation Checklist" })).toBeVisible();
    await expect(artifactPane.getByRole("checkbox").first()).toBeVisible();
    await expect(artifactPane.getByRole("checkbox").first()).toBeDisabled();

    // Back to the dashboard and reopen the Task
    await page.getByRole("link", { name: /Back to dashboard/i }).click();
    await expect(page).toHaveURL(/\/$/);
    const taskLink = page.getByRole("link", { name: new RegExp(SEED_TITLE) });
    await expect(taskLink).toBeVisible();
    await expect(taskLink).toContainText("Quick Change");
    await expect(taskLink).toContainText("Revision 1");
    await expect(taskLink).toContainText("None");

    await taskLink.click();
    await expect(page).toHaveURL(/\/tasks\/[0-9a-f-]+$/i);
    await expect(page.getByRole("heading", { level: 1, name: SEED_TITLE })).toBeVisible();
    await expect(
      page.getByRole("navigation", { name: "Artifact navigator" }).getByRole("button"),
    ).toHaveCount(8);
  });

  test("theme follows system preference on first visit, persists the toggle across reloads, and uses drafting-desk tokens", async ({
    browser,
  }) => {
    const darkContext = await browser.newContext({ colorScheme: "dark" });
    const darkPage = await darkContext.newPage();
    await darkPage.goto("/");

    const readTheme = () =>
      darkPage.evaluate(() => {
        const root = document.documentElement;
        const heading = document.querySelector("h1");
        return {
          isDark: root.classList.contains("dark"),
          paper: getComputedStyle(root).getPropertyValue("--paper").trim(),
          bodyBackground: getComputedStyle(document.body).backgroundColor,
          bodyColor: getComputedStyle(document.body).color,
          headingFont: heading ? getComputedStyle(heading).fontFamily : "",
        };
      });

    const darkTheme = await readTheme();
    expect(darkTheme.isDark).toBe(true);
    expect(darkTheme.paper).toBe("#12171d");
    expect(darkTheme.bodyBackground).toBe("rgb(18, 23, 29)");
    expect(darkTheme.headingFont).toContain("Newsreader Variable");
    await expect(darkPage.getByRole("button", { name: "Switch to light theme" })).toBeVisible();

    await darkPage.getByRole("button", { name: "Switch to light theme" }).click();
    const lightTheme = await readTheme();
    expect(lightTheme.isDark).toBe(false);
    expect(lightTheme.paper).toBe("#f4eee2");
    expect(lightTheme.bodyBackground).toBe("rgb(244, 238, 226)");
    expect(lightTheme.bodyBackground).not.toBe(darkTheme.bodyBackground);
    await expect(darkPage.getByRole("button", { name: "Switch to dark theme" })).toBeVisible();

    await darkPage.reload();
    expect((await readTheme()).isDark).toBe(false);
    await expect(darkPage.getByRole("button", { name: "Switch to dark theme" })).toBeVisible();

    await darkPage.getByRole("button", { name: "Switch to dark theme" }).click();
    expect((await readTheme()).isDark).toBe(true);
    await darkPage.reload();
    expect((await readTheme()).isDark).toBe(true);
    await darkContext.close();

    const lightContext = await browser.newContext({ colorScheme: "light" });
    const lightPage = await lightContext.newPage();
    await lightPage.goto("/");
    await expect(lightPage.locator("html")).not.toHaveClass(/dark/);
    await expect(lightPage.getByRole("button", { name: "Switch to dark theme" })).toBeVisible();
    await lightContext.close();
  });

  test("mobile viewport uses an Artifact picker dialog with Escape returning focus", async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width: 375, height: 812 } });
    const page = await context.newPage();
    await page.goto("/");

    await page.getByRole("button", { name: "Load example" }).click();
    await page.getByRole("menuitem", { name: new RegExp(SEED_TITLE) }).click();
    await expect(page).toHaveURL(/\/tasks\/[0-9a-f-]+$/i);
    await expect(page.getByRole("heading", { level: 1, name: "Task Brief" })).toBeVisible();
    await expect(page.getByRole("navigation", { name: "Artifact navigator" })).toBeHidden();

    const picker = page.getByRole("button", { name: /Task Brief/ });
    await picker.click();
    const dialog = page.getByRole("dialog", { name: "Artifacts" });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole("heading", { name: "Core" })).toBeVisible();
    await expect(dialog.getByRole("button", { name: /Review Checklist/ })).toBeVisible();

    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(picker).toBeFocused();

    await picker.click();
    await dialog.getByRole("button", { name: /Sizing Rationale/ }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByRole("heading", { level: 1, name: "Sizing Rationale" })).toBeVisible();
    await expect(page.getByRole("table")).toBeVisible();

    const fitsViewport = await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    );
    expect(fitsViewport).toBe(true);
    await context.close();
  });

  test("HTTP API exposes Seed Examples, Tasks, Task detail, and stable error bodies", async ({
    request,
  }) => {
    const aiResponse = await request.get("/api/ai/status");
    expect(aiResponse.status()).toBe(200);
    expect(await aiResponse.json()).toEqual({ available: false, model: null });

    const examplesResponse = await request.get("/api/examples");
    expect(examplesResponse.status()).toBe(200);
    expect(await examplesResponse.json()).toEqual(SEED_EXAMPLES);

    const loadResponse = await request.post("/api/examples/quick-change/load");
    expect(loadResponse.status()).toBe(201);
    const detail = await loadResponse.json();
    expect(detail).toMatchObject({
      title: SEED_TITLE,
      totalScore: 2,
      tierRecommendation: "quick-change",
      tierOverride: null,
      effectiveTier: "quick-change",
      latestRevisionNumber: 1,
      packTierMismatch: false,
    });
    expect(detail.latestRevision).toMatchObject({
      number: 1,
      source: "generated",
      baseRevisionNumber: null,
      packTier: "quick-change",
    });
    expect(detail.latestRevision.artifacts).toHaveLength(8);
    expect(
      detail.latestRevision.artifacts.map(
        (artifact: { key: string; title: string; group: string; position: number }) => ({
          key: artifact.key,
          title: artifact.title,
          group: artifact.group,
          position: artifact.position,
        }),
      ),
    ).toEqual(
      CORE_ARTIFACTS.map((artifact, index) => ({
        ...artifact,
        group: "core",
        position: index + 1,
      })),
    );
    expect(detail.revisions).toHaveLength(1);
    expect(detail.auditTrail.map((event: { type: string }) => event.type)).toEqual([
      "task_created",
      "pack_generated",
    ]);

    const tasksResponse = await request.get("/api/tasks");
    expect(tasksResponse.status()).toBe(200);
    const tasks = (await tasksResponse.json()) as Array<{
      id: string;
      title: string;
      effectiveTier: string;
      tierRecommendation: string;
      hasOverride: boolean;
      latestRevisionNumber: number;
      packTier: string;
      updatedAt: string;
    }>;
    expect(tasks.find((task) => task.id === detail.id)).toMatchObject({
      id: detail.id,
      title: SEED_TITLE,
      effectiveTier: "quick-change",
      tierRecommendation: "quick-change",
      hasOverride: false,
      latestRevisionNumber: 1,
      packTier: "quick-change",
    });
    const updatedAt = tasks.map((task) => task.updatedAt);
    expect([...updatedAt].sort().reverse()).toEqual(updatedAt);

    const detailResponse = await request.get(`/api/tasks/${detail.id}`);
    expect(detailResponse.status()).toBe(200);
    expect(await detailResponse.json()).toEqual(detail);

    const unknownTaskResponse = await request.get("/api/tasks/does-not-exist");
    expect(unknownTaskResponse.status()).toBe(404);
    expect(await unknownTaskResponse.json()).toEqual({
      code: "NOT_FOUND",
      message: expect.any(String),
    });

    const unknownExampleResponse = await request.post("/api/examples/not-a-seed/load");
    expect(unknownExampleResponse.status()).toBe(404);
    expect(await unknownExampleResponse.json()).toEqual({
      code: "NOT_FOUND",
      message: expect.any(String),
    });
  });
});
