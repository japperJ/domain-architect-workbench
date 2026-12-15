import { expect, test, type Page } from "@playwright/test";

import { contrastRatioOfRgb, parseCssRgb } from "../support/contrast";
import { resetE2eDatabase } from "./support/database";
import { contrastIssuesFor, installContrastHelpers } from "./support/contrast";

const MAJOR_TITLE = "Launch usage-based subscription billing in a new region";

const FACTOR_KEYS = [
  "blastRadius",
  "reversibility",
  "dataContractImpact",
  "nfrSecurityCompliance",
  "uncertaintyNovelty",
  "dependencyCoordination",
  "investmentStrategicImpact",
] as const;

const THEMES = [
  { name: "light", systemScheme: "light", bodyBackground: "rgb(244, 238, 226)" },
  { name: "dark", systemScheme: "dark", bodyBackground: "rgb(18, 23, 29)" },
] as const;

async function createSeedTasks(request: import("@playwright/test").APIRequestContext) {
  for (const key of ["quick-change", "standard-change", "major-implementation"]) {
    const response = await request.post(`/api/examples/${key}/load`);
    expect(response.status()).toBe(201);
  }
}

async function expectThemeAndBackgroundBeforeHydration(
  page: Page,
  expected: "light" | "dark",
): Promise<void> {
  // JavaScript chunks are deliberately delayed by the caller, so this runs
  // after the inline <head> theme script and before React hydrates.
  const state = await page.evaluate(() => ({
    dark: document.documentElement.classList.contains("dark"),
    background: getComputedStyle(document.body).backgroundColor,
  }));
  expect(state.dark).toBe(expected === "dark");
  const expectedBackground =
    expected === "dark" ? "rgb(18, 23, 29)" : "rgb(244, 238, 226)";
  expect(state.background).toBe(expectedBackground);
}

test.beforeEach(() => {
  resetE2eDatabase();
});

test.describe("Theme completeness, system preference, and contrast", () => {
  test("follows the emulated system preference on first visit and persists toggles across reloads before hydration", async ({
    browser,
  }) => {
    for (const theme of THEMES) {
      const context = await browser.newContext({ colorScheme: theme.systemScheme });
      const page = await context.newPage();
      const pageErrors: string[] = [];
      page.on("pageerror", (error) => pageErrors.push(error.message));

      // Hold every client JS chunk so the first assertions observe the page
      // before hydration, proving the theme is applied before first paint.
      await page.route("**/_next/static/chunks/**", async (route) => {
        const url = route.request().url();
        if (url.endsWith(".js")) {
          await new Promise((resolve) => setTimeout(resolve, 900));
        }
        await route.continue();
      });

      await page.goto("/", { waitUntil: "domcontentloaded" });
      await expectThemeAndBackgroundBeforeHydration(page, theme.name);

      // The server-rendered toggle is visible before hydration, so wait for the
      // delayed client chunks before clicking it.
      const waitForHydration = async () => {
        await page.waitForLoadState("networkidle");
        await page.waitForTimeout(150);
      };
      await waitForHydration();

      // Confirm the hydrated header toggle reflects the theme.
      const toggleName = theme.name === "dark" ? "Switch to light theme" : "Switch to dark theme";
      const toggle = page.getByRole("button", { name: toggleName });
      await expect(toggle).toBeVisible();

      // Toggling applies the other theme, stores it, and survives reload with
      // the correct class and body background before hydration.
      const other = theme.name === "dark" ? "light" : "dark";
      // The toggle's accessible name describes the action it will perform.
      const otherToggleName = other === "dark" ? "Switch to light theme" : "Switch to dark theme";
      await toggle.click();
      if (other === "dark") {
        await expect(page.locator("html")).toHaveClass(/dark/);
      } else {
        await expect(page.locator("html")).not.toHaveClass(/dark/);
      }
      expect(await page.evaluate((key) => window.localStorage.getItem(key), "daw-theme")).toBe(
        other,
      );
      await expect(page.getByRole("button", { name: otherToggleName })).toBeVisible();

      await page.reload({ waitUntil: "domcontentloaded" });
      await expectThemeAndBackgroundBeforeHydration(page, other);
      await waitForHydration();
      await expect(page.getByRole("button", { name: otherToggleName })).toBeVisible();

      // Switching back persists too, regardless of the original system preference.
      await page.getByRole("button", { name: otherToggleName }).click();
      await expect(page.getByRole("button", { name: toggleName })).toBeVisible();
      await page.reload({ waitUntil: "domcontentloaded" });
      await expectThemeAndBackgroundBeforeHydration(page, theme.name);
      await waitForHydration();
      await expect(page.getByRole("button", { name: toggleName })).toBeVisible();
      expect(pageErrors).toEqual([]);
      await context.close();
    }
  });

  test("follows live system theme changes until the architect chooses a theme", async ({
    browser,
  }) => {
    const context = await browser.newContext({ colorScheme: "light" });
    const page = await context.newPage();
    await page.goto("/");
    await expect(page.locator("html")).not.toHaveClass(/dark/);
    await page.emulateMedia({ colorScheme: "dark" });
    await expect(page.locator("html")).toHaveClass(/dark/);
    await expect(page.getByRole("button", { name: "Switch to light theme" })).toBeVisible();
    await page.emulateMedia({ colorScheme: "light" });
    await expect(page.locator("html")).not.toHaveClass(/dark/);

    // Once the architect toggles explicitly, system changes no longer override it.
    await page.getByRole("button", { name: "Switch to dark theme" }).click();
    await page.emulateMedia({ colorScheme: "light" });
    await expect(page.locator("html")).toHaveClass(/dark/);
    await context.close();
  });

  test("clears a temporary toggle override when another tab changes the theme and keeps the toggle and Mermaid in sync", async ({
    browser,
    request,
  }) => {
    await createSeedTasks(request);
    const context = await browser.newContext({ colorScheme: "light" });
    const pageA = await context.newPage();
    const pageB = await context.newPage();
    const pageErrors: string[] = [];
    pageA.on("pageerror", (error) => pageErrors.push(error.message));
    pageB.on("pageerror", (error) => pageErrors.push(error.message));

    await pageA.goto("/");
    await pageA.getByRole("link", { name: new RegExp(MAJOR_TITLE) }).click();
    await expect(pageA.getByRole("heading", { level: 1, name: MAJOR_TITLE })).toBeVisible();
    const navigator = pageA.getByRole("navigation", { name: "Artifact navigator" });
    const pane = pageA.getByRole("region", { name: /^Artifact: / });
    await navigator.getByRole("button", { name: /Context Map/ }).click();
    await expect(
      pane.getByRole("heading", { level: 1, name: "Bounded Context & Context Map" }),
    ).toBeVisible();
    const figure = pane.locator("[data-mermaid-diagram]").first();
    await expect(figure).toHaveAttribute("data-mermaid-status", "ready", { timeout: 20_000 });
    await expect(figure).toHaveAttribute("data-mermaid-theme", "light");

    // Tab A toggles light → dark (creating the temporary override).
    await pageA.getByRole("button", { name: "Switch to dark theme" }).click();
    await expect(pageA.locator("html")).toHaveClass(/dark/);
    await expect(pageA.getByRole("button", { name: "Switch to light theme" })).toBeVisible();
    await expect(figure).toHaveAttribute("data-mermaid-theme", "dark");

    // Tab B shares localStorage and switches the stored theme back to light.
    await pageB.goto("/");
    await expect(pageB.getByRole("button", { name: "Switch to light theme" })).toBeVisible();
    await pageB.getByRole("button", { name: "Switch to light theme" }).click();
    await expect(pageB.locator("html")).not.toHaveClass(/dark/);
    await expect(pageB.getByRole("button", { name: "Switch to dark theme" })).toBeVisible();

    // Tab A must follow the store/document theme in its class, toggle, and Mermaid.
    await expect(pageA.locator("html")).not.toHaveClass(/dark/);
    await expect(pageA.getByRole("button", { name: "Switch to dark theme" })).toBeVisible();
    await expect(figure).toHaveAttribute("data-mermaid-theme", "light");
    await expect(figure).toHaveAttribute("data-mermaid-status", "ready", { timeout: 20_000 });

    // The next toggle in tab A visibly switches back to dark.
    await pageA.getByRole("button", { name: "Switch to dark theme" }).click();
    await expect(pageA.locator("html")).toHaveClass(/dark/);
    await expect(pageA.getByRole("button", { name: "Switch to light theme" })).toBeVisible();
    await expect(figure).toHaveAttribute("data-mermaid-theme", "dark");
    await expect(figure).toHaveAttribute("data-mermaid-status", "ready", { timeout: 20_000 });
    expect(
      await pageA.evaluate((key) => window.localStorage.getItem(key), "daw-theme"),
    ).toBe("dark");

    expect(pageErrors).toEqual([]);
    await context.close();
  });

  for (const theme of THEMES) {
    test(`meets WCAG AA contrast on key surfaces in the ${theme.name} theme`, async ({
      page,
      request,
    }) => {
      test.setTimeout(120_000);
      await createSeedTasks(request);
      await installContrastHelpers(page);

      const context = page.context();
      await context.grantPermissions(["clipboard-read", "clipboard-write"]);
      await page.emulateMedia({ colorScheme: theme.systemScheme });

      const expectClean = async (label: string) => {
        await page.waitForTimeout(150);
        const issues = await contrastIssuesFor(page);
        expect(issues, `${theme.name} / ${label}`).toEqual([]);
      };

      // Dashboard with Tasks.
      await page.goto("/");
      await expect(page.getByRole("link", { name: new RegExp(MAJOR_TITLE) })).toBeVisible();
      await expect(page.getByRole("button", { name: "Load example" })).toBeVisible();
      await expectClean("dashboard");
      await page.getByRole("button", { name: "Load example" }).click();
      await expectClean("dashboard load-example menu");
      await page.keyboard.press("Escape");

      // New Task wizard: Intake, Right-size (default and override), Review.
      await page.goto("/tasks/new");
      await expect(page.getByRole("heading", { level: 1, name: "New Task" })).toBeVisible();
      await expectClean("wizard intake step");
      await page.getByLabel("Title", { exact: true }).fill("Contrast review Task");
      await page.getByLabel("Raw Request", { exact: true }).fill("Check every surface.");
      await page.getByRole("button", { name: "Continue to Right-size" }).click();
      await expect(page.getByRole("heading", { level: 2, name: "Right-size" })).toBeFocused();
      await expectClean("wizard right-size step");
      for (const key of FACTOR_KEYS) {
        await page.locator(`input[name="${key}"]`).nth(1).check({ force: true });
      }
      await page.getByRole("radio", { name: "Override Tier Recommendation" }).check();
      await expectClean("wizard tier override fields");
      await page.getByLabel("Override Tier", { exact: true }).selectOption("major-implementation");
      await page.getByLabel("Justification", { exact: true }).fill("Cross-domain scope discovered during intake.");
      await page.getByRole("button", { name: "Continue to Review" }).click();
      await expect(page.getByRole("heading", { level: 2, name: "Review & generate" })).toBeFocused();
      await expectClean("wizard review step");

      // Settings page: both provider panels and the environment summary.
      await page.goto("/settings");
      await expect(page.getByRole("heading", { level: 1, name: "Settings" })).toBeVisible();
      await expect(page.getByRole("heading", { level: 2, name: "AI status" })).toBeVisible();
      await expectClean("settings manual provider");
      await page.getByRole("radio", { name: /OpenCode \(local login\)/ }).check();
      await expect(page.getByLabel("Model", { exact: true })).toBeVisible();
      await expectClean("settings OpenCode provider");

      // Task Workspace: Output Pack, Overview, Revisions.
      await page.goto("/");
      await page.getByRole("link", { name: new RegExp(MAJOR_TITLE) }).click();
      await expect(page.getByRole("heading", { level: 1, name: MAJOR_TITLE })).toBeVisible();
      await expectClean("workspace output pack");

      const navigator = page.getByRole("navigation", { name: "Artifact navigator" });
      const pane = page.getByRole("region", { name: /^Artifact: / });

      // Markdown table + checklist Artifacts.
      await navigator.getByRole("button", { name: /Sizing Rationale/ }).click();
      await expect(pane.getByRole("heading", { level: 1, name: "Sizing Rationale" })).toBeVisible();
      await expect(pane.getByRole("table")).toBeVisible();
      await expectClean("markdown table Artifact");
      await navigator.getByRole("button", { name: /Impact Checklist/ }).click();
      await expect(pane.getByRole("heading", { level: 1, name: "Impact Checklist" })).toBeVisible();
      await expect(pane.getByRole("checkbox").first()).toBeVisible();
      await expectClean("markdown checklist Artifact");

      // Copy confirmation and the live region.
      await pane.getByRole("button", { name: "Copy Markdown" }).click();
      await expect(pane.getByRole("note").filter({ hasText: "Copied Markdown" })).toBeVisible();
      await expectClean("copy confirmation");

      // Overview and its Change tier dialog.
      await page.getByRole("tab", { name: "Overview" }).click();
      await expect(page.getByRole("heading", { level: 2, name: "Audit Trail" })).toBeVisible();
      await expectClean("workspace overview");
      await page.getByRole("button", { name: "Change tier" }).click();
      const changeTier = page.getByRole("dialog", { name: "Change tier" });
      await expect(changeTier).toBeVisible();
      await expectClean("change-tier dialog");
      await changeTier.getByLabel("Tier", { exact: true }).selectOption("standard-change");
      await expectClean("change-tier override justification");
      await page.keyboard.press("Escape");
      await expect(changeTier).toHaveCount(0);

      // Regenerate dialog.
      await page.getByRole("button", { name: "Regenerate", exact: true }).click();
      const regenerate = page.getByRole("dialog", { name: /Regenerate Revision/ });
      await expect(regenerate).toBeVisible();
      await expectClean("regenerate dialog");
      await page.keyboard.press("Escape");
      await expect(regenerate).toHaveCount(0);

      // Revisions view, read-only earlier Revision, and Restore dialog.
      const detail = (await (await request.get("/api/tasks")).json()) as Array<{ id: string; title: string }>;
      const majorTask = detail.find((task) => task.title === MAJOR_TITLE)!;
      const editResponse = await request.post(`/api/tasks/${majorTask.id}/artifacts/task-brief/edit`, {
        data: { markdown: "# Task Brief\n\nEdited for revision history.\n\n- [x] Checked\n- [ ] Open" },
      });
      expect(editResponse.status()).toBe(200);
      await page.reload();
      await expect(page.getByText("Revision 2 · Edited").first()).toBeVisible();
      await page.getByRole("tab", { name: "Revisions" }).click();
      await expect(page.getByRole("heading", { level: 2, name: "Revisions" })).toBeVisible();
      await expectClean("revisions list");
      await page.getByRole("button", { name: "View Revision 1" }).click();
      await expect(page.getByRole("region", { name: "Read-only Revision" })).toBeVisible();
      await expectClean("read-only earlier Revision banner");
      await page.getByRole("region", { name: "Read-only Revision" }).getByRole("button", { name: "Restore" }).click();
      const restore = page.getByRole("dialog", { name: /Restore Revision 1/ });
      await expect(restore).toBeVisible();
      await expectClean("restore dialog");
      await page.keyboard.press("Escape");
      await expect(restore).toHaveCount(0);

      // Artifact editor, live preview, error state, and discard dialog.
      await page.getByRole("region", { name: "Read-only Revision" }).getByRole("button", { name: "Back to current" }).click();
      await navigator.getByRole("button", { name: /Task Brief/ }).click();
      await pane.getByRole("button", { name: "Edit", exact: true }).click();
      await expect(pane.getByLabel("Markdown")).toBeFocused();
      await expectClean("artifact editor");
      await pane.getByLabel("Markdown").fill("");
      await pane.getByRole("button", { name: "Save changes" }).click();
      await expect(pane.getByText("Enter non-empty Markdown for the Artifact.", { exact: true })).toBeVisible();
      await expect(pane.getByLabel("Markdown")).toHaveAttribute("aria-invalid", "true");
      await expectClean("artifact editor validation error");
      await pane.getByLabel("Markdown").fill("# Changed\n\nDraft with unsaved edits.");
      await navigator.getByRole("button", { name: /Sizing Rationale/ }).click();
      const discard = page.getByRole("dialog", { name: "Discard unsaved changes?" });
      await expect(discard).toBeVisible();
      await expectClean("discard-changes dialog");
      await discard.getByRole("button", { name: "Keep editing" }).click();
      await expect(discard).toHaveCount(0);
      await pane.getByRole("button", { name: "Discard", exact: true }).click();
      await expect(pane.getByLabel("Markdown")).toHaveCount(0);

      // Keyboard focus ring meets non-text contrast.
      await page.goto("/");
      await expect(page.getByRole("link", { name: new RegExp(MAJOR_TITLE) })).toBeVisible();
      await page.keyboard.press("Tab");
      await page.keyboard.press("Tab");
      const focusRing = await page.evaluate(() => {
        const active = document.activeElement as HTMLElement | null;
        const style = active ? getComputedStyle(active) : null;
        return {
          name: active?.getAttribute("aria-label") ?? "",
          outlineColor: style?.outlineColor ?? "",
          outlineStyle: style?.outlineStyle ?? "",
          outlineWidth: Number.parseFloat(style?.outlineWidth ?? "0"),
          background: getComputedStyle(document.body).backgroundColor,
        };
      });
      expect(focusRing.name).toMatch(/Switch to (dark|light) theme/);
      expect(focusRing.outlineStyle).toBe("solid");
      expect(focusRing.outlineWidth).toBeGreaterThanOrEqual(2);
      const ringContrast = contrastRatioOfRgb(
        parseCssRgb(focusRing.outlineColor),
        parseCssRgb(focusRing.background),
      );
      expect(ringContrast).toBeGreaterThanOrEqual(3);
    });
  }

  test("renders Mermaid diagrams with theme tokens, legible natural size, and scrollable canvases in both themes", async ({
    page,
    request,
  }) => {
    await createSeedTasks(request);
    await page.emulateMedia({ colorScheme: "light" });
    await page.goto("/");
    await page.getByRole("link", { name: new RegExp(MAJOR_TITLE) }).click();
    await expect(page.getByRole("heading", { level: 1, name: MAJOR_TITLE })).toBeVisible();
    const navigator = page.getByRole("navigation", { name: "Artifact navigator" });
    const pane = page.getByRole("region", { name: /^Artifact: / });
    await navigator.getByRole("button", { name: /Context Map/ }).click();
    await expect(pane.getByRole("heading", { level: 1, name: "Bounded Context & Context Map" })).toBeVisible();

    const readDiagram = async (expectedTheme: "light" | "dark") => {
      const figure = pane.locator("[data-mermaid-diagram]").first();
      await expect(figure).toHaveAttribute("data-mermaid-status", "ready", { timeout: 20_000 });
      await expect(figure).toHaveAttribute("data-mermaid-theme", expectedTheme);
      return figure.evaluate((node) => {
        const svg = node.querySelector("[data-mermaid-canvas] svg");
        const canvas = node.querySelector<HTMLElement>("[data-mermaid-canvas]");
        const pageStyles = getComputedStyle(document.documentElement);
        const token = (name: string) => pageStyles.getPropertyValue(name).trim();
        const nodes = Array.from(svg?.querySelectorAll(".node") ?? []);
        const firstNodeShape = nodes[0]?.querySelector("rect, polygon, path");
        const firstNodeLabel = nodes[0]?.querySelector(".nodeLabel, .label, span, text");
        const edgeLabel = svg?.querySelector(".edgeLabel, .edgeLabel span, .edgeLabel p");
        const edge = svg?.querySelector(".edgePaths path, path.flowchart-link");
        const toCss = (element: Element | null | undefined, property: "fill" | "color" | "stroke") =>
          element ? getComputedStyle(element)[property] : "";
        return {
          svgWidth: svg?.getBoundingClientRect().width ?? 0,
          canvasClientWidth: canvas?.clientWidth ?? 0,
          canvasScrollWidth: canvas?.scrollWidth ?? 0,
          tokenPrimarySoft: token("--primary-soft"),
          tokenInk: token("--ink"),
          tokenSurface: token("--surface"),
          tokenLine: token("--ink-muted"),
          nodeFill: toCss(firstNodeShape, "fill"),
          labelColor: toCss(firstNodeLabel, "color"),
          labelFill: toCss(firstNodeLabel, "fill"),
          edgeColor: toCss(edge, "stroke"),
          edgeLabelColor: toCss(edgeLabel, "color"),
          edgeLabelFill: toCss(edgeLabel, "fill"),
          pageOverflows: document.documentElement.scrollWidth > window.innerWidth,
        };
      });
    };

    const expectTokenColors = (
      snapshot: Awaited<ReturnType<typeof readDiagram>>,
      theme: "light" | "dark",
    ) => {
      const rgb = (hex: string) => parseCssRgb(
        `rgb(${parseInt(hex.slice(1, 3), 16)}, ${parseInt(hex.slice(3, 5), 16)}, ${parseInt(hex.slice(5, 7), 16)})`,
      );
      const primarySoft = rgb(snapshot.tokenPrimarySoft);
      const ink = rgb(snapshot.tokenInk);
      const surface = rgb(snapshot.tokenSurface);
      expect(snapshot.nodeFill, `${theme}: node fill uses --primary-soft`).toBe(
        `rgb(${primarySoft.r}, ${primarySoft.g}, ${primarySoft.b})`,
      );
      const labelColor = snapshot.labelColor !== "" && snapshot.labelColor !== "rgb(0, 0, 0)" ? snapshot.labelColor : snapshot.labelFill;
      expect(parseCssRgb(labelColor), `${theme}: node label uses --ink`).toEqual(ink);
      const nodeContrast = contrastRatioOfRgb(ink, primarySoft);
      expect(nodeContrast, `${theme}: node label contrast`).toBeGreaterThanOrEqual(4.5);

      // Edge labels sit on the surface token and must stay readable.
      const edgeLabelColor = snapshot.edgeLabelColor !== "" && snapshot.edgeLabelColor !== "rgb(0, 0, 0)" ? snapshot.edgeLabelColor : snapshot.edgeLabelFill;
      if (edgeLabelColor && edgeLabelColor !== "none") {
        const edgeLabelContrast = contrastRatioOfRgb(parseCssRgb(edgeLabelColor), surface);
        expect(edgeLabelContrast, `${theme}: edge label contrast`).toBeGreaterThanOrEqual(4.5);
      }
      // Edge paths use the muted ink token (non-text 3:1 against the surface).
      if (snapshot.edgeColor && snapshot.edgeColor.startsWith("rgb")) {
        expect(contrastRatioOfRgb(parseCssRgb(snapshot.edgeColor), surface)).toBeGreaterThanOrEqual(3);
      }
    };

    const lightDiagram = await readDiagram("light");
    expectTokenColors(lightDiagram, "light");
    // The diagram keeps its natural width (legible type) and scrolls inside its canvas.
    expect(lightDiagram.svgWidth).toBeGreaterThanOrEqual(1000);
    expect(lightDiagram.canvasScrollWidth).toBeGreaterThan(lightDiagram.canvasClientWidth);
    expect(lightDiagram.pageOverflows).toBe(false);

    // Toggle the theme: the diagram re-renders with dark tokens and no page overflow.
    await page.getByRole("button", { name: "Switch to dark theme" }).click();
    await expect(page.locator("html")).toHaveClass(/dark/);
    await expect
      .poll(async () => {
        const figure = pane.locator("[data-mermaid-diagram]").first();
        return figure.getAttribute("data-mermaid-theme");
      })
      .toBe("dark");
    const darkDiagram = await readDiagram("dark");
    expectTokenColors(darkDiagram, "dark");
    expect(darkDiagram.pageOverflows).toBe(false);
    const lightRgb = parseCssRgb(`rgb(${parseInt(lightDiagram.tokenPrimarySoft.slice(1, 3), 16)}, ${parseInt(lightDiagram.tokenPrimarySoft.slice(3, 5), 16)}, ${parseInt(lightDiagram.tokenPrimarySoft.slice(5, 7), 16)})`);
    expect(parseCssRgb(darkDiagram.nodeFill)).not.toEqual(lightRgb);

    // Every diagram Artifact renders its SVGs in both themes without page overflow.
    for (const artifact of [
      { name: /As-Is \/ To-Be View/, title: "As-Is / To-Be View", count: 2 },
      { name: /Target Architecture/, title: "Target Architecture", count: 1 },
    ]) {
      await navigator.getByRole("button", { name: artifact.name }).click();
      await expect(pane.getByRole("heading", { level: 1, name: artifact.title })).toBeVisible();
      const figures = pane.locator("[data-mermaid-diagram]");
      await expect(figures).toHaveCount(artifact.count);
      for (let index = 0; index < artifact.count; index += 1) {
        await expect(figures.nth(index)).toHaveAttribute("data-mermaid-status", "ready", {
          timeout: 20_000,
        });
        await expect(figures.nth(index)).toHaveAttribute("data-mermaid-theme", "dark");
        await expect(figures.nth(index).locator("[data-mermaid-canvas] svg").first()).toBeVisible();
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)).toBe(false);
    }
  });
});
