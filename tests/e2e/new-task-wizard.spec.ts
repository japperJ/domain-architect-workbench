import { expect, test, type APIRequestContext, type Page } from "@playwright/test";

import { resetE2eDatabase } from "./support/database";

const FACTORS = [
  {
    key: "blastRadius",
    label: "Blast Radius",
    anchors: [
      "One component, one team",
      "Multiple components, one team",
      "Multiple teams or a shared interface",
      "Organization-wide, external partners, or customers at scale",
    ],
  },
  {
    key: "reversibility",
    label: "Reversibility",
    anchors: [
      "Trivial rollback (config/feature flag, no data change)",
      "Straightforward rollback or forward-fix",
      "Coordinated rollback across systems or teams",
      "Irreversible or very costly to undo (data migration, public contract, legal commitment)",
    ],
  },
  {
    key: "dataContractImpact",
    label: "Data & Contract Impact",
    anchors: [
      "None",
      "Additive or internal schema/API change",
      "Breaking shared contract, event, or schema with migration",
      "Cross-domain data ownership change or regulated/financial record",
    ],
  },
  {
    key: "nfrSecurityCompliance",
    label: "NFR, Security & Compliance Impact",
    anchors: [
      "No material impact",
      "Minor performance or operability consideration",
      "Significant availability, performance, security, or privacy requirement",
      "Regulated or high-risk activity needing formal compliance or security sign-off",
    ],
  },
  {
    key: "uncertaintyNovelty",
    label: "Uncertainty & Novelty",
    anchors: [
      "Repeat of a well-understood change",
      "Familiar work with minor unknowns",
      "Significant unknowns or unfamiliar technology/domain",
      "Requires discovery, research, or a prototype before design can settle",
    ],
  },
  {
    key: "dependencyCoordination",
    label: "Dependency & Coordination",
    anchors: [
      "None beyond the team",
      "One internal dependency",
      "Several teams or coordinated sequencing",
      "Critical external/vendor dependencies or long lead times",
    ],
  },
  {
    key: "investmentStrategicImpact",
    label: "Investment & Strategic Impact",
    anchors: [
      "Days of effort, no strategic shift",
      "One sprint or small initiative",
      "Multiple sprints or a roadmap-level investment",
      "Multi-quarter investment or strategic capability change",
    ],
  },
] as const;

const CATALOG = [
  { position: 1, key: "task-brief", title: "Task Brief", group: "Core" },
  { position: 2, key: "sizing-rationale", title: "Sizing Rationale", group: "Core" },
  { position: 3, key: "impact-checklist", title: "Impact Checklist", group: "Core" },
  { position: 4, key: "affected-components-owners", title: "Affected Components & Owners", group: "Core" },
  { position: 5, key: "acceptance-criteria", title: "Acceptance Criteria", group: "Core" },
  { position: 6, key: "implementation-checklist", title: "Implementation Checklist", group: "Core" },
  { position: 7, key: "decision-note", title: "Lightweight Decision Note", group: "Core" },
  { position: 8, key: "review-checklist", title: "PR & Review Checklist", group: "Core" },
  { position: 9, key: "domain-context", title: "Domain Context & Glossary Deltas", group: "Standard" },
  { position: 10, key: "as-is-to-be", title: "As-Is / To-Be View", group: "Standard" },
  { position: 11, key: "options-tradeoffs", title: "Options & Trade-offs", group: "Standard" },
  { position: 12, key: "adr", title: "Architecture Decision Record", group: "Standard" },
  { position: 13, key: "interface-data-contracts", title: "Interface & Data Contract Notes", group: "Standard" },
  { position: 14, key: "nfr-checklist", title: "NFR Checklist", group: "Standard" },
  { position: 15, key: "risks-dependencies", title: "Risks & Dependencies", group: "Standard" },
  { position: 16, key: "delivery-slices", title: "Delivery Slices", group: "Standard" },
  { position: 17, key: "validation-plan", title: "Validation & Review Plan", group: "Standard" },
  { position: 18, key: "stakeholder-capability-map", title: "Stakeholder & Capability Map", group: "Major" },
  { position: 19, key: "context-map", title: "Bounded Context & Context Map", group: "Major" },
  { position: 20, key: "target-architecture", title: "Target Architecture", group: "Major" },
  { position: 21, key: "transition-plan", title: "Transition & Migration Plan", group: "Major" },
  { position: 22, key: "business-case", title: "Business Case & Option Appraisal", group: "Major" },
  { position: 23, key: "phased-roadmap", title: "Phased Roadmap", group: "Major" },
  { position: 24, key: "governance-operability-security", title: "Governance, Operability & Security Plan", group: "Major" },
  { position: 25, key: "outcome-review-plan", title: "Outcome Review Plan", group: "Major" },
] as const;

const QUICK_SCORES = [1, 0, 1, 0, 0, 0, 0] as const; // total 2
const QUICK_BOUNDARY_SCORES = [1, 1, 1, 1, 1, 0, 0] as const; // total 5
const STANDARD_BOUNDARY_SCORES = [2, 2, 2, 2, 2, 1, 1] as const; // total 12
const MAJOR_LOWER_SCORES = [2, 2, 2, 2, 2, 2, 1] as const; // total 13

function scoresRecord(values: readonly number[]): Record<string, number> {
  return Object.fromEntries(FACTORS.map((factor, index) => [factor.key, values[index]]));
}

function baseRequestBody(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    title: "API created Task",
    rawRequest: "Please make the change described in this Raw Request.",
    factorScores: scoresRecord(QUICK_SCORES),
    ...overrides,
  };
}

function factorGroup(page: Page, label: string) {
  return page.getByRole("group", { name: label });
}

async function rateFactor(page: Page, factorIndex: number, rating: number): Promise<void> {
  const factor = FACTORS[factorIndex];
  await factorGroup(page, factor.label)
    .getByRole("radio", { name: factor.anchors[rating] })
    .check();
}

async function rateScores(page: Page, values: readonly number[]): Promise<void> {
  for (const [index, rating] of values.entries()) {
    await rateFactor(page, index, rating);
  }
}

async function openWizardWithRequest(
  page: Page,
  input: { title: string; rawRequest?: string },
): Promise<void> {
  await page.goto("/tasks/new");
  await expect(page.getByRole("heading", { level: 1, name: "New Task" })).toBeVisible();
  await page.getByLabel("Title", { exact: true }).fill(input.title);
  await page.getByLabel("Raw Request", { exact: true }).fill(
    input.rawRequest ??
      "From: operations@example.com\n\nPlease deliver the change described below.\n\nThanks.",
  );
  await page.getByRole("button", { name: "Continue to Right-size" }).click();
  await expect(page.getByRole("heading", { level: 2, name: "Right-size" })).toBeVisible();
}

function reviewRegion(page: Page, name: string) {
  return page.getByRole("region", { name });
}

function rightSizingSummary(page: Page) {
  return page.getByRole("region", { name: "Right-sizing summary" });
}

test.beforeEach(() => {
  resetE2eDatabase();
});

test.describe("New Task wizard — Request, live Right-sizing, and review", () => {
  test("creates a Quick Change Task at the 5/6 score boundary with live summary updates, loading state, and a populated Task Workspace", async ({
    page,
  }) => {
    await page.goto("/");

    const newTaskLink = page.getByRole("link", { name: "New Task" });
    await expect(newTaskLink).toBeVisible();
    await newTaskLink.click();
    await expect(page).toHaveURL(/\/tasks\/new$/);
    await expect(page.getByRole("heading", { level: 1, name: "New Task" })).toBeVisible();

    const steps = page.getByRole("navigation", { name: "New Task steps" });
    await expect(steps.getByRole("listitem")).toHaveCount(3);
    await expect(steps.getByRole("listitem").filter({ hasText: "Step 1" })).toHaveAttribute(
      "aria-current",
      "step",
    );

    // Optional request fields are clearly marked; only Title and Raw Request are required.
    await expect(page.getByText("Optional", { exact: true })).toHaveCount(4);
    await expect(page.getByText("Required", { exact: true })).toHaveCount(2);

    // Step 1 validation blocks continuation and shows inline errors.
    await page.getByRole("button", { name: "Continue to Right-size" }).click();
    await expect(page.getByRole("alert").filter({ hasText: "Check the highlighted fields" })).toBeVisible();
    await expect(page.getByText("Title is required.", { exact: true })).toBeVisible();
    await expect(page.getByText("Raw Request is required.", { exact: true })).toBeVisible();
    await expect(page.getByLabel("Title", { exact: true })).toHaveAttribute("aria-invalid", "true");
    await expect(page.getByRole("heading", { level: 2, name: "Request" })).toBeVisible();

    await page.getByLabel("Title", { exact: true }).fill("Quick Change boundary Task");
    await page
      .getByLabel("Raw Request", { exact: true })
      .fill("From: operations@example.com\n\nPlease include the delivery window.\n\nThanks.");
    await page.getByRole("button", { name: "Continue to Right-size" }).click();

    const rightSizeHeading = page.getByRole("heading", { level: 2, name: "Right-size" });
    await expect(rightSizeHeading).toBeVisible();
    await expect(rightSizeHeading).toBeFocused();
    await expect(steps.getByRole("listitem").filter({ hasText: "Step 2" })).toHaveAttribute(
      "aria-current",
      "step",
    );

    // All seven Scoring Factor cards show all four anchors.
    for (const factor of FACTORS) {
      const group = factorGroup(page, factor.label);
      await expect(group).toBeVisible();
      await expect(group.getByRole("radio")).toHaveCount(4);
      for (const anchor of factor.anchors) {
        await expect(group.getByText(anchor, { exact: true })).toBeVisible();
      }
    }

    const summary = rightSizingSummary(page);
    await expect(summary).toContainText("0 / 21");
    await expect(summary).toContainText("0 of 7 Scoring Factors rated");

    // Missing Scoring Factors block continuation.
    await page.getByRole("button", { name: "Continue to Review" }).click();
    await expect(page.getByRole("alert").filter({ hasText: "Check the highlighted fields" })).toBeVisible();
    for (const factor of FACTORS) {
      await expect(
        page.getByText(`Select a rating from 0 to 3 for ${factor.label}.`, { exact: true }),
      ).toBeVisible();
    }
    await expect(page.getByRole("heading", { level: 2, name: "Review & generate" })).toHaveCount(0);

    // Rate six factors to reach 5; the seventh is still required.
    await rateFactor(page, 0, 1);
    await rateFactor(page, 1, 1);
    await rateFactor(page, 2, 1);
    await rateFactor(page, 3, 1);
    await rateFactor(page, 4, 1);
    await rateFactor(page, 5, 0);
    await expect(summary).toContainText("5 / 21");
    await expect(summary).toContainText("6 of 7 Scoring Factors rated");
    await expect(summary).toContainText("Tier Recommendation: Quick Change");
    await expect(summary).toContainText("Provisional based on ratings so far");

    await page.getByRole("button", { name: "Continue to Review" }).click();
    await expect(
      page.getByText("Select a rating from 0 to 3 for Investment & Strategic Impact.", { exact: true }),
    ).toBeVisible();
    await expect(
      page.getByText("Select a rating from 0 to 3 for Blast Radius.", { exact: true }),
    ).toHaveCount(0);
    await expect(page.getByRole("heading", { level: 2, name: "Review & generate" })).toHaveCount(0);

    // Rate the seventh factor at 0 → total 5, definitive Quick Change recommendation.
    await rateFactor(page, 6, 0);
    await expect(summary).toContainText("5 / 21");
    await expect(summary).toContainText("7 of 7 Scoring Factors rated");
    await expect(summary).toContainText("Tier Recommendation: Quick Change");
    await expect(summary).not.toContainText("Provisional based on ratings so far");

    await page.getByRole("button", { name: "Continue to Review" }).click();
    const reviewHeading = page.getByRole("heading", { level: 2, name: "Review & generate" });
    await expect(reviewHeading).toBeVisible();
    await expect(reviewHeading).toBeFocused();
    // AI Tailoring stays out of this slice: no AI Tailoring checkbox on Review.
    await expect(page.getByRole("checkbox", { name: /AI Tailoring/i })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Create Task" })).toBeVisible();

    const taskSummary = reviewRegion(page, "Task and Intake");
    await expect(taskSummary).toContainText("Quick Change boundary Task");
    await expect(taskSummary).toContainText("Please include the delivery window.");
    await expect(taskSummary.getByText("Not provided", { exact: true })).toHaveCount(4);

    const sizingSummary = reviewRegion(page, "Right-sizing");
    await expect(sizingSummary).toContainText("5 / 21");
    await expect(
      sizingSummary.getByText("Tier Recommendation", { exact: true }).locator("..").getByText("Quick Change", { exact: true }),
    ).toBeVisible();
    await expect(
      sizingSummary.getByText("Effective Tier", { exact: true }).locator("..").getByText("Quick Change", { exact: true }),
    ).toBeVisible();
    await expect(sizingSummary).toContainText("None — the effective Tier follows the Tier Recommendation.");
    // Only the "Tier Override" row label is present; no override badge or justification.
    await expect(sizingSummary.getByText("Tier Override", { exact: true })).toHaveCount(1);
    await expect(sizingSummary).not.toContainText("Justification:");

    const catalogPreview = reviewRegion(page, "Artifact Catalog preview");
    await expect(catalogPreview.getByText("8 Artifacts", { exact: true })).toBeVisible();
    await expect(catalogPreview.getByRole("listitem")).toHaveCount(8);
    for (const artifact of CATALOG.slice(0, 8)) {
      const item = catalogPreview.getByRole("listitem").nth(artifact.position - 1);
      await expect(item).toContainText(artifact.title);
      await expect(item).toContainText(String(artifact.position).padStart(2, "0"));
    }

    // Back to Right-size: the live summary crosses the 5 → 6 boundary and back.
    await page.getByRole("button", { name: "Back to Right-size" }).click();
    await expect(page.getByRole("heading", { level: 2, name: "Right-size" })).toBeVisible();
    await rateFactor(page, 6, 1);
    await expect(summary).toContainText("6 / 21");
    await expect(summary).toContainText("Tier Recommendation: Standard Change");
    await expect(summary).not.toContainText("Tier Recommendation: Quick Change");
    await rateFactor(page, 6, 0);
    await expect(summary).toContainText("5 / 21");
    await expect(summary).toContainText("Tier Recommendation: Quick Change");
    await expect(summary).not.toContainText("Tier Recommendation: Standard Change");

    await page.getByRole("button", { name: "Continue to Review" }).click();
    await expect(reviewRegion(page, "Artifact Catalog preview").getByText("8 Artifacts", { exact: true })).toBeVisible();

    // Delay the real POST briefly so the Create Task loading state is observable.
    let postDelayed = false;
    await page.route("**/api/tasks", async (route) => {
      if (route.request().method() === "POST" && !postDelayed) {
        postDelayed = true;
        await new Promise((resolve) => setTimeout(resolve, 350));
      }
      await route.continue();
    });

    await page.getByRole("button", { name: "Create Task" }).click();
    const creatingButton = page.getByRole("button", { name: "Creating Task…" });
    await expect(creatingButton).toBeVisible();
    await expect(creatingButton).toBeDisabled();

    await expect(page).toHaveURL(/\/tasks\/[0-9a-f-]+$/i);
    await page.unroute("**/api/tasks");
    expect(postDelayed).toBe(true);

    await expect(page.getByRole("heading", { level: 1, name: "Quick Change boundary Task" })).toBeVisible();
    await expect(page.getByText("Quick Change").first()).toBeVisible();
    await expect(page.getByText("Revision 1").first()).toBeVisible();
    await expect(page.getByText("Pack Tier: Quick Change")).toBeVisible();

    const navigator = page.getByRole("navigation", { name: "Artifact navigator" });
    await expect(navigator.getByRole("button")).toHaveCount(8);
    await expect(page.getByRole("region", { name: /Artifact/ }).getByRole("heading", { level: 1, name: "Task Brief" })).toBeVisible();

    // Sizing Rationale reflects the ratings, total, band, and Tier Recommendation.
    await navigator.getByRole("button").nth(1).click();
    const pane = page.getByRole("region", { name: /Artifact/ });
    await expect(pane.getByRole("heading", { level: 1, name: "Sizing Rationale" })).toBeVisible();
    await expect(pane).toContainText("Total score: 5 / 21");
    await expect(pane).toContainText("Threshold band: 0–5 → Quick Change");
    await expect(pane).toContainText("Tier Recommendation: Quick Change");
    await expect(pane).toContainText("No Tier Override");
    await expect(pane.getByRole("table")).toContainText("Blast Radius");
    await expect(pane.getByRole("table")).toContainText("Multiple components, one team");

    await page.getByRole("link", { name: /Back to dashboard/i }).click();
    await expect(page).toHaveURL(/\/$/);
    const taskList = page.getByRole("region", { name: "Task list" });
    await expect(taskList.getByRole("link")).toHaveCount(1);
    const taskLink = taskList.getByRole("link").first();
    await expect(taskLink).toContainText("Quick Change boundary Task");
    await expect(taskLink).toContainText("Quick Change");
    await expect(taskLink).toContainText("Revision 1");
    await expect(taskLink).toContainText("None");
  });

  test("creates a Standard Change Task at the 12/13 boundary with optional Intake fields and a 17-Artifact preview", async ({
    page,
  }) => {
    await page.goto("/tasks/new");
    await page.getByLabel("Title", { exact: true }).fill("Standard Change boundary Task");
    await page
      .getByLabel("Raw Request", { exact: true })
      .fill("Email from partner team:\nPlease expose stock availability to the marketplace API.");
    await page
      .getByLabel("Desired Outcome", { exact: true })
      .fill("Partners see real-time stock availability.");
    await page.getByLabel("Requester", { exact: true }).fill("Partner Platform Team");
    await page
      .getByLabel("Known Constraints", { exact: true })
      .fill("Must stay within the current partner API version.");

    // Add, remove, and keyboard-add Affected Systems & Teams entries.
    const addSystemInput = page.getByLabel("Add a system or team", { exact: true });
    await addSystemInput.fill("Checkout API");
    await page.getByRole("button", { name: "Add", exact: true }).click();
    await addSystemInput.fill("Temporary Entry");
    await addSystemInput.press("Enter");
    await addSystemInput.fill("Payments Team");
    await page.getByRole("button", { name: "Add", exact: true }).click();
    await expect(page.getByRole("button", { name: "Remove Checkout API" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Remove Temporary Entry" })).toBeVisible();
    await page.getByRole("button", { name: "Remove Temporary Entry" }).click();
    await expect(page.getByRole("button", { name: "Remove Temporary Entry" })).toHaveCount(0);
    await expect(page.getByText("Temporary Entry", { exact: true })).toHaveCount(0);

    await page.getByRole("button", { name: "Continue to Right-size" }).click();
    await expect(page.getByRole("heading", { level: 2, name: "Right-size" })).toBeVisible();

    const summary = rightSizingSummary(page);
    await rateScores(page, [2, 2, 2, 2, 2, 1]);
    await expect(summary).toContainText("11 / 21");
    await expect(summary).toContainText("6 of 7 Scoring Factors rated");

    // Seventh rating 1 → total 12 (Standard Change); 2 → 13 (Major); back to 1 → 12.
    await rateFactor(page, 6, 1);
    await expect(summary).toContainText("12 / 21");
    await expect(summary).toContainText("7 of 7 Scoring Factors rated");
    await expect(summary).toContainText("Tier Recommendation: Standard Change");

    await rateFactor(page, 6, 2);
    await expect(summary).toContainText("13 / 21");
    await expect(summary).toContainText("Tier Recommendation: Major Implementation");

    await rateFactor(page, 6, 1);
    await expect(summary).toContainText("12 / 21");
    await expect(summary).toContainText("Tier Recommendation: Standard Change");

    await page.getByRole("button", { name: "Continue to Review" }).click();
    const reviewHeading = page.getByRole("heading", { level: 2, name: "Review & generate" });
    await expect(reviewHeading).toBeVisible();

    const taskSummary = reviewRegion(page, "Task and Intake");
    await expect(taskSummary).toContainText("Standard Change boundary Task");
    await expect(taskSummary).toContainText("Please expose stock availability to the marketplace API.");
    await expect(taskSummary).toContainText("Partners see real-time stock availability.");
    await expect(taskSummary).toContainText("Partner Platform Team");
    await expect(taskSummary).toContainText("Checkout API");
    await expect(taskSummary).toContainText("Payments Team");
    await expect(taskSummary).toContainText("Must stay within the current partner API version.");
    await expect(taskSummary).not.toContainText("Temporary Entry");
    await expect(taskSummary.getByText("Not provided", { exact: true })).toHaveCount(0);

    const sizingSummary = reviewRegion(page, "Right-sizing");
    await expect(sizingSummary).toContainText("12 / 21");
    await expect(
      sizingSummary.getByText("Tier Recommendation", { exact: true }).locator("..").getByText("Standard Change", { exact: true }),
    ).toBeVisible();
    await expect(
      sizingSummary.getByText("Effective Tier", { exact: true }).locator("..").getByText("Standard Change", { exact: true }),
    ).toBeVisible();
    await expect(sizingSummary).toContainText("None — the effective Tier follows the Tier Recommendation.");

    const catalogPreview = reviewRegion(page, "Artifact Catalog preview");
    await expect(catalogPreview.getByText("17 Artifacts", { exact: true })).toBeVisible();
    await expect(catalogPreview.getByRole("listitem")).toHaveCount(17);
    for (const artifact of CATALOG.slice(0, 17)) {
      const item = catalogPreview.getByRole("listitem").nth(artifact.position - 1);
      await expect(item).toContainText(artifact.title);
      await expect(item).toContainText(artifact.group);
    }

    await page.getByRole("button", { name: "Create Task" }).click();
    await expect(page).toHaveURL(/\/tasks\/[0-9a-f-]+$/i);
    await expect(page.getByRole("heading", { level: 1, name: "Standard Change boundary Task" })).toBeVisible();
    await expect(page.getByText("Standard Change").first()).toBeVisible();
    await expect(page.getByText("Pack Tier: Standard Change")).toBeVisible();
    await expect(page.getByText("Revision 1").first()).toBeVisible();

    const navigator = page.getByRole("navigation", { name: "Artifact navigator" });
    await expect(navigator.getByRole("button")).toHaveCount(17);
    await expect(navigator.getByRole("heading", { name: /^Core/ })).toContainText("8");
    await expect(navigator.getByRole("heading", { name: /^Standard/ })).toContainText("9");
    await expect(navigator.getByRole("heading", { name: /^Major/ })).toHaveCount(0);

    await navigator.getByRole("button").nth(1).click();
    const pane = page.getByRole("region", { name: /Artifact/ });
    await expect(pane).toContainText("Total score: 12 / 21");
    await expect(pane).toContainText("Threshold band: 6–12 → Standard Change");
    await expect(pane).toContainText("Tier Recommendation: Standard Change");

    await navigator.getByRole("button").nth(0).click();
    await expect(pane.getByRole("heading", { level: 1, name: "Task Brief" })).toBeVisible();
    await expect(pane).toContainText("Partner Platform Team");
    await expect(pane).toContainText("Checkout API");
    await expect(pane).toContainText("Payments Team");
  });

  test("creates a Major Implementation Task at total 13 with a 25-Artifact preview and appears newest-updated first on the dashboard", async ({
    page,
    request,
  }) => {
    const olderResponse = await request.post("/api/tasks", {
      data: baseRequestBody({ title: "Older Quick Change Task", factorScores: scoresRecord(QUICK_SCORES) }),
    });
    expect(olderResponse.status()).toBe(201);

    await page.goto("/");
    const taskList = page.getByRole("region", { name: "Task list" });
    await expect(taskList.getByRole("link")).toHaveCount(1);
    await expect(taskList.getByRole("link").first()).toContainText("Older Quick Change Task");

    await page.getByRole("link", { name: "New Task" }).click();
    await expect(page).toHaveURL(/\/tasks\/new$/);
    await page.getByLabel("Title", { exact: true }).fill("Major Implementation platform Task");
    await page
      .getByLabel("Raw Request", { exact: true })
      .fill("Launch usage-based subscription billing in a new region for all customers.");
    await page.getByRole("button", { name: "Continue to Right-size" }).click();

    const summary = rightSizingSummary(page);
    await rateScores(page, MAJOR_LOWER_SCORES);
    await expect(summary).toContainText("13 / 21");
    await expect(summary).toContainText("7 of 7 Scoring Factors rated");
    await expect(summary).toContainText("Tier Recommendation: Major Implementation");

    await page.getByRole("button", { name: "Continue to Review" }).click();
    await expect(page.getByRole("heading", { level: 2, name: "Review & generate" })).toBeVisible();

    const sizingSummary = reviewRegion(page, "Right-sizing");
    await expect(sizingSummary).toContainText("13 / 21");
    await expect(
      sizingSummary.getByText("Tier Recommendation", { exact: true }).locator("..").getByText("Major Implementation", { exact: true }),
    ).toBeVisible();
    await expect(
      sizingSummary.getByText("Effective Tier", { exact: true }).locator("..").getByText("Major Implementation", { exact: true }),
    ).toBeVisible();

    const catalogPreview = reviewRegion(page, "Artifact Catalog preview");
    await expect(catalogPreview.getByText("25 Artifacts", { exact: true })).toBeVisible();
    await expect(catalogPreview.getByRole("listitem")).toHaveCount(25);
    for (const artifact of CATALOG) {
      const item = catalogPreview.getByRole("listitem").nth(artifact.position - 1);
      await expect(item).toContainText(artifact.title);
      await expect(item).toContainText(artifact.group);
    }

    await page.getByRole("button", { name: "Create Task" }).click();
    await expect(page).toHaveURL(/\/tasks\/[0-9a-f-]+$/i);
    await expect(page.getByRole("heading", { level: 1, name: "Major Implementation platform Task" })).toBeVisible();
    await expect(page.getByText("Major Implementation").first()).toBeVisible();
    await expect(page.getByText("Pack Tier: Major Implementation")).toBeVisible();
    await expect(page.getByText("Revision 1").first()).toBeVisible();

    const navigator = page.getByRole("navigation", { name: "Artifact navigator" });
    await expect(navigator.getByRole("button")).toHaveCount(25);
    await expect(navigator.getByRole("heading", { name: /^Core/ })).toContainText("8");
    await expect(navigator.getByRole("heading", { name: /^Standard/ })).toContainText("9");
    await expect(navigator.getByRole("heading", { name: /^Major/ })).toContainText("8");

    await page.getByRole("link", { name: /Back to dashboard/i }).click();
    await expect(page).toHaveURL(/\/$/);
    const updatedList = page.getByRole("region", { name: "Task list" });
    await expect(updatedList.getByRole("link")).toHaveCount(2);
    const firstLink = updatedList.getByRole("link").nth(0);
    await expect(firstLink).toContainText("Major Implementation platform Task");
    await expect(firstLink).toContainText("Major Implementation");
    await expect(firstLink).toContainText("Revision 1");
    await expect(updatedList.getByRole("link").nth(1)).toContainText("Older Quick Change Task");
  });

  test("enforces Tier Override rules for a different Tier and non-whitespace justification, then creates the Task with the override in Sizing Rationale and Audit Trail", async ({
    page,
  }) => {
    await openWizardWithRequest(page, { title: "Override to Major Task" });

    const summary = rightSizingSummary(page);
    await rateScores(page, [1, 1, 1, 1, 1, 1, 0]); // total 6 → Standard Change
    await expect(summary).toContainText("6 / 21");
    await expect(summary).toContainText("Tier Recommendation: Standard Change");

    // Keyboard usability: arrow keys move within a native radio group and update the live total.
    const blastRadius = factorGroup(page, "Blast Radius");
    const blastRatingOne = blastRadius.getByRole("radio", { name: FACTORS[0].anchors[1] });
    await blastRatingOne.focus();
    await page.keyboard.press("ArrowDown");
    await expect(blastRadius.getByRole("radio", { name: FACTORS[0].anchors[2] })).toBeChecked();
    await expect(summary).toContainText("7 / 21");
    await page.keyboard.press("ArrowUp");
    await expect(blastRatingOne).toBeChecked();
    await expect(summary).toContainText("6 / 21");

    // Enable the Tier Override and try the recommendation Tier with whitespace-only justification.
    await page.getByRole("radio", { name: "Override Tier Recommendation" }).check();
    await page.getByLabel("Override Tier", { exact: true }).selectOption({ label: "Standard Change (Tier Recommendation)" });
    await page.getByLabel("Justification", { exact: true }).fill("   \n\t  ");
    await expect(summary).toContainText("Tier Override incomplete");

    await page.getByRole("button", { name: "Continue to Review" }).click();
    await expect(page.getByRole("heading", { level: 2, name: "Review & generate" })).toHaveCount(0);
    await expect(
      page.getByText("A Tier Override must select a Tier different from the Tier Recommendation.", { exact: true }),
    ).toBeVisible();
    await expect(page.getByText("Enter a justification for the Tier Override.", { exact: true })).toBeVisible();

    // Choose a different Tier and a justification with surrounding whitespace.
    await page.getByLabel("Override Tier", { exact: true }).selectOption({ label: "Major Implementation" });
    await page.getByLabel("Justification", { exact: true }).fill("  Regulatory scope needs full governance.  ");
    await expect(
      page.getByText("A Tier Override must select a Tier different from the Tier Recommendation.", { exact: true }),
    ).toHaveCount(0);
    await expect(page.getByText("Enter a justification for the Tier Override.", { exact: true })).toHaveCount(0);

    await expect(summary).toContainText("Tier Recommendation: Standard Change");
    await expect(summary).toContainText("Effective Tier: Major Implementation");
    await expect(summary.getByText("Tier Override", { exact: true })).toBeVisible();
    await expect(summary).toContainText("Justification: Regulatory scope needs full governance.");

    await page.getByRole("button", { name: "Continue to Review" }).click();
    const reviewHeading = page.getByRole("heading", { level: 2, name: "Review & generate" });
    await expect(reviewHeading).toBeVisible();

    const sizingSummary = reviewRegion(page, "Right-sizing");
    await expect(sizingSummary).toContainText("6 / 21");
    await expect(
      sizingSummary.getByText("Tier Recommendation", { exact: true }).locator("..").getByText("Standard Change", { exact: true }),
    ).toBeVisible();
    await expect(
      sizingSummary.getByText("Effective Tier", { exact: true }).locator("..").getByText("Major Implementation", { exact: true }),
    ).toBeVisible();
    await expect(sizingSummary.getByText("Tier Override", { exact: true }).first()).toBeVisible();
    await expect(sizingSummary).toContainText("Justification: Regulatory scope needs full governance.");

    const catalogPreview = reviewRegion(page, "Artifact Catalog preview");
    await expect(catalogPreview.getByText("25 Artifacts", { exact: true })).toBeVisible();
    await expect(catalogPreview.getByRole("listitem")).toHaveCount(25);
    await expect(catalogPreview).toContainText("Generated for Major Implementation because of the Tier Override. Tier Recommendation: Standard Change.");

    await page.getByRole("button", { name: "Create Task" }).click();
    await expect(page).toHaveURL(/\/tasks\/[0-9a-f-]+$/i);
    await expect(page.getByRole("heading", { level: 1, name: "Override to Major Task" })).toBeVisible();
    await expect(page.getByText("Major Implementation").first()).toBeVisible();
    await expect(page.getByText("Tier Override").first()).toBeVisible();
    await expect(page.getByText("Pack Tier: Major Implementation")).toBeVisible();
    await expect(page.getByText("Revision 1").first()).toBeVisible();

    const navigator = page.getByRole("navigation", { name: "Artifact navigator" });
    await expect(navigator.getByRole("button")).toHaveCount(25);

    await navigator.getByRole("button").nth(1).click();
    const pane = page.getByRole("region", { name: /Artifact/ });
    await expect(pane.getByRole("heading", { level: 1, name: "Sizing Rationale" })).toBeVisible();
    await expect(pane).toContainText("Total score: 6 / 21");
    await expect(pane).toContainText("Threshold band: 6–12 → Standard Change");
    await expect(pane).toContainText("Tier Recommendation: Standard Change");
    await expect(
      pane.getByRole("listitem").filter({ hasText: "Tier Override: Major Implementation" }),
    ).toBeVisible();
    await expect(
      pane.getByRole("listitem").filter({ hasText: "Justification: Regulatory scope needs full governance." }),
    ).toBeVisible();
    await expect(pane).toContainText("Effective Tier: Major Implementation");

    await page.getByRole("link", { name: /Back to dashboard/i }).click();
    const taskLink = page.getByRole("region", { name: "Task list" }).getByRole("link").first();
    await expect(taskLink).toContainText("Override to Major Task");
    await expect(taskLink).toContainText("Major Implementation");
    await expect(taskLink).toContainText("Tier Override");
    await expect(taskLink).toContainText("Revision 1");
  });

  test("shows server validation errors inline on the mapped step and leaves no partial Task on failure", async ({
    page,
    request,
  }) => {
    await openWizardWithRequest(page, { title: "Server validation Task" });
    await rateScores(page, [1, 1, 1, 1, 1, 1, 0]); // total 6 → Standard
    await page.getByRole("radio", { name: "Override Tier Recommendation" }).check();
    await page.getByLabel("Override Tier", { exact: true }).selectOption({ label: "Major Implementation" });
    await page.getByLabel("Justification", { exact: true }).fill("Valid override justification.");
    await page.getByRole("button", { name: "Continue to Review" }).click();
    await expect(page.getByRole("heading", { level: 2, name: "Review & generate" })).toBeVisible();

    await page.route("**/api/tasks", async (route) => {
      if (route.request().method() !== "POST") {
        await route.continue();
        return;
      }
      await route.fulfill({
        status: 400,
        contentType: "application/json",
        body: JSON.stringify({
          code: "VALIDATION_ERROR",
          message: "The Task request contains invalid or missing fields.",
          fields: {
            title: "Title must be a string.",
            "factorScores.blastRadius": "Blast Radius rating must be an integer from 0 to 3.",
            "override.tier": "Select a valid Tier for the Tier Override.",
            "override.justification": "Enter a justification for the Tier Override.",
          },
        }),
      });
    });

    await page.getByRole("button", { name: "Create Task" }).click();

    // Request-field errors send the architect back to step 1 with the error inline.
    const requestHeading = page.getByRole("heading", { level: 2, name: "Request" });
    await expect(requestHeading).toBeVisible();
    await expect(page.getByRole("alert").filter({ hasText: "The Task request contains invalid or missing fields." })).toBeVisible();
    await expect(page.getByText("Title must be a string.", { exact: true })).toBeVisible();
    const titleInput = page.getByLabel("Title", { exact: true });
    await expect(titleInput).toHaveAttribute("aria-invalid", "true");
    const titleErrorId = await titleInput.getAttribute("aria-describedby");
    expect(titleErrorId).toContain("task-title-error");
    await expect(page.locator("#task-title-error")).toHaveText("Title must be a string.");

    // Nothing was persisted.
    const tasksAfterFirstFailure = await (await request.get("/api/tasks")).json();
    expect(tasksAfterFirstFailure).toEqual([]);

    // Editing the Title clears its inline error; continue back to Review.
    await titleInput.fill("Server validation Task (updated)");
    await expect(page.getByText("Title must be a string.", { exact: true })).toHaveCount(0);
    await expect(titleInput).not.toHaveAttribute("aria-invalid", "true");
    await page.getByRole("button", { name: "Continue to Right-size" }).click();
    await expect(page.getByRole("heading", { level: 2, name: "Right-size" })).toBeVisible();
    await page.getByRole("button", { name: "Continue to Review" }).click();
    await expect(page.getByRole("heading", { level: 2, name: "Review & generate" })).toBeVisible();

    // Scoring Factor and Tier Override errors stay on step 2 and render inline.
    await page.unroute("**/api/tasks");
    await page.route("**/api/tasks", async (route) => {
      if (route.request().method() !== "POST") {
        await route.continue();
        return;
      }
      await route.fulfill({
        status: 400,
        contentType: "application/json",
        body: JSON.stringify({
          code: "VALIDATION_ERROR",
          message: "The Task request contains invalid or missing fields.",
          fields: {
            "factorScores.blastRadius": "Blast Radius rating must be an integer from 0 to 3.",
            "override.tier": "Select a valid Tier for the Tier Override.",
            "override.justification": "Enter a justification for the Tier Override.",
          },
        }),
      });
    });

    await page.getByRole("button", { name: "Create Task" }).click();
    await expect(page.getByRole("heading", { level: 2, name: "Right-size" })).toBeVisible();
    await expect(page.getByRole("alert").filter({ hasText: "The Task request contains invalid or missing fields." })).toBeVisible();
    await expect(
      factorGroup(page, "Blast Radius").getByText("Blast Radius rating must be an integer from 0 to 3.", { exact: true }),
    ).toBeVisible();
    await expect(
      page.getByText("Select a valid Tier for the Tier Override.", { exact: true }),
    ).toBeVisible();
    await expect(
      page.getByText("Enter a justification for the Tier Override.", { exact: true }),
    ).toBeVisible();

    const tasksAfterSecondFailure = await (await request.get("/api/tasks")).json();
    expect(tasksAfterSecondFailure).toEqual([]);

    // A general server failure stays on Review, shows an alert, and re-enables Create Task.
    await page.getByLabel("Justification", { exact: true }).fill("Updated justification.");
    await page.getByRole("button", { name: "Continue to Review" }).click();
    await expect(page.getByRole("heading", { level: 2, name: "Review & generate" })).toBeVisible();
    await page.unroute("**/api/tasks");
    await page.route("**/api/tasks", async (route) => {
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
    await page.getByRole("button", { name: "Create Task" }).click();
    await expect(page.getByRole("heading", { level: 2, name: "Review & generate" })).toBeVisible();
    await expect(page.getByRole("alert").filter({ hasText: "An unexpected error occurred." })).toBeVisible();
    const createButton = page.getByRole("button", { name: "Create Task" });
    await expect(createButton).toBeEnabled();
    await expect(page).toHaveURL(/\/tasks\/new$/);
    expect(await (await request.get("/api/tasks")).json()).toEqual([]);
    await page.unroute("**/api/tasks");
  });
});

test.describe("POST /api/tasks HTTP validation and creation", () => {
  test("validates strictly, aggregates per-field 400 details, returns 409 when AI Tailoring is unavailable, and writes nothing on any failure", async ({
    request,
  }: {
    request: APIRequestContext;
  }) => {
    const initialList = await request.get("/api/tasks");
    expect(initialList.status()).toBe(200);
    expect(await initialList.json()).toEqual([]);

    const invalidCases: Array<{
      name: string;
      body: Record<string, unknown>;
      fields: string[];
    }> = [
      { name: "empty body", body: {}, fields: ["title", "rawRequest", "factorScores"] },
      {
        name: "blank title and rawRequest",
        body: baseRequestBody({ title: "  \n ", rawRequest: "\t " }),
        fields: ["title", "rawRequest"],
      },
      {
        name: "wrong types",
        body: baseRequestBody({
          title: 12,
          rawRequest: false,
          desiredOutcome: 3,
          requester: [],
          affectedSystems: "Checkout API",
          constraints: {},
          aiTailoring: "yes",
        }),
        fields: [
          "title",
          "rawRequest",
          "desiredOutcome",
          "requester",
          "affectedSystems",
          "constraints",
          "aiTailoring",
        ],
      },
      {
        name: "affectedSystems with non-string entry",
        body: baseRequestBody({ affectedSystems: ["Checkout API", 5] }),
        fields: ["affectedSystems"],
      },
      {
        name: "missing and invalid factor scores",
        body: baseRequestBody({
          factorScores: {
            blastRadius: 4,
            reversibility: 1.5,
            dataContractImpact: -1,
            nfrSecurityCompliance: "2",
            dependencyCoordination: 1,
            investmentStrategicImpact: 1,
            unknownFactor: 1,
          },
        }),
        fields: [
          "factorScores.blastRadius",
          "factorScores.reversibility",
          "factorScores.dataContractImpact",
          "factorScores.nfrSecurityCompliance",
          "factorScores.uncertaintyNovelty",
          "factorScores.unknownFactor",
        ],
      },
      {
        name: "factorScores is not an object",
        body: baseRequestBody({ factorScores: [1, 2, 3] }),
        fields: ["factorScores"],
      },
      {
        name: "unknown top-level field",
        body: baseRequestBody({ priority: "urgent" }),
        fields: ["priority"],
      },
      {
        name: "override with the Tier Recommendation",
        body: baseRequestBody({
          factorScores: scoresRecord(STANDARD_BOUNDARY_SCORES),
          override: { tier: "standard-change", justification: "Same Tier." },
        }),
        fields: ["override.tier"],
      },
      {
        name: "override with whitespace-only justification",
        body: baseRequestBody({
          override: { tier: "standard-change", justification: "  \n\t " },
        }),
        fields: ["override.justification"],
      },
      {
        name: "override with unknown Tier, missing justification, and unknown key",
        body: baseRequestBody({
          override: { tier: "enterprise", justification: "", reason: "extra" },
        }),
        fields: ["override.tier", "override.justification", "override.reason"],
      },
      {
        name: "aiTailoring true with an invalid body still returns 400",
        body: baseRequestBody({ title: " ", aiTailoring: true }),
        fields: ["title"],
      },
    ];

    for (const testCase of invalidCases) {
      const response = await request.post("/api/tasks", { data: testCase.body });
      expect(response.status(), testCase.name).toBe(400);
      const error = await response.json();
      expect(error.code, testCase.name).toBe("VALIDATION_ERROR");
      expect(typeof error.message, testCase.name).toBe("string");
      expect(Object.keys(error.fields).sort(), testCase.name).toEqual([...testCase.fields].sort());
      for (const field of testCase.fields) {
        expect(error.fields[field], `${testCase.name} → ${field}`).toBeTruthy();
      }
    }

    // Malformed and non-object JSON bodies are rejected with the stable error shape.
    const malformed = await request.post("/api/tasks", {
      headers: { "Content-Type": "application/json" },
      data: "{ this is not valid json",
    });
    expect(malformed.status()).toBe(400);
    expect(await malformed.json()).toMatchObject({ code: "VALIDATION_ERROR", message: expect.any(String) });

    const emptyBody = await request.post("/api/tasks", {
      headers: { "Content-Type": "application/json" },
      data: "",
    });
    expect(emptyBody.status()).toBe(400);
    expect(await emptyBody.json()).toMatchObject({ code: "VALIDATION_ERROR", fields: { body: expect.any(String) } });

    const nonObject = await request.post("/api/tasks", { data: [1, 2, 3] });
    expect(nonObject.status()).toBe(400);
    expect(await nonObject.json()).toMatchObject({ code: "VALIDATION_ERROR", fields: { body: expect.any(String) } });

    // Valid request with aiTailoring true → 409 AI_UNAVAILABLE, nothing written.
    const aiUnavailable = await request.post("/api/tasks", {
      data: baseRequestBody({ title: "AI requested Task", aiTailoring: true }),
    });
    expect(aiUnavailable.status()).toBe(409);
    expect(await aiUnavailable.json()).toEqual({
      code: "AI_UNAVAILABLE",
      message: expect.any(String),
    });

    // Valid request with aiTailoring true and an override → still 409, nothing written.
    const aiOverride = await request.post("/api/tasks", {
      data: baseRequestBody({
        title: "AI override Task",
        factorScores: scoresRecord(STANDARD_BOUNDARY_SCORES),
        override: { tier: "major-implementation", justification: "Needs governance." },
        aiTailoring: true,
      }),
    });
    expect(aiOverride.status()).toBe(409);
    expect((await aiOverride.json()).code).toBe("AI_UNAVAILABLE");

    const listAfterFailures = await request.get("/api/tasks");
    expect(await listAfterFailures.json()).toEqual([]);
  });

  test("creates Tasks with 201 Task detail, deterministic Revision 1, override recorded in task_created and Sizing Rationale, and lists newest-updated first", async ({
    request,
  }: {
    request: APIRequestContext;
  }) => {
    const quickResponse = await request.post("/api/tasks", {
      data: {
        title: "  API Quick Change Task  ",
        rawRequest: "  Add the delivery window to the confirmation email.  ",
        desiredOutcome: "  Customers see the delivery window.  ",
        requester: "  Operations Team  ",
        affectedSystems: ["  Checkout API  ", "", "  Notification Service  "],
        constraints: "  Must ship before peak.  ",
        factorScores: scoresRecord(QUICK_BOUNDARY_SCORES),
      },
    });
    expect(quickResponse.status()).toBe(201);
    const quick = await quickResponse.json();
    expect(quick).toMatchObject({
      title: "API Quick Change Task",
      rawRequest: "Add the delivery window to the confirmation email.",
      desiredOutcome: "Customers see the delivery window.",
      requester: "Operations Team",
      affectedSystems: ["Checkout API", "Notification Service"],
      constraints: "Must ship before peak.",
      totalScore: 5,
      tierRecommendation: "quick-change",
      tierOverride: null,
      effectiveTier: "quick-change",
      latestRevisionNumber: 1,
      packTierMismatch: false,
    });
    expect(quick.factorScores).toEqual(scoresRecord(QUICK_BOUNDARY_SCORES));
    expect(quick.latestRevision).toMatchObject({
      number: 1,
      source: "generated",
      baseRevisionNumber: null,
      packTier: "quick-change",
      aiTailoring: {
        requested: false,
        outcome: "not_requested",
        model: null,
        tailoredKeys: [],
        fallenBackKeys: [],
        message: null,
      },
    });
    expect(quick.latestRevision.artifacts.map((artifact: { key: string }) => artifact.key)).toEqual(
      CATALOG.slice(0, 8).map((artifact) => artifact.key),
    );
    expect(quick.latestRevision.artifacts.map((artifact: { position: number }) => artifact.position)).toEqual([
      1, 2, 3, 4, 5, 6, 7, 8,
    ]);
    expect(quick.revisions).toHaveLength(1);
    expect(quick.auditTrail.map((event: { type: string }) => event.type)).toEqual([
      "task_created",
      "pack_generated",
    ]);
    expect(quick.auditTrail[0].details).toEqual({
      revisionNumber: 1,
      effectiveTier: "quick-change",
      tierRecommendation: "quick-change",
      totalScore: 5,
      override: null,
    });
    expect(quick.auditTrail[1].details).toEqual({
      revisionNumber: 1,
      packTier: "quick-change",
      source: "generated",
      aiOutcome: "not_requested",
    });

    const overrideResponse = await request.post("/api/tasks", {
      data: baseRequestBody({
        title: "API Override Task",
        factorScores: scoresRecord([1, 1, 1, 1, 1, 1, 0]), // total 6 → Standard Change
        override: { tier: "major-implementation", justification: "  Regulatory programme spans three quarters.  " },
      }),
    });
    expect(overrideResponse.status()).toBe(201);
    const overridden = await overrideResponse.json();
    expect(overridden).toMatchObject({
      title: "API Override Task",
      totalScore: 6,
      tierRecommendation: "standard-change",
      tierOverride: {
        tier: "major-implementation",
        justification: "Regulatory programme spans three quarters.",
        decidedAt: expect.any(String),
      },
      effectiveTier: "major-implementation",
      latestRevisionNumber: 1,
      packTierMismatch: false,
    });
    expect(overridden.latestRevision).toMatchObject({
      number: 1,
      source: "generated",
      packTier: "major-implementation",
    });
    expect(overridden.latestRevision.artifacts).toHaveLength(25);
    expect(overridden.latestRevision.artifacts.map((artifact: { key: string }) => artifact.key)).toEqual(
      CATALOG.map((artifact) => artifact.key),
    );
    expect(overridden.auditTrail.map((event: { type: string }) => event.type)).toEqual([
      "task_created",
      "pack_generated",
    ]);
    expect(overridden.auditTrail[0].details).toEqual({
      revisionNumber: 1,
      effectiveTier: "major-implementation",
      tierRecommendation: "standard-change",
      totalScore: 6,
      override: {
        tier: "major-implementation",
        justification: "Regulatory programme spans three quarters.",
      },
    });
    expect(overridden.auditTrail[1].details).toEqual({
      revisionNumber: 1,
      packTier: "major-implementation",
      source: "generated",
      aiOutcome: "not_requested",
    });

    const sizingRationale = overridden.latestRevision.artifacts.find(
      (artifact: { key: string }) => artifact.key === "sizing-rationale",
    );
    expect(sizingRationale.markdown).toContain("Total score: 6 / 21");
    expect(sizingRationale.markdown).toContain("Threshold band: 6–12 → Standard Change");
    expect(sizingRationale.markdown).toContain("Tier Recommendation: Standard Change");
    expect(sizingRationale.markdown).toContain("- Tier Override: Major Implementation");
    expect(sizingRationale.markdown).toContain("- Justification: Regulatory programme spans three quarters.");
    expect(sizingRationale.markdown).toContain("Effective Tier: Major Implementation");
    expect(sizingRationale.markdown).not.toContain("No Tier Override");

    const listResponse = await request.get("/api/tasks");
    expect(listResponse.status()).toBe(200);
    const tasks = await listResponse.json();
    expect(tasks).toHaveLength(2);
    expect(tasks.map((task: { id: string }) => task.id)).toEqual([overridden.id, quick.id]);
    expect(tasks[0]).toEqual({
      id: overridden.id,
      title: "API Override Task",
      effectiveTier: "major-implementation",
      tierRecommendation: "standard-change",
      hasOverride: true,
      latestRevisionNumber: 1,
      packTier: "major-implementation",
      updatedAt: overridden.updatedAt,
    });
    expect(tasks[1]).toMatchObject({
      id: quick.id,
      title: "API Quick Change Task",
      effectiveTier: "quick-change",
      tierRecommendation: "quick-change",
      hasOverride: false,
      latestRevisionNumber: 1,
      packTier: "quick-change",
    });

    const detailResponse = await request.get(`/api/tasks/${overridden.id}`);
    expect(detailResponse.status()).toBe(200);
    expect(await detailResponse.json()).toEqual(overridden);
  });
});
