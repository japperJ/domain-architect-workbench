import { expect, test, type Page } from "@playwright/test";

import { resetE2eDatabase } from "./support/database";

const FULL_CATALOG = [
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

const SEEDS = [
  {
    key: "quick-change",
    title: "Add delivery-window to click-and-collect confirmation email",
    tier: "quick-change",
    tierLabel: "Quick Change",
    totalScore: 2,
    count: 8,
    groups: [{ label: "Core", count: 8 }],
  },
  {
    key: "standard-change",
    title: "Expose real-time stock availability to partner marketplace API",
    tier: "standard-change",
    tierLabel: "Standard Change",
    totalScore: 11,
    count: 17,
    groups: [
      { label: "Core", count: 8 },
      { label: "Standard", count: 9 },
    ],
  },
  {
    key: "major-implementation",
    title: "Launch usage-based subscription billing in a new region",
    tier: "major-implementation",
    tierLabel: "Major Implementation",
    totalScore: 20,
    count: 25,
    groups: [
      { label: "Core", count: 8 },
      { label: "Standard", count: 9 },
      { label: "Major", count: 8 },
    ],
  },
] as const;

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

async function loadSeedFromMenu(page: Page, seed: (typeof SEEDS)[number]): Promise<void> {
  await page.goto("/");
  await page.getByRole("button", { name: "Load example" }).click();
  await page.getByRole("menuitem", { name: new RegExp(escapeRegExp(seed.title)) }).click();
  await expect(page).toHaveURL(/\/tasks\/[0-9a-f-]+$/i);
  await expect(page.getByRole("heading", { level: 1, name: seed.title })).toBeVisible();
}

const diagramArtifacts = [
  { key: "as-is-to-be", expectedDiagrams: 2 },
  { key: "context-map", expectedDiagrams: 1 },
  { key: "target-architecture", expectedDiagrams: 1 },
] as const;

// The Playwright run shares one temporary database, so each test starts from a
// clean state and creates every Task it checks itself.
test.beforeEach(() => {
  resetE2eDatabase();
});

test.describe("Seed Examples and cumulative Artifact Catalogs", () => {
  test("dashboard Load example menu and /api/examples list all three Seed Examples", async ({
    page,
    request,
  }) => {
    const response = await request.get("/api/examples");
    expect(response.status()).toBe(200);
    expect(await response.json()).toEqual(
      SEEDS.map(({ key, title, tier, totalScore }) => ({ key, title, tier, totalScore })),
    );

    await page.goto("/");
    await page.getByRole("button", { name: "Load example" }).click();
    const menu = page.getByRole("menu", { name: "Load example" });
    await expect(menu).toBeVisible();
    const items = menu.getByRole("menuitem");
    await expect(items).toHaveCount(3);
    for (const [index, seed] of SEEDS.entries()) {
      await expect(items.nth(index)).toContainText(seed.title);
      await expect(items.nth(index)).toContainText(seed.tierLabel);
      await expect(items.nth(index)).toContainText(`${seed.totalScore} / 21`);
    }
  });

  for (const seed of SEEDS) {
    test(`loads ${seed.key}: ${seed.tierLabel} with ${seed.count} Artifacts grouped and ordered by the Artifact Catalog`, async ({
      page,
    }) => {
      await loadSeedFromMenu(page, seed);

      await expect(page.getByText(seed.tierLabel, { exact: true }).first()).toBeVisible();
      await expect(page.getByText(`Pack Tier: ${seed.tierLabel}`)).toBeVisible();
      await expect(page.getByText("Revision 1").first()).toBeVisible();

      const navigator = page.getByRole("navigation", { name: "Artifact navigator" });
      await expect(navigator).toBeVisible();

      const groupHeadings = navigator.getByRole("heading");
      await expect(groupHeadings).toHaveCount(seed.groups.length);
      for (const [index, group] of seed.groups.entries()) {
        await expect(groupHeadings.nth(index)).toContainText(group.label);
        await expect(groupHeadings.nth(index)).toContainText(String(group.count));
      }
      await expect(navigator.getByRole("heading", { name: /^Major/ })).toHaveCount(
        seed.key === "major-implementation" ? 1 : 0,
      );

      const artifactButtons = navigator.getByRole("button");
      await expect(artifactButtons).toHaveCount(seed.count);
      for (const artifact of FULL_CATALOG.slice(0, seed.count)) {
        const button = artifactButtons.nth(artifact.position - 1);
        await expect(button, artifact.key).toContainText(
          String(artifact.position).padStart(2, "0"),
        );
        await expect(button, artifact.key).toContainText(artifact.title);
      }
      await expect(artifactButtons.nth(0)).toHaveAttribute("aria-current", "true");

      const pane = page.getByRole("region", { name: /Artifact/ });
      for (const position of [1, 9, 18].filter((candidate) => candidate <= seed.count)) {
        const artifact = FULL_CATALOG[position - 1];
        await artifactButtons.nth(position - 1).click();
        await expect(artifactButtons.nth(position - 1)).toHaveAttribute("aria-current", "true");
        await expect(
          page.getByRole("region", { name: `Artifact: ${artifact.title}` }),
        ).toBeVisible();
        await expect(
          pane.getByRole("heading", { level: 1, name: artifact.title }),
        ).toBeVisible();
        await expect(pane.getByText(artifact.key, { exact: true })).toBeVisible();
        await expect(pane.getByText(artifact.group, { exact: true }).first()).toBeVisible();
        await expect(
          pane.getByText(String(artifact.position).padStart(2, "0"), { exact: true }),
        ).toBeVisible();
      }
    });
  }

  test("Mermaid Artifacts render SVGs in light and dark themes and re-render on theme toggle", async ({
    page,
  }) => {
    const major = SEEDS[2];
    await loadSeedFromMenu(page, major);
    const navigator = page.getByRole("navigation", { name: "Artifact navigator" });
    const pane = page.getByRole("region", { name: /Artifact/ });
    const lightSnapshots: Record<string, string[]> = {};

    for (const diagram of diagramArtifacts) {
      const catalogEntry = FULL_CATALOG.find((entry) => entry.key === diagram.key);
      if (!catalogEntry) throw new Error(`Missing catalog entry for ${diagram.key}`);
      await navigator.getByRole("button").nth(catalogEntry.position - 1).click();
      await expect(pane.getByRole("heading", { level: 1, name: catalogEntry.title })).toBeVisible();

      const figures = pane.locator("[data-mermaid-diagram]");
      await expect(figures).toHaveCount(diagram.expectedDiagrams);
      for (let index = 0; index < diagram.expectedDiagrams; index += 1) {
        const figure = figures.nth(index);
        await expect(figure).toHaveAttribute("data-mermaid-status", "ready", { timeout: 20_000 });
        await expect(figure).toHaveAttribute("data-mermaid-theme", "light");
        await expect(figure.getByRole("alert")).toHaveCount(0);
        await expect(figure.locator("[data-mermaid-canvas] svg").first()).toBeVisible();
        const canvasText = await figure.locator("[data-mermaid-canvas]").textContent();
        expect(canvasText, diagram.key).toContain("Billing Engine");
        expect(canvasText, diagram.key).toContain("Payments Provider");
      }
      lightSnapshots[diagram.key] = await figures.evaluateAll((nodes) =>
        nodes.map((node) => node.querySelector("[data-mermaid-canvas] svg")?.outerHTML ?? ""),
      );
      for (const snapshot of lightSnapshots[diagram.key]) {
        expect(snapshot.length).toBeGreaterThan(100);
      }
    }

    await page.getByRole("button", { name: "Switch to dark theme" }).click();
    await expect(page.locator("html")).toHaveClass(/dark/);

    for (const diagram of diagramArtifacts) {
      const catalogEntry = FULL_CATALOG.find((entry) => entry.key === diagram.key);
      if (!catalogEntry) throw new Error(`Missing catalog entry for ${diagram.key}`);
      await navigator.getByRole("button").nth(catalogEntry.position - 1).click();
      await expect(pane.getByRole("heading", { level: 1, name: catalogEntry.title })).toBeVisible();

      const figures = pane.locator("[data-mermaid-diagram]");
      await expect(figures).toHaveCount(diagram.expectedDiagrams);
      for (let index = 0; index < diagram.expectedDiagrams; index += 1) {
        const figure = figures.nth(index);
        await expect(figure).toHaveAttribute("data-mermaid-status", "ready", { timeout: 20_000 });
        await expect(figure).toHaveAttribute("data-mermaid-theme", "dark");
        await expect(figure.getByRole("alert")).toHaveCount(0);
        await expect(figure.locator("[data-mermaid-canvas] svg").first()).toBeVisible();
        await expect
          .poll(
            async () =>
              figure
                .locator("[data-mermaid-canvas]")
                .evaluate((node) => node.querySelector("svg")?.outerHTML ?? ""),
            { timeout: 20_000 },
          )
          .not.toBe(lightSnapshots[diagram.key][index]);
        const canvasText = await figure.locator("[data-mermaid-canvas]").textContent();
        expect(canvasText, diagram.key).toContain("Billing Engine");
      }
    }
  });

  test("broken Mermaid source shows an inline error with visible source and never breaks the page", async ({
    page,
    request,
  }) => {
    const loadResponse = await request.post("/api/examples/standard-change/load");
    expect(loadResponse.status()).toBe(201);
    const detail = (await loadResponse.json()) as { id: string; title: string };
    const brokenSource = [
      "# As-Is / To-Be View",
      "",
      "## As-Is Flow",
      "",
      "```mermaid",
      "flowchart LR",
      '  A["Broken --> -->',
      "```",
      "",
      "## To-Be Flow",
      "",
      "Broken diagram source fixture.",
      "",
      "## Key Differences",
      "",
      "Broken diagram source fixture.",
      "",
      "## Diagram Notes",
      "",
      "Broken diagram source fixture.",
    ].join("\n");
    const editResponse = await request.post(
      `/api/tasks/${detail.id}/artifacts/as-is-to-be/edit`,
      { data: { markdown: brokenSource } },
    );
    expect(editResponse.status()).toBe(200);
    const edited = (await editResponse.json()) as { latestRevisionNumber: number };
    expect(edited.latestRevisionNumber).toBe(2);

    const pageErrors: string[] = [];
    page.on("pageerror", (error) => pageErrors.push(error.message));

    await page.goto(`/tasks/${detail.id}`);
    await expect(page.getByRole("heading", { level: 1, name: detail.title })).toBeVisible();
    await expect(page.getByText("Revision 2").first()).toBeVisible();
    const navigator = page.getByRole("navigation", { name: "Artifact navigator" });
    await expect(navigator.getByRole("button")).toHaveCount(17);

    const asIsToBePosition = FULL_CATALOG.find((entry) => entry.key === "as-is-to-be")?.position ?? 0;
    await navigator.getByRole("button").nth(asIsToBePosition - 1).click();
    const pane = page.getByRole("region", { name: /Artifact/ });
    await expect(
      pane.getByRole("heading", { level: 1, name: "As-Is / To-Be View" }),
    ).toBeVisible();

    const figure = pane.locator("[data-mermaid-diagram]");
    await expect(figure).toHaveCount(1);
    await expect(figure).toHaveAttribute("data-mermaid-status", "error", { timeout: 20_000 });
    const alert = figure.getByRole("alert");
    await expect(alert).toBeVisible();
    await expect(alert).toContainText(/could not be rendered/i);

    const source = figure.locator("[data-mermaid-source]");
    await expect(source).toBeVisible();
    await expect(source).toContainText("flowchart LR");
    await expect(source).toContainText('A["Broken --> -->');
    await expect(figure.locator("[data-mermaid-canvas] svg")).toHaveCount(0);

    // The rest of the workspace remains usable after a diagram failure.
    await navigator.getByRole("button").nth(0).click();
    await expect(pane.getByRole("heading", { level: 1, name: "Task Brief" })).toBeVisible();
    await expect(page.getByText(detail.title, { exact: true }).first()).toBeVisible();
    expect(pageErrors).toEqual([]);
  });

  test("HTTP API loads each Seed Example with its documented Tier and total, creates separate persisted Tasks, and never uses AI Tailoring", async ({
    page,
    request,
  }) => {
    const createdIds: string[] = [];
    for (const seed of SEEDS) {
      const firstResponse = await request.post(`/api/examples/${seed.key}/load`);
      expect(firstResponse.status(), seed.key).toBe(201);
      const first = await firstResponse.json();
      expect(first).toMatchObject({
        title: seed.title,
        totalScore: seed.totalScore,
        tierRecommendation: seed.tier,
        tierOverride: null,
        effectiveTier: seed.tier,
        latestRevisionNumber: 1,
        packTierMismatch: false,
      });
      expect(first.latestRevision).toMatchObject({
        number: 1,
        source: "generated",
        baseRevisionNumber: null,
        packTier: seed.tier,
        aiTailoring: {
          requested: false,
          outcome: "not_requested",
          model: null,
          tailoredKeys: [],
          fallenBackKeys: [],
          message: null,
        },
      });
      expect(first.latestRevision.artifacts).toHaveLength(seed.count);
      expect(
        first.latestRevision.artifacts.map(
          (artifact: { position: number; key: string; title: string; group: string }) => ({
            position: artifact.position,
            key: artifact.key,
            title: artifact.title,
            group: artifact.group,
          }),
        ),
      ).toEqual(
        FULL_CATALOG.slice(0, seed.count).map((artifact) => ({
          ...artifact,
          group: artifact.group.toLowerCase(),
        })),
      );

      const secondResponse = await request.post(`/api/examples/${seed.key}/load`);
      expect(secondResponse.status(), seed.key).toBe(201);
      const second = await secondResponse.json();
      expect(second.id).not.toBe(first.id);
      expect(second.latestRevision.artifacts).toEqual(first.latestRevision.artifacts);
      createdIds.push(first.id, second.id);
    }

    const tasksResponse = await request.get("/api/tasks");
    expect(tasksResponse.status()).toBe(200);
    const tasks = (await tasksResponse.json()) as Array<{ id: string; title: string; effectiveTier: string }>;
    expect(tasks).toHaveLength(createdIds.length);
    expect(new Set(tasks.map((task) => task.id))).toEqual(new Set(createdIds));
    for (const seed of SEEDS) {
      expect(
        tasks.filter((task) => task.title === seed.title && task.effectiveTier === seed.tier),
      ).toHaveLength(2);
    }

    await page.goto("/");
    for (const seed of SEEDS) {
      const link = page.getByRole("link", { name: new RegExp(escapeRegExp(seed.title)) }).first();
      await expect(link).toBeVisible();
      await expect(link).toContainText(seed.tierLabel);
    }
    await page
      .getByRole("link", { name: new RegExp(escapeRegExp(SEEDS[1].title)) })
      .first()
      .click();
    await expect(page).toHaveURL(/\/tasks\/[0-9a-f-]+$/i);
    await expect(page.getByRole("heading", { level: 1, name: SEEDS[1].title })).toBeVisible();
    await expect(
      page.getByRole("navigation", { name: "Artifact navigator" }).getByRole("button"),
    ).toHaveCount(17);
  });
});
