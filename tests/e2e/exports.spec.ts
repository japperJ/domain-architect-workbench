import { readFileSync } from "node:fs";

import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { strFromU8, unzipSync } from "fflate";

import { resetE2eDatabase } from "./support/database";

const QUICK_TITLE = "Add delivery-window to click-and-collect confirmation email";
const QUICK_SLUG = "add-delivery-window-to-click-and-collect-confirm";

const QUICK_KEYS = [
  "task-brief",
  "sizing-rationale",
  "impact-checklist",
  "affected-components-owners",
  "acceptance-criteria",
  "implementation-checklist",
  "decision-note",
  "review-checklist",
] as const;

const QUICK_FILENAMES = QUICK_KEYS.map(
  (key, index) => `${String(index + 1).padStart(2, "0")}-${key}.md`,
);

interface ManifestRating {
  key: string;
  label: string;
  rating: number;
  anchor: string;
}

interface ManifestArtifact {
  position: number;
  key: string;
  title: string;
  group: string;
  filename: string;
}

interface ExportManifest {
  app: { name: string; version: string };
  manifestSchemaVersion: number;
  exportedAt: string;
  task: { id: string; title: string; rawRequest: string; requester: string | null };
  sizing: {
    ratings: ManifestRating[];
    totalScore: number;
    maxScore: number;
    tierRecommendation: string;
    tierOverride: { tier: string; tierLabel: string; justification: string } | null;
    effectiveTier: string;
  };
  revision: {
    number: number;
    source: string;
    baseRevisionNumber: number | null;
    packTier: string;
    packTierLabel: string;
    aiTailoring: { outcome: string };
  };
  packTierMismatch: boolean;
  artifacts: ManifestArtifact[];
}

interface ArtifactSnapshot {
  key: string;
  title: string;
  group: string;
  position: number;
  markdown: string;
}

interface TaskDetailResponse {
  id: string;
  title: string;
  requester: string | null;
  effectiveTier: string;
  latestRevisionNumber: number;
  latestRevision: {
    number: number;
    source: string;
    packTier: string;
    artifacts: ArtifactSnapshot[];
  };
  revisions: Array<{ number: number; source: string }>;
  packTierMismatch: boolean;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

async function loadSeedFromMenu(page: Page, title: string): Promise<void> {
  await page.goto("/");
  await page.getByRole("button", { name: "Load example" }).click();
  await page.getByRole("menuitem", { name: new RegExp(escapeRegExp(title)) }).click();
  await expect(page).toHaveURL(/\/tasks\/[0-9a-f-]+$/i);
  await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
}

function taskIdFromUrl(page: Page): string {
  const id = new URL(page.url()).pathname.split("/").filter(Boolean).at(-1);
  if (!id) {
    throw new Error(`Could not read the Task id from ${page.url()}`);
  }
  return id;
}

async function fetchTask(
  request: APIRequestContext,
  taskId: string,
): Promise<TaskDetailResponse> {
  const response = await request.get(`/api/tasks/${taskId}`);
  expect(response.status()).toBe(200);
  return (await response.json()) as TaskDetailResponse;
}

async function downloadFromMenu(
  page: Page,
  kind: "zip" | "markdown",
): Promise<{ suggestedFilename: string; bytes: Uint8Array }> {
  await page.getByRole("button", { name: "Export", exact: true }).click();
  const item =
    kind === "zip"
      ? page.getByRole("menuitem", { name: /Download ZIP/ })
      : page.getByRole("menuitem", { name: /Download combined Markdown/ });
  await expect(item).toBeVisible();

  const downloadPromise = page.waitForEvent("download");
  await item.click();
  const download = await downloadPromise;
  const path = await download.path();
  expect(path).not.toBeNull();
  const bytes = new Uint8Array(readFileSync(path!));

  const confirmation =
    kind === "zip" ? "Started ZIP download" : "Started combined Markdown download";
  await expect(page.getByRole("status").filter({ hasText: confirmation })).toBeVisible();
  return { suggestedFilename: download.suggestedFilename(), bytes };
}

function readManifest(bytes: Uint8Array): {
  entries: Record<string, Uint8Array>;
  manifest: ExportManifest;
} {
  const entries = unzipSync(bytes);
  const manifestText = strFromU8(entries["manifest.json"]!);
  return {
    entries,
    manifest: JSON.parse(manifestText) as ExportManifest,
  };
}

function expectCatalogOrder(artifacts: ArtifactSnapshot[], filenames: string[]): void {
  expect(artifacts.map((artifact) => artifact.key)).toEqual([...QUICK_KEYS]);
  expect(artifacts.map((artifact) => artifact.position)).toEqual(
    QUICK_KEYS.map((_, index) => index + 1),
  );
  expect(filenames).toEqual(QUICK_FILENAMES);
}

function expectCombinedDocument(
  markdown: string,
  detail: TaskDetailResponse,
  expectedRevision: { number: number; sourceLabel: string; sourceSlug: string },
): void {
  expect(markdown.startsWith(`# ${detail.title} — Output Pack\n`)).toBe(true);
  expect(markdown).toContain(`- **Requester:** ${detail.requester}\n`);
  expect(markdown).toContain(`- **Revision:** ${expectedRevision.number}\n`);
  expect(markdown).toContain(
    `- **Revision source:** ${expectedRevision.sourceLabel} (\`${expectedRevision.sourceSlug}\`)\n`,
  );
  expect(markdown).toContain("## Table of Contents");
  expect(markdown).toContain("| Scoring Factor | Rating | Anchor |");

  let previousIndex = markdown.indexOf("## Table of Contents");
  for (const [index, artifact] of detail.latestRevision.artifacts.entries()) {
    const tocEntry = `${index + 1}. ${artifact.title} (\`${artifact.key}\`)`;
    const tocIndex = markdown.indexOf(tocEntry);
    expect(tocIndex, tocEntry).toBeGreaterThan(previousIndex);
    previousIndex = tocIndex;
  }

  const bodies = detail.latestRevision.artifacts.map((artifact) => artifact.markdown);
  const indexes = bodies.map((body) => markdown.indexOf(body));
  for (const [index, bodyIndex] of indexes.entries()) {
    expect(bodyIndex, detail.latestRevision.artifacts[index]!.key).toBeGreaterThanOrEqual(0);
    if (index > 0) {
      expect(bodyIndex).toBeGreaterThan(indexes[index - 1]!);
      const previousBody = bodies[index - 1]!;
      const between = markdown.slice(
        indexes[index - 1]! + previousBody.length,
        bodyIndex,
      );
      expect(between).toBe("\n\n---\n\n");
    }
  }
}

test.beforeEach(() => {
  resetE2eDatabase();
});

test.describe("Exports", () => {
  test("downloads the latest Revision as a ZIP and combined Markdown with correct headers, manifest, TOC, and Artifact order", async ({
    page,
    request,
  }) => {
    await loadSeedFromMenu(page, QUICK_TITLE);
    const taskId = taskIdFromUrl(page);
    const detail = await fetchTask(request, taskId);
    expect(detail.latestRevisionNumber).toBe(1);
    expectCatalogOrder(detail.latestRevision.artifacts, QUICK_FILENAMES);

    // Direct API headers for both formats.
    const zipResponse = await request.get(`/api/tasks/${taskId}/export?format=zip`);
    expect(zipResponse.status()).toBe(200);
    expect(zipResponse.headers()["content-type"]).toBe("application/zip");
    expect(zipResponse.headers()["content-disposition"]).toBe(
      `attachment; filename="${QUICK_SLUG}-quick-change-r1.zip"`,
    );
    expect(zipResponse.headers()["cache-control"]).toContain("no-store");
    const zipBody = await zipResponse.body();
    expect(Number(zipResponse.headers()["content-length"])).toBe(zipBody.byteLength);

    const markdownResponse = await request.get(`/api/tasks/${taskId}/export?format=markdown`);
    expect(markdownResponse.status()).toBe(200);
    expect(markdownResponse.headers()["content-type"]).toBe("text/markdown; charset=utf-8");
    expect(markdownResponse.headers()["content-disposition"]).toBe(
      `attachment; filename="${QUICK_SLUG}-quick-change-r1.md"`,
    );
    expect(markdownResponse.headers()["cache-control"]).toContain("no-store");
    const markdownBody = await markdownResponse.body();
    expect(Number(markdownResponse.headers()["content-length"])).toBe(markdownBody.byteLength);

    const invalidFormat = await request.get(`/api/tasks/${taskId}/export?format=pdf`);
    expect(invalidFormat.status()).toBe(400);
    const invalidBody = (await invalidFormat.json()) as {
      code: string;
      fields?: Record<string, string>;
    };
    expect(invalidBody.code).toBe("VALIDATION_ERROR");
    expect(invalidBody.fields?.format).toBeTruthy();

    const missingFormat = await request.get(`/api/tasks/${taskId}/export`);
    expect(missingFormat.status()).toBe(400);

    const unknownTask = await request.get(
      "/api/tasks/00000000-0000-4000-8000-000000000000/export?format=zip",
    );
    expect(unknownTask.status()).toBe(404);

    // ZIP download from the Export menu, read from disk.
    const zipDownload = await downloadFromMenu(page, "zip");
    expect(zipDownload.suggestedFilename).toBe(`${QUICK_SLUG}-quick-change-r1.zip`);
    const { entries, manifest } = readManifest(zipDownload.bytes);
    expect(Object.keys(entries)).toEqual([...QUICK_FILENAMES, "manifest.json"]);
    expect(manifest.app).toEqual({ name: "Domain Architect Workbench", version: "1.0.0" });
    expect(manifest.manifestSchemaVersion).toBe(1);
    expect(Number.isNaN(Date.parse(manifest.exportedAt))).toBe(false);
    expect(manifest.task).toMatchObject({ id: taskId, title: QUICK_TITLE });
    expect(manifest.sizing.ratings.map((rating) => rating.key)).toEqual([
      "blastRadius",
      "reversibility",
      "dataContractImpact",
      "nfrSecurityCompliance",
      "uncertaintyNovelty",
      "dependencyCoordination",
      "investmentStrategicImpact",
    ]);
    expect(manifest.sizing.ratings).toHaveLength(7);
    expect(manifest.sizing.maxScore).toBe(21);
    expect(manifest.sizing.totalScore).toBe(2);
    expect(manifest.sizing.effectiveTier).toBe("quick-change");
    expect(manifest.sizing.tierRecommendation).toBe("quick-change");
    expect(manifest.revision).toMatchObject({
      number: 1,
      source: "generated",
      packTier: "quick-change",
      packTierLabel: "Quick Change",
    });
    expect(manifest.revision.aiTailoring.outcome).toBe("not_requested");
    expect(manifest.packTierMismatch).toBe(false);
    expect(manifest.artifacts.map((artifact) => artifact.filename)).toEqual(QUICK_FILENAMES);
    expect(manifest.artifacts.map((artifact) => artifact.position)).toEqual(
      QUICK_KEYS.map((_, index) => index + 1),
    );
    for (const artifact of detail.latestRevision.artifacts) {
      const filename = `${String(artifact.position).padStart(2, "0")}-${artifact.key}.md`;
      expect(strFromU8(entries[filename]!)).toBe(artifact.markdown);
    }

    // Combined Markdown download from the Export menu.
    const markdownDownload = await downloadFromMenu(page, "markdown");
    expect(markdownDownload.suggestedFilename).toBe(`${QUICK_SLUG}-quick-change-r1.md`);
    const combined = strFromU8(markdownDownload.bytes);
    expectCombinedDocument(combined, detail, { number: 1, sourceLabel: "Generated", sourceSlug: "generated" });
    expect(combined).toContain("- **Effective Tier:** Quick Change (`quick-change`)\n");
    expect(combined).toContain("- **Pack Tier:** Quick Change (`quick-change`)\n");
    expect(combined).toContain("- **Total score:** 2 / 21\n");
  });

  test("exports the new latest Revision after an edit, including while an earlier Revision is viewed read-only", async ({
    page,
    request,
  }) => {
    await loadSeedFromMenu(page, QUICK_TITLE);
    const taskId = taskIdFromUrl(page);

    const pane = page.getByRole("region", { name: /^Artifact: / });
    await pane.getByRole("button", { name: "Edit", exact: true }).click();
    const editedMarkdown = "# Task Brief\n\nExport marker: edited through the browser.";
    const editor = pane.getByLabel("Markdown");
    await editor.fill(editedMarkdown);
    await pane.getByRole("button", { name: "Save changes" }).click();
    await expect(
      page.getByRole("status").filter({ hasText: "Artifact saved as Revision 2" }),
    ).toBeVisible();

    await page.getByRole("tab", { name: "Revisions" }).click();
    await page.getByRole("button", { name: "View Revision 1" }).click();
    await expect(page.getByRole("region", { name: "Read-only Revision" })).toBeVisible();

    const zipDownload = await downloadFromMenu(page, "zip");
    expect(zipDownload.suggestedFilename).toBe(`${QUICK_SLUG}-quick-change-r2.zip`);
    const { entries, manifest } = readManifest(zipDownload.bytes);
    expect(manifest.revision).toMatchObject({
      number: 2,
      source: "edited",
      baseRevisionNumber: 1,
      packTier: "quick-change",
    });
    expect(strFromU8(entries["01-task-brief.md"]!)).toBe(editedMarkdown);
    expect(manifest.artifacts).toHaveLength(8);

    const markdownDownload = await downloadFromMenu(page, "markdown");
    expect(markdownDownload.suggestedFilename).toBe(`${QUICK_SLUG}-quick-change-r2.md`);
    const combined = strFromU8(markdownDownload.bytes);
    const detail = await fetchTask(request, taskId);
    expect(detail.latestRevisionNumber).toBe(2);
    expect(detail.revisions.map((revision) => revision.number)).toEqual([2, 1]);
    expect(combined).toContain("- **Revision:** 2\n");
    expect(combined).toContain("- **Revision source:** Edited (`edited`)\n");
    expect(combined).toContain(editedMarkdown);
    expectCombinedDocument(combined, detail, { number: 2, sourceLabel: "Edited", sourceSlug: "edited" });
  });

  test("exports both the effective Tier and the Revision pack Tier when they mismatch", async ({
    page,
    request,
  }) => {
    await loadSeedFromMenu(page, QUICK_TITLE);
    const taskId = taskIdFromUrl(page);

    const tierResponse = await request.patch(`/api/tasks/${taskId}/tier`, {
      data: {
        tier: "standard-change",
        justification: "Cross-team validation needs the Standard Change Artifacts.",
      },
    });
    expect(tierResponse.status()).toBe(200);
    const changed = await fetchTask(request, taskId);
    expect(changed.effectiveTier).toBe("standard-change");
    expect(changed.latestRevision.packTier).toBe("quick-change");
    expect(changed.packTierMismatch).toBe(true);

    await page.reload();
    await expect(
      page.getByRole("status", { name: "Output Pack Tier mismatch" }),
    ).toBeVisible();

    const zipDownload = await downloadFromMenu(page, "zip");
    expect(zipDownload.suggestedFilename).toBe(`${QUICK_SLUG}-quick-change-r1.zip`);
    const { manifest } = readManifest(zipDownload.bytes);
    expect(manifest.sizing.effectiveTier).toBe("standard-change");
    expect(manifest.sizing.tierOverride).toMatchObject({
      tier: "standard-change",
      tierLabel: "Standard Change",
      justification: "Cross-team validation needs the Standard Change Artifacts.",
    });
    expect(manifest.revision).toMatchObject({
      packTier: "quick-change",
      packTierLabel: "Quick Change",
    });
    expect(manifest.packTierMismatch).toBe(true);

    const markdownDownload = await downloadFromMenu(page, "markdown");
    const combined = strFromU8(markdownDownload.bytes);
    expect(combined).toContain("- **Effective Tier:** Standard Change (`standard-change`)\n");
    expect(combined).toContain("- **Pack Tier:** Quick Change (`quick-change`)\n");
    expect(combined).toContain("Cross-team validation needs the Standard Change Artifacts.");
    expect(combined).toContain(
      "> **Pack/Tier mismatch:** this Output Pack (Revision 1) was generated for Quick Change (`quick-change`), while the Task's effective Tier is Standard Change (`standard-change`).",
    );
  });
});
