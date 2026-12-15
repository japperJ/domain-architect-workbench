import {
  expect,
  test,
  type APIRequestContext,
  type Locator,
  type Page,
} from "@playwright/test";

import { SCORING_FACTORS } from "../../src/domain/scoring";
import { resetFakeAi } from "./support/ai-control";
import { readTaskMutationSnapshot, resetAiE2eDatabase, resetE2eDatabase } from "./support/database";
import { e2eRuntime } from "./support/runtime";
import { escapeRegExp } from "./support/workspace";

const QUICK_TITLE = "Add delivery-window to click-and-collect confirmation email";
const QUICK_SLUG = "add-delivery-window-to-click-and-collect-confirm";
const STANDARD_TITLE = "Expose real-time stock availability to partner marketplace API";
const STANDARD_SLUG = "expose-real-time-stock-availability-to-partner-m";

interface ReportArtifact {
  key: string;
  title: string;
  group: string;
  position: number;
  markdown: string;
}

interface ReportAiTailoring {
  requested: boolean;
  outcome: string;
  model: string | null;
  tailoredKeys: string[];
  fallenBackKeys: string[];
  message: string | null;
}

interface ReportDetail {
  id: string;
  title: string;
  rawRequest: string;
  desiredOutcome: string | null;
  requester: string | null;
  affectedSystems: string[];
  constraints: string | null;
  factorScores: Record<string, number>;
  totalScore: number;
  tierRecommendation: string;
  tierOverride: { tier: string; justification: string; decidedAt: string } | null;
  effectiveTier: string;
  createdAt: string;
  updatedAt: string;
  latestRevisionNumber: number;
  latestRevision: {
    number: number;
    source: string;
    baseRevisionNumber: number | null;
    packTier: string;
    createdAt: string;
    aiTailoring: ReportAiTailoring;
    artifacts: ReportArtifact[];
  };
  revisions: Array<{ number: number }>;
  auditTrail: Array<{ id: number; type: string }>;
  packTierMismatch: boolean;
}

const runtime = e2eRuntime();

interface PrintCall {
  statuses: Array<string | null>;
  theme: string;
}

declare global {
  interface Window {
    __reportPrintCalls?: PrintCall[];
    __reportClientNavigation?: boolean;
  }
}

function mermaidFigures(scope: Page | Locator): Locator {
  return scope.locator('figure[aria-label="Mermaid diagram"]');
}

/** Captures browser print invocations instead of opening a real print dialog. */
async function stubPrint(page: Page): Promise<void> {
  await page.addInitScript(() => {
    window.__reportPrintCalls = [];
    window.print = () => {
      const statuses = Array.from(
        document.querySelectorAll('figure[aria-label="Mermaid diagram"]'),
      ).map((figure) => {
        if (figure.querySelector('[role="alert"]')) {
          return "error";
        }
        if (figure.querySelector('[role="group"][aria-label^="Diagram canvas"]')) {
          return "ready";
        }
        return "loading";
      });
      window.__reportPrintCalls!.push({
        statuses,
        theme: document.documentElement.classList.contains("dark") ? "dark" : "light",
      });
    };
  });
}

async function printCalls(page: Page): Promise<PrintCall[]> {
  return page.evaluate(() => window.__reportPrintCalls ?? []);
}

async function fetchTask(request: APIRequestContext, taskId: string): Promise<ReportDetail> {
  const response = await request.get(`/api/tasks/${taskId}`);
  expect(response.status()).toBe(200);
  return (await response.json()) as ReportDetail;
}

function row(region: Locator, label: string): Locator {
  return region
    .locator("dt")
    .filter({ hasText: new RegExp(`^${escapeRegExp(label)}$`) })
    .locator("..");
}

test.beforeEach(async ({ page }) => {
  resetE2eDatabase();
  await stubPrint(page);
});

test.describe("Task Report page", () => {
  test("renders the latest Revision directly with cover, Intake, Tiers, Sizing, TOC, ordered Markdown, and no mutations", async ({
    page,
    context,
    request,
  }) => {
    test.setTimeout(90_000);
    const loadResponse = await request.post("/api/examples/quick-change/load");
    expect(loadResponse.status()).toBe(201);
    const seeded = (await loadResponse.json()) as ReportDetail;
    const taskId = seeded.id;

    const editedMarkdown = [
      "# Task Brief",
      "",
      "## Narrative",
      "",
      "> Quoted delivery note.",
      "",
      "- Bullet one",
      "- [x] Done item",
      "- [ ] Open item",
      "",
      "| Column A | Column B |",
      "| --- | --- |",
      "| Alpha | Beta |",
      "",
      "```ts",
      "const window = '10:00';",
      "```",
      "",
      "[Partner docs](https://example.com/docs)",
      "",
      "## Next steps",
      "",
    ].join("\n");

    const editResponse = await request.post(
      `/api/tasks/${taskId}/artifacts/task-brief/edit`,
      { data: { markdown: editedMarkdown } },
    );
    expect(editResponse.status()).toBe(200);
    const tierResponse = await request.patch(`/api/tasks/${taskId}/tier`, {
      data: {
        tier: "standard-change",
        justification: "Cross-team validation needs the Standard Change Artifacts.",
      },
    });
    expect(tierResponse.status()).toBe(200);

    const detail = await fetchTask(request, taskId);
    expect(detail.latestRevisionNumber).toBe(2);
    expect(detail.latestRevision.number).toBe(2);
    expect(detail.latestRevision.source).toBe("edited");
    expect(detail.latestRevision.packTier).toBe("quick-change");
    expect(detail.effectiveTier).toBe("standard-change");
    expect(detail.packTierMismatch).toBe(true);
    expect(detail.latestRevision.artifacts).toHaveLength(8);

    const beforeSnapshot = readTaskMutationSnapshot(taskId);

    // The workspace stays on an earlier Revision in one tab while the report
    // opens directly for the latest Revision in another.
    const workspace = await context.newPage();
    await workspace.goto(`/tasks/${taskId}`);
    await expect(
      workspace.getByRole("heading", { level: 1, name: QUICK_TITLE }),
    ).toBeVisible();
    await workspace.getByRole("tab", { name: "Revisions" }).click();
    await workspace.getByRole("button", { name: "View Revision 1" }).click();
    await expect(workspace.getByRole("region", { name: "Read-only Revision" })).toBeVisible();

    const reportRequests: string[] = [];
    const mutationRequests: string[] = [];
    page.on("request", (req) => {
      const path = new URL(req.url()).pathname;
      if (path.startsWith("/api/")) {
        reportRequests.push(`${req.method()} ${path}`);
      }
      if (req.method() !== "GET") {
        mutationRequests.push(`${req.method()} ${req.url()}`);
      }
    });

    const loadStartedAt = Date.now();
    await page.goto(`/tasks/${taskId}/report`);

    // No app header, navigation, theme toggle, or workspace controls.
    await expect(page.getByRole("banner")).toHaveCount(0);
    await expect(
      page.getByRole("link", { name: /Domain Architect Workbench/i }),
    ).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Settings" })).toHaveCount(0);
    await expect(
      page.getByRole("button", {
        name: /^(Edit|Copy Markdown|Save changes|Discard|Regenerate|Export|Change tier|Switch to (dark|light) theme)$/,
      }),
    ).toHaveCount(0);
    await expect(page.getByRole("navigation")).toHaveCount(0);

    await expect(page).toHaveTitle(`${QUICK_SLUG}-quick-change-r2`);

    // Cover summary.
    const cover = page.getByRole("region", { name: QUICK_TITLE });
    await expect(cover).toBeVisible();
    await expect(cover.getByRole("heading", { level: 1, name: QUICK_TITLE })).toBeVisible();
    await expect(row(cover, "Requester")).toContainText(detail.requester!);
    await expect(row(cover, "Effective Tier")).toContainText("Standard Change");
    await expect(row(cover, "Effective Tier")).toContainText("standard-change");
    await expect(row(cover, "Pack Tier")).toContainText("Quick Change");
    await expect(row(cover, "Pack Tier")).toContainText("quick-change");
    await expect(row(cover, "Revision")).toContainText("Revision 2");
    await expect(row(cover, "Revision source")).toContainText("Edited");
    await expect(row(cover, "Revision source")).toContainText("edited");
    await expect(row(cover, "Revision created").locator("time")).toHaveAttribute(
      "dateTime",
      detail.latestRevision.createdAt,
    );
    await expect(row(cover, "AI Tailoring requested")).toContainText("No");
    await expect(row(cover, "AI Tailoring")).toContainText("Not requested");
    await expect(row(cover, "AI Tailoring")).toContainText("not_requested");
    await expect(row(cover, "AI Tailoring model")).toContainText("None");
    await expect(row(cover, "AI tailored Artifacts (0)")).toContainText("None");
    await expect(row(cover, "AI fallen-back Artifacts (0)")).toContainText("None");

    const exportedTime = row(cover, "Exported").locator("time");
    const exportedAt = await exportedTime.getAttribute("dateTime");
    expect(exportedAt).toBeTruthy();
    const exportedMs = Date.parse(exportedAt!);
    expect(Number.isNaN(exportedMs)).toBe(false);
    expect(exportedMs).toBeGreaterThanOrEqual(loadStartedAt - 1000);
    expect(exportedMs).toBeLessThanOrEqual(Date.now() + 1000);

    // Intake details.
    const intake = page.getByRole("region", { name: "Intake" });
    await expect(intake).toBeVisible();
    await expect(row(intake, "Raw Request")).toContainText(detail.rawRequest);
    await expect(row(intake, "Desired Outcome")).toContainText(detail.desiredOutcome!);
    await expect(row(intake, "Requester")).toContainText(detail.requester!);
    await expect(row(intake, "Affected Systems")).toContainText(
      detail.affectedSystems[0]!,
    );
    await expect(row(intake, "Known Constraints")).toContainText(detail.constraints!);
    await expect(row(intake, "Task created").locator("time")).toHaveAttribute(
      "dateTime",
      detail.createdAt,
    );
    await expect(row(intake, "Affected Systems").getByRole("listitem")).toHaveCount(
      detail.affectedSystems.length,
    );

    // Pack/Tier mismatch notice without blocking the report.
    const mismatch = page.getByRole("status", { name: "Output Pack Tier mismatch" });
    await expect(mismatch).toBeVisible();
    await expect(mismatch).toContainText("Pack/Tier mismatch");
    await expect(mismatch).toContainText("Quick Change");
    await expect(mismatch).toContainText("Standard Change");
    await expect(mismatch).toContainText("Revision 2");

    // Sizing table, total, recommendation, and override details.
    const sizing = page.getByRole("region", { name: "Sizing", exact: true });
    await expect(sizing).toBeVisible();
    const table = sizing.getByRole("table", { name: "Scoring Factors" });
    const tableRows = table.locator("tbody tr");
    await expect(tableRows).toHaveCount(7);
    for (const [index, factor] of SCORING_FACTORS.entries()) {
      const rating = detail.factorScores[factor.key]!;
      const factorRow = tableRows.nth(index);
      await expect(factorRow.locator("th")).toHaveText(factor.label);
      await expect(factorRow.locator("td").nth(0)).toHaveText(`${rating} / 3`);
      await expect(factorRow.locator("td").nth(1)).toHaveText(factor.anchors[rating]!);
    }
    await expect(row(sizing, "Total score")).toContainText(
      `${detail.totalScore} / 21`,
    );
    await expect(row(sizing, "Tier Recommendation")).toContainText("Quick Change");
    const override = row(sizing, "Tier Override");
    await expect(override).toContainText("Standard Change");
    await expect(override).toContainText(detail.tierOverride!.justification);
    await expect(override.locator("time")).toHaveAttribute(
      "dateTime",
      detail.tierOverride!.decidedAt,
    );

    // Table of Contents in catalog order with title and Artifact key.
    const orderedArtifacts = [...detail.latestRevision.artifacts].sort(
      (left, right) => left.position - right.position,
    );
    const toc = page.getByRole("region", { name: "Table of Contents" });
    const tocItems = toc.getByRole("listitem");
    await expect(tocItems).toHaveCount(orderedArtifacts.length);
    for (const [index, artifact] of orderedArtifacts.entries()) {
      const item = tocItems.nth(index);
      await expect(item).toContainText(artifact.title);
      await expect(item).toContainText(artifact.key);
    }

    // Every Artifact renders in catalog order with read-only GFM Markdown.
    const artifactRegions = page.getByRole("region", { name: /^Artifact: / });
    await expect(artifactRegions).toHaveCount(orderedArtifacts.length);
    for (const [index, artifact] of orderedArtifacts.entries()) {
      const region = artifactRegions.nth(index);
      await expect(region).toHaveAttribute("aria-label", `Artifact: ${artifact.title}`);
      await expect(
        region.getByRole("heading", { level: 1, name: artifact.title }),
      ).toBeVisible();
    }

    const brief = artifactRegions.nth(0);
    await expect(brief.getByRole("heading", { level: 2, name: "Narrative" })).toBeVisible();
    await expect(brief.locator("blockquote")).toContainText("Quoted delivery note.");
    await expect(brief.getByText("Bullet one")).toBeVisible();
    const checkboxes = brief.getByRole("checkbox");
    await expect(checkboxes).toHaveCount(2);
    await expect(checkboxes.nth(0)).toBeChecked();
    await expect(checkboxes.nth(0)).toBeDisabled();
    await expect(checkboxes.nth(1)).not.toBeChecked();
    const briefTable = brief.getByRole("table");
    await expect(briefTable.getByRole("cell", { name: "Alpha" })).toBeVisible();
    await expect(briefTable.getByRole("cell", { name: "Beta" })).toBeVisible();
    await expect(brief.locator("pre code")).toContainText("const window = '10:00';");
    const externalLink = brief.getByRole("link", { name: "Partner docs" });
    await expect(externalLink).toHaveAttribute("href", "https://example.com/docs");
    await expect(externalLink).toHaveAttribute("target", "_blank");

    // Read-only: no API mutation, no Revision, no Audit Trail event, no updatedAt change.
    expect(mutationRequests).toEqual([]);
    expect(reportRequests.length).toBeGreaterThan(0);
    expect(
      reportRequests.every((entry) => entry === `GET /api/tasks/${taskId}`),
      reportRequests.join(", "),
    ).toBe(true);
    expect(await fetchTask(request, taskId)).toEqual(detail);
    expect(readTaskMutationSnapshot(taskId)).toEqual(beforeSnapshot);
    await expect(workspace.getByRole("region", { name: "Read-only Revision" })).toBeVisible();
  });

  test("shows Not provided Intake values, no mismatch notice, and a None Tier Override when the pack matches", async ({
    page,
    request,
  }) => {
    const createResponse = await request.post("/api/tasks", {
      data: {
        title: "Minimal Task Report",
        rawRequest: "Only the raw request is provided.",
        factorScores: {
          blastRadius: 0,
          reversibility: 0,
          dataContractImpact: 0,
          nfrSecurityCompliance: 0,
          uncertaintyNovelty: 0,
          dependencyCoordination: 0,
          investmentStrategicImpact: 0,
        },
      },
    });
    expect(createResponse.status()).toBe(201);
    const created = (await createResponse.json()) as ReportDetail;

    await page.goto(`/tasks/${created.id}/report`);
    await expect(page).toHaveTitle("minimal-task-report-quick-change-r1");
    await expect(
      page.getByRole("heading", { level: 1, name: "Minimal Task Report" }),
    ).toBeVisible();

    const cover = page.getByRole("region", { name: "Minimal Task Report" });
    await expect(row(cover, "Requester")).toContainText("Not provided");
    await expect(row(cover, "Effective Tier")).toContainText("Quick Change");
    await expect(row(cover, "Pack Tier")).toContainText("Quick Change");

    const intake = page.getByRole("region", { name: "Intake" });
    await expect(row(intake, "Raw Request")).toContainText("Only the raw request is provided.");
    await expect(row(intake, "Desired Outcome")).toContainText("Not provided");
    await expect(row(intake, "Requester")).toContainText("Not provided");
    await expect(row(intake, "Affected Systems")).toContainText("Not provided");
    await expect(row(intake, "Known Constraints")).toContainText("Not provided");

    await expect(page.getByRole("status", { name: "Output Pack Tier mismatch" })).toHaveCount(0);

    const sizing = page.getByRole("region", { name: "Sizing", exact: true });
    await expect(row(sizing, "Total score")).toContainText("0 / 21");
    await expect(row(sizing, "Tier Recommendation")).toContainText("Quick Change");
    await expect(row(sizing, "Tier Override")).toContainText("None");
  });

  test("renders static light-theme Mermaid diagrams in dark mode, shows broken-diagram fallback, and uses A4 print layout", async ({
    page,
    request,
  }) => {
    test.setTimeout(90_000);
    const loadResponse = await request.post("/api/examples/standard-change/load");
    expect(loadResponse.status()).toBe(201);
    const seeded = (await loadResponse.json()) as ReportDetail;
    const taskId = seeded.id;

    const diagramMarkdown = [
      "# As-Is / To-Be View",
      "",
      "## As-Is Flow",
      "",
      "```mermaid",
      "flowchart LR",
      '  A["Client"] --> B["Service"]',
      "```",
      "",
      "## To-Be Flow",
      "",
      "```mermaid",
      "flowchart LR",
      '  A["Broken --> -->',
      "```",
      "",
      "## Compatibility",
      "",
      "| Field | Print note |",
      "| --- | --- |",
      "| deliveryWindow | Printable |",
      "",
      "## Implementation note",
      "",
      "##### Nested heading five",
      "",
      "###### Nested heading six",
      "",
      "```ts",
      "const deliveryWindow = '08:00-18:00 Europe/London with a very long unbroken-token-abcdefghijklmnopqrstuvwxyz0123456789';",
      "```",
      "",
    ].join("\n");
    const editResponse = await request.post(
      `/api/tasks/${taskId}/artifacts/as-is-to-be/edit`,
      { data: { markdown: diagramMarkdown } },
    );
    expect(editResponse.status()).toBe(200);

    await page.addInitScript(() => {
      window.localStorage.setItem("daw-theme", "dark");
    });
    await page.emulateMedia({ colorScheme: "dark" });
    await page.goto(`/tasks/${taskId}/report`);
    await expect(page).toHaveTitle(`${STANDARD_SLUG}-standard-change-r2`);
    await expect(
      page.getByRole("heading", { level: 1, name: STANDARD_TITLE }),
    ).toBeVisible();
    await expect(page.getByText("As-Is / To-Be View").first()).toBeVisible();

    // The report stays light even though the app theme is dark, and the stored
    // dark theme is preserved for the next non-report route.
    await expect(page.locator("html")).not.toHaveClass(/dark/);
    await expect(
      page.getByRole("button", { name: /Switch to (dark|light) theme/ }),
    ).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Settings" })).toHaveCount(0);
    const lightAppearance = await page.evaluate(() => ({
      colorScheme: getComputedStyle(document.documentElement).colorScheme,
      bodyBackground: getComputedStyle(document.body).backgroundColor,
    }));
    expect(lightAppearance).toEqual({
      colorScheme: "light",
      bodyBackground: "rgb(244, 238, 226)",
    });
    const titleColor = await page
      .getByRole("heading", { level: 1, name: STANDARD_TITLE })
      .evaluate((element) => getComputedStyle(element).color);
    expect(titleColor).toBe("rgb(26, 36, 48)");
    expect(await page.evaluate(() => window.localStorage.getItem("daw-theme"))).toBe("dark");

    // One valid and one broken diagram: wait for both to settle.
    const asIsToBe = page.getByRole("region", { name: "Artifact: As-Is / To-Be View" });
    const figures = mermaidFigures(asIsToBe);
    await expect(figures).toHaveCount(2);
    await expect(figures.nth(0).locator("svg")).toBeVisible({ timeout: 20_000 });
    const nodeFill = await figures
      .nth(0)
      .locator(".node rect, .node polygon, .node path")
      .first()
      .evaluate((element) => getComputedStyle(element).fill);
    expect(nodeFill).toBe("rgb(226, 234, 250)");

    await expect(figures.nth(1).getByRole("alert")).toBeVisible({ timeout: 20_000 });
    await expect(figures.nth(1).getByRole("alert")).toContainText(/could not be rendered/i);
    await expect(figures.nth(1).locator("pre")).toContainText(
      'A["Broken --> -->',
    );

    // On screen the Print / Save as PDF control is visible and keyboard reachable.
    const printButton = page.getByRole("button", { name: "Print / Save as PDF" });
    await expect(printButton).toBeVisible();
    await expect(printButton).toBeEnabled();

    // Print layout rules: toolbar/chrome hidden, cover page first, each Artifact
    // starts a new page, headings/tables avoid splitting, tables and code blocks
    // are not clipped, and the report stays light with print backgrounds kept.
    await page.emulateMedia({ media: "print" });
    await expect(printButton).toBeHidden();

    const cover = page.getByRole("region", { name: STANDARD_TITLE });
    const artifact = page.getByRole("region", { name: "Artifact: As-Is / To-Be View" });
    const intakeHeading = page.getByRole("heading", { level: 2, name: "Intake" });
    const headingFive = page.getByRole("heading", { level: 5, name: "Nested heading five" });
    const headingSix = page.getByRole("heading", { level: 6, name: "Nested heading six" });
    const sizingTable = page.getByRole("table", { name: "Scoring Factors" });
    const main = page.getByRole("main");
    const reportToolbar = page.locator('[role="toolbar"][aria-label="Task Report actions"]');
    await expect(reportToolbar).toHaveCount(1);
    const artifactTableScroller = artifact.getByRole("region", {
      name: /Table \(scroll horizontally to view all columns\)/,
    });
    const artifactCode = artifact.locator("pre").filter({ hasText: "const deliveryWindow" });
    const tableHeader = sizingTable.getByRole("columnheader", { name: "Scoring Factor" });

    await expect(headingFive).toBeVisible();
    await expect(headingSix).toBeVisible();

    const breakAfterOf = (locator: Locator) =>
      locator.evaluate((element) => {
        const style = getComputedStyle(element);
        return style.getPropertyValue("break-after") || style.getPropertyValue("page-break-after");
      });
    const breakBeforeOf = (locator: Locator) =>
      locator.evaluate((element) => {
        const style = getComputedStyle(element);
        return style.getPropertyValue("break-before") || style.getPropertyValue("page-break-before");
      });
    const breakInsideOf = (locator: Locator) =>
      locator.evaluate((element) => {
        const style = getComputedStyle(element);
        return style.getPropertyValue("break-inside") || style.getPropertyValue("page-break-inside");
      });

    expect(await breakAfterOf(cover)).not.toBe("auto");
    expect(await breakBeforeOf(artifact)).not.toBe("auto");
    expect(await breakAfterOf(intakeHeading)).not.toBe("auto");
    expect(await breakAfterOf(headingFive)).not.toBe("auto");
    expect(await breakAfterOf(headingSix)).not.toBe("auto");
    expect(await breakInsideOf(sizingTable)).not.toBe("auto");

    const printAppearance = await page.evaluate(() => ({
      bodyBackground: getComputedStyle(document.body).backgroundColor,
      bodyBackgroundImage: getComputedStyle(document.body).backgroundImage,
    }));
    expect(printAppearance.bodyBackground).toBe("rgb(244, 238, 226)");
    expect(printAppearance.bodyBackgroundImage).toBe("none");

    const mainStyle = await main.evaluate((element) => {
      const style = getComputedStyle(element);
      return {
        backgroundColor: style.backgroundColor,
        printColorAdjust: style.getPropertyValue("print-color-adjust"),
        page: style.getPropertyValue("page"),
      };
    });
    expect(mainStyle.backgroundColor).toBe("rgb(244, 238, 226)");
    expect(mainStyle.printColorAdjust).toBe("exact");
    expect(mainStyle.page).toBe("task-report");

    const toolbarDisplay = await reportToolbar.evaluate(
      (element) => getComputedStyle(element).display,
    );
    expect(toolbarDisplay).toBe("none");
    const artifactTableScrollerOverflow = await artifactTableScroller.evaluate(
      (element) => getComputedStyle(element).overflowX,
    );
    expect(artifactTableScrollerOverflow).toBe("visible");
    const artifactCodeStyle = await artifactCode.evaluate((element) => {
      const style = getComputedStyle(element);
      return { overflow: style.overflowX, whiteSpace: style.whiteSpace };
    });
    expect(artifactCodeStyle.overflow).toBe("visible");
    expect(artifactCodeStyle.whiteSpace).toBe("pre-wrap");
    const tableHeaderBackground = await tableHeader.evaluate(
      (element) => getComputedStyle(element).backgroundColor,
    );
    expect(tableHeaderBackground).toBe("rgb(235, 227, 211)");

    const pageRules = await page.evaluate(() => {
      const rules: string[] = [];
      for (const sheet of Array.from(document.styleSheets)) {
        try {
          for (const rule of Array.from(sheet.cssRules)) {
            if (rule.cssText.includes("@page")) {
              rules.push(rule.cssText);
            }
          }
        } catch {
          // Skip inaccessible sheets; the app stylesheet is same-origin.
        }
      }
      return rules;
    });
    expect(
      pageRules.some((rule) => /@page\s+task-report\b/i.test(rule) && /A4/i.test(rule)),
    ).toBe(true);
    expect(pageRules.some((rule) => /@page\s*\{[^}]*A4/i.test(rule))).toBe(false);
  });

  test("locks the report light theme across client-side navigation and restores the stored dark theme on leaving", async ({
    page,
  }) => {
    await page.addInitScript(() => {
      window.localStorage.setItem("daw-theme", "dark");
    });
    await page.emulateMedia({ colorScheme: "dark" });

    await page.goto("/tasks/unknown-task/report");
    await expect(
      page.getByRole("heading", { level: 1, name: "Task not found" }),
    ).toBeVisible();
    await expect(page.locator("html")).not.toHaveClass(/dark/);
    expect(await page.evaluate(() => window.localStorage.getItem("daw-theme"))).toBe("dark");

    // Mark this document so the test proves the following transitions stay
    // client-side instead of becoming full page loads.
    await page.evaluate(() => {
      window.__reportClientNavigation = true;
    });

    await page.getByRole("link", { name: "Back to dashboard" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Tasks" })).toBeVisible();
    await expect(page.locator("html")).toHaveClass(/dark/);
    await expect(page.getByRole("button", { name: "Switch to light theme" })).toBeVisible();
    expect(await page.evaluate(() => window.__reportClientNavigation)).toBe(true);

    // History back returns to the report route client-side; the DOM theme
    // must lock back to light while leaving the stored dark preference intact.
    await page.goBack();
    await expect(
      page.getByRole("heading", { level: 1, name: "Task not found" }),
    ).toBeVisible();
    await expect(page.locator("html")).not.toHaveClass(/dark/);
    await expect(
      page.getByRole("button", { name: /Switch to (dark|light) theme/ }),
    ).toHaveCount(0);
    expect(await page.evaluate(() => window.localStorage.getItem("daw-theme"))).toBe("dark");
    expect(await page.evaluate(() => window.__reportClientNavigation)).toBe(true);

    await page.getByRole("link", { name: "Back to dashboard" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Tasks" })).toBeVisible();
    await expect(page.locator("html")).toHaveClass(/dark/);
    expect(await page.evaluate(() => window.__reportClientNavigation)).toBe(true);
  });

  test("shows loading, retryable load failure, and not-found states consistently", async ({
    page,
    request,
  }) => {
    const loadResponse = await request.post("/api/examples/quick-change/load");
    expect(loadResponse.status()).toBe(201);
    const seeded = (await loadResponse.json()) as ReportDetail;
    const taskId = seeded.id;

    type Mode = "gate" | "fail" | "pass";
    let mode: Mode = "gate";
    let releaseGate!: () => void;
    const gate = new Promise<void>((resolve) => {
      releaseGate = resolve;
    });
    await page.route(`**/api/tasks/${taskId}`, async (route) => {
      if (mode === "gate") {
        await gate;
        await route.continue();
        return;
      }
      if (mode === "fail") {
        await route.fulfill({
          status: 500,
          contentType: "application/json",
          body: JSON.stringify({
            code: "INTERNAL_ERROR",
            message: "The database is unavailable.",
          }),
        });
        return;
      }
      await route.continue();
    });

    await page.goto(`/tasks/${taskId}/report`, { waitUntil: "domcontentloaded" });
    await expect(
      page.getByRole("status").filter({ hasText: "Loading Task Report" }),
    ).toBeVisible();
    releaseGate();
    await expect(
      page.getByRole("heading", { level: 1, name: QUICK_TITLE }),
    ).toBeVisible();

    mode = "fail";
    await page.reload();
    const errorAlert = page
      .getByRole("alert")
      .filter({ hasText: "Could not load this Task Report" });
    await expect(errorAlert).toBeVisible();
    await expect(errorAlert).toContainText("The database is unavailable.");

    mode = "pass";
    await errorAlert.getByRole("button", { name: "Try again" }).click();
    await expect(
      page.getByRole("heading", { level: 1, name: QUICK_TITLE }),
    ).toBeVisible();
    await page.unroute(`**/api/tasks/${taskId}`);

    await page.goto("/tasks/unknown-task/report");
    await expect(
      page.getByRole("heading", { level: 1, name: "Task not found" }),
    ).toBeVisible();
    await expect(page.getByText(/No Task exists for this address/)).toBeVisible();
    await expect(page.getByRole("link", { name: "Back to dashboard" })).toBeVisible();
    await page.getByRole("link", { name: "Back to dashboard" }).click();
    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByRole("heading", { level: 1, name: "Tasks" })).toBeVisible();
  });

  test("auto-opens print once after every Mermaid diagram settles, including failed diagrams, and the Print button reopens it without mutations", async ({
    page,
    request,
  }) => {
    test.setTimeout(90_000);
    const loadResponse = await request.post("/api/examples/standard-change/load");
    expect(loadResponse.status()).toBe(201);
    const seeded = (await loadResponse.json()) as ReportDetail;
    const taskId = seeded.id;

    const diagramMarkdown = [
      "# As-Is / To-Be View",
      "",
      "## As-Is Flow",
      "",
      "```mermaid",
      "flowchart LR",
      '  A["Client"] --> B["Service"]',
      "```",
      "",
      "## To-Be Flow",
      "",
      "```mermaid",
      "flowchart LR",
      '  A["Broken --> -->',
      "```",
      "",
    ].join("\n");
    const editResponse = await request.post(
      `/api/tasks/${taskId}/artifacts/as-is-to-be/edit`,
      { data: { markdown: diagramMarkdown } },
    );
    expect(editResponse.status()).toBe(200);

    const detail = await fetchTask(request, taskId);
    const beforeSnapshot = readTaskMutationSnapshot(taskId);

    const reportRequests: string[] = [];
    const mutationRequests: string[] = [];
    page.on("request", (req) => {
      const path = new URL(req.url()).pathname;
      if (path.startsWith("/api/")) {
        reportRequests.push(`${req.method()} ${path}`);
      }
      if (req.method() !== "GET") {
        mutationRequests.push(`${req.method()} ${req.url()}`);
      }
    });

    await page.goto(`/tasks/${taskId}/report`);
    await expect(
      page.getByRole("heading", { level: 1, name: STANDARD_TITLE }),
    ).toBeVisible();

    const figures = mermaidFigures(
      page.getByRole("region", { name: "Artifact: As-Is / To-Be View" }),
    );
    await expect(figures).toHaveCount(2);
    await expect(figures.nth(0).locator("svg")).toBeVisible({ timeout: 20_000 });
    await expect(figures.nth(1).getByRole("alert")).toBeVisible({ timeout: 20_000 });

    // Print opened exactly once, after both diagrams settled, in light theme.
    await expect
      .poll(async () => (await printCalls(page)).length, { timeout: 10_000 })
      .toBe(1);
    const autoCalls = await printCalls(page);
    expect(autoCalls[0]!.statuses).toEqual(["ready", "error"]);
    expect(autoCalls[0]!.theme).toBe("light");

    // It does not fire repeatedly while the report stays open.
    await page.waitForTimeout(600);
    expect(await printCalls(page)).toHaveLength(1);

    // The visible button is keyboard-accessible and reopens the print dialog
    // on demand, including after the automatic dialog was dismissed.
    const printButton = page.getByRole("button", { name: "Print / Save as PDF" });
    await expect(printButton).toBeVisible();
    await expect(printButton).toBeEnabled();
    await printButton.focus();
    await expect(printButton).toBeFocused();
    await page.keyboard.press("Enter");
    await expect.poll(async () => (await printCalls(page)).length).toBe(2);
    expect((await printCalls(page))[1]!.statuses).toEqual(["ready", "error"]);
    await printButton.click();
    await expect.poll(async () => (await printCalls(page)).length).toBe(3);
    expect((await printCalls(page))[2]!.statuses).toEqual(["ready", "error"]);

    // The report remains usable after printing.
    await expect(
      page.getByRole("region", { name: "Sizing", exact: true }),
    ).toBeVisible();

    // Printing makes no server requests and mutates nothing.
    expect(mutationRequests).toEqual([]);
    expect(reportRequests.length).toBeGreaterThan(0);
    expect(
      reportRequests.every((entry) => entry === `GET /api/tasks/${taskId}`),
      reportRequests.join(", "),
    ).toBe(true);
    expect(await fetchTask(request, taskId)).toEqual(detail);
    expect(readTaskMutationSnapshot(taskId)).toEqual(beforeSnapshot);
  });

  test("auto-opens print once for a report with no Mermaid diagrams", async ({
    page,
    request,
  }) => {
    const createResponse = await request.post("/api/tasks", {
      data: {
        title: "No diagram report Task",
        rawRequest: "Print this report once.",
        factorScores: {
          blastRadius: 0,
          reversibility: 0,
          dataContractImpact: 0,
          nfrSecurityCompliance: 0,
          uncertaintyNovelty: 0,
          dependencyCoordination: 0,
          investmentStrategicImpact: 0,
        },
      },
    });
    expect(createResponse.status()).toBe(201);
    const created = (await createResponse.json()) as ReportDetail;

    await page.goto(`/tasks/${created.id}/report`);
    await expect(
      page.getByRole("heading", { level: 1, name: "No diagram report Task" }),
    ).toBeVisible();
    await expect(mermaidFigures(page)).toHaveCount(0);

    await expect.poll(async () => (await printCalls(page)).length, { timeout: 5_000 }).toBe(1);
    const calls = await printCalls(page);
    expect(calls[0]!.statuses).toEqual([]);
    expect(calls[0]!.theme).toBe("light");

    await page.waitForTimeout(500);
    expect(await printCalls(page)).toHaveLength(1);

    await page.getByRole("button", { name: "Print / Save as PDF" }).click();
    await expect.poll(async () => (await printCalls(page)).length).toBe(2);
  });
});

test.describe("Task Report with AI Tailoring metadata", () => {
  test.use({ baseURL: runtime.aiBaseUrl });

  test.beforeEach(async ({ page }) => {
    resetAiE2eDatabase();
    resetE2eDatabase();
    await resetFakeAi();
    await stubPrint(page);
  });

  test("shows applied AI Tailoring outcome, model, tailored keys, and note in the cover summary", async ({
    page,
    request,
  }) => {
    const createResponse = await request.post("/api/tasks", {
      data: {
        title: "AI tailored report Task",
        rawRequest: "Please tailor the delivery confirmation content.",
        factorScores: {
          blastRadius: 1,
          reversibility: 0,
          dataContractImpact: 1,
          nfrSecurityCompliance: 0,
          uncertaintyNovelty: 0,
          dependencyCoordination: 0,
          investmentStrategicImpact: 0,
        },
        aiTailoring: true,
      },
    });
    expect(createResponse.status()).toBe(201);
    const detail = (await createResponse.json()) as ReportDetail;
    expect(detail.latestRevision.aiTailoring).toMatchObject({
      requested: true,
      outcome: "applied",
      model: runtime.aiModel,
      tailoredKeys: expect.arrayContaining(["task-brief"]),
      fallenBackKeys: [],
    });

    await page.goto(`/tasks/${detail.id}/report`);
    const cover = page.getByRole("region", { name: "AI tailored report Task" });
    await expect(row(cover, "AI Tailoring requested")).toContainText("Yes");
    await expect(row(cover, "AI Tailoring")).toContainText("Applied");
    await expect(row(cover, "AI Tailoring")).toContainText("applied");
    await expect(row(cover, "AI Tailoring model")).toContainText(runtime.aiModel);
    await expect(row(cover, "AI tailored Artifacts (8)")).toContainText("task-brief");
    await expect(row(cover, "AI fallen-back Artifacts (0)")).toContainText("None");
    await expect(row(cover, "AI Tailoring note")).toContainText(
      detail.latestRevision.aiTailoring.message!,
    );
  });
});
