import { strFromU8, unzipSync } from "fflate";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { ApiError } from "@/application/errors";
import { ARTIFACT_CATALOG, artifactsForTier } from "@/domain/artifacts/catalog";
import { artifactFilename } from "@/domain/export";
import {
  createTempDatabasePath,
  openTestWorkbench,
  sequenceIds,
  type TempDatabase,
  type TestWorkbench,
} from "../support/temp-db";

const EXPORTED_AT = "2026-05-06T07:08:09.000Z";

const QUICK_TITLE_SLUG = "add-delivery-window-to-click-and-collect-confirm";
const QUICK_TITLE = "Add delivery-window to click-and-collect confirmation email";

function fixedClock() {
  return { now: () => EXPORTED_AT };
}

function rowCounts(db: TestWorkbench["db"]): Record<string, number> {
  const count = (table: string) =>
    Number((db.prepare(`SELECT COUNT(*) AS count FROM ${table}`).get() as { count: number }).count);
  return {
    tasks: count("tasks"),
    revisions: count("revisions"),
    revisionArtifacts: count("revision_artifacts"),
    auditEvents: count("audit_events"),
  };
}

async function expectApiError(
  promise: Promise<unknown>,
  expected: { status: number; code: string },
): Promise<ApiError> {
  let caught: unknown;
  try {
    await promise;
  } catch (error) {
    caught = error;
  }
  expect(caught).toBeInstanceOf(ApiError);
  const apiError = caught as ApiError;
  expect(apiError.status).toBe(expected.status);
  expect(apiError.code).toBe(expected.code);
  return apiError;
}

let temp: TempDatabase;
let workbench: TestWorkbench;

beforeEach(() => {
  temp = createTempDatabasePath();
  workbench = openTestWorkbench(temp.dbPath, {
    clock: fixedClock(),
    idSource: sequenceIds("export"),
  });
});

afterEach(() => {
  try {
    workbench.close();
  } catch {
    // already closed by a test
  }
  temp.cleanup();
});

describe("exporting the latest Revision as a ZIP", () => {
  it("returns an application/zip attachment named from the Task slug, pack Tier, and Revision number without mutating state", async () => {
    const created = await workbench.services.loadSeedExample("quick-change");
    const before = rowCounts(workbench.db);

    const download = await workbench.services.exportTask(created.id, "zip");

    expect(download.contentType).toBe("application/zip");
    expect(download.filename).toBe(`${QUICK_TITLE_SLUG}-quick-change-r1.zip`);
    const entries = unzipSync(download.body);
    expect(Object.keys(entries)).toEqual([
      ...artifactsForTier("quick-change").map(artifactFilename),
      "manifest.json",
    ]);
    const manifest = JSON.parse(strFromU8(entries["manifest.json"]!)) as {
      exportedAt: string;
      task: { title: string; id: string };
      revision: { number: number; packTier: string; aiTailoring: { outcome: string } };
      sizing: { effectiveTier: string; totalScore: number };
      packTierMismatch: boolean;
      artifacts: Array<{ position: number; key: string; filename: string }>;
    };
    expect(manifest.exportedAt).toBe(EXPORTED_AT);
    expect(manifest.task).toMatchObject({ id: created.id, title: QUICK_TITLE });
    expect(manifest.revision).toMatchObject({ number: 1, packTier: "quick-change" });
    expect(manifest.sizing).toMatchObject({ effectiveTier: "quick-change", totalScore: 2 });
    expect(manifest.revision.aiTailoring.outcome).toBe("not_requested");
    expect(manifest.packTierMismatch).toBe(false);
    expect(manifest.artifacts.map((artifact) => artifact.key)).toEqual(
      ARTIFACT_CATALOG.slice(0, 8).map((artifact) => artifact.key),
    );

    expect(rowCounts(workbench.db)).toEqual(before);
    const after = await workbench.services.getTaskDetail(created.id);
    expect(after.updatedAt).toBe(created.updatedAt);
    expect(after.auditTrail).toEqual(created.auditTrail);
    expect(after.revisions).toEqual(created.revisions);
    expect(after.latestRevision).toEqual(created.latestRevision);
  });

  it("returns a text/markdown attachment whose metadata, TOC, and stored Artifact bodies are in catalog order", async () => {
    const created = await workbench.services.loadSeedExample("quick-change");

    const download = await workbench.services.exportTask(created.id, "markdown");

    expect(download.contentType).toBe("text/markdown; charset=utf-8");
    expect(download.filename).toBe(`${QUICK_TITLE_SLUG}-quick-change-r1.md`);
    const markdown = strFromU8(download.body);
    expect(markdown.startsWith(`# ${QUICK_TITLE} — Output Pack\n`)).toBe(true);
    expect(markdown).toContain("- **Requester:** Customer Experience team\n");
    expect(markdown).toContain("- **Effective Tier:** Quick Change (`quick-change`)\n");
    expect(markdown).toContain("- **Pack Tier:** Quick Change (`quick-change`)\n");
    expect(markdown).toContain("- **Total score:** 2 / 21\n");
    expect(markdown).toContain("- **Revision:** 1\n");
    expect(markdown).toContain("- **Revision source:** Generated (`generated`)\n");

    let previousIndex = markdown.indexOf("## Table of Contents");
    for (const [index, artifact] of created.latestRevision.artifacts.entries()) {
      const tocEntry = `${index + 1}. ${artifact.title} (\`${artifact.key}\`)`;
      const tocIndex = markdown.indexOf(tocEntry);
      expect(tocIndex, tocEntry).toBeGreaterThan(previousIndex);
      previousIndex = tocIndex;
      expect(markdown).toContain(artifact.markdown);
    }

    const firstArtifactIndex = markdown.indexOf(created.latestRevision.artifacts[0]!.markdown);
    const secondArtifactIndex = markdown.indexOf(created.latestRevision.artifacts[1]!.markdown);
    const between = markdown.slice(
      firstArtifactIndex + created.latestRevision.artifacts[0]!.markdown.length,
      secondArtifactIndex,
    );
    expect(between).toBe("\n\n---\n\n");
    expect(markdown.endsWith("\n")).toBe(true);
  });

  it("always exports the new latest Revision after an edit, a Regeneration, and a Restore", async () => {
    const created = await workbench.services.loadSeedExample("quick-change");
    const editedMarkdown = "# Sizing Rationale\n\nEdited export marker 12345";
    const originalRationale = created.latestRevision.artifacts.find(
      (artifact) => artifact.key === "sizing-rationale",
    )!;

    const edited = await workbench.services.editArtifact(created.id, "sizing-rationale", {
      markdown: editedMarkdown,
    });
    expect(edited.latestRevisionNumber).toBe(2);

    let zip = unzipSync((await workbench.services.exportTask(created.id, "zip")).body);
    let manifest = JSON.parse(strFromU8(zip["manifest.json"]!)) as {
      revision: { number: number; source: string; baseRevisionNumber: number | null };
    };
    expect(manifest.revision).toMatchObject({
      number: 2,
      source: "edited",
      baseRevisionNumber: 1,
    });
    expect(strFromU8(zip["02-sizing-rationale.md"]!)).toBe(editedMarkdown);
    const markdown = strFromU8(
      (await workbench.services.exportTask(created.id, "markdown")).body,
    );
    expect(markdown).toContain(editedMarkdown);
    expect(markdown).toContain("- **Revision:** 2\n");
    expect(markdown).toContain("- **Revision source:** Edited (`edited`)\n");

    const regenerated = await workbench.services.regenerate(created.id, {});
    expect(regenerated.latestRevisionNumber).toBe(3);
    zip = unzipSync((await workbench.services.exportTask(created.id, "zip")).body);
    manifest = JSON.parse(strFromU8(zip["manifest.json"]!)) as {
      revision: { number: number; source: string; baseRevisionNumber: number | null };
    };
    expect(manifest.revision).toMatchObject({
      number: 3,
      source: "regenerated",
      baseRevisionNumber: null,
    });
    expect(strFromU8(zip["02-sizing-rationale.md"]!)).not.toContain("Edited export marker 12345");

    const restored = await workbench.services.restoreRevision(created.id, 1);
    expect(restored.latestRevisionNumber).toBe(4);
    zip = unzipSync((await workbench.services.exportTask(created.id, "zip")).body);
    manifest = JSON.parse(strFromU8(zip["manifest.json"]!)) as {
      revision: { number: number; source: string; baseRevisionNumber: number | null };
    };
    expect(manifest.revision).toMatchObject({
      number: 4,
      source: "restored",
      baseRevisionNumber: 1,
    });
    expect(strFromU8(zip["02-sizing-rationale.md"]!)).toBe(originalRationale.markdown);
  });

  it("rejects a missing or unknown format with 400 fields.format, and an unknown Task with 404", async () => {
    const created = await workbench.services.loadSeedExample("quick-change");
    const before = rowCounts(workbench.db);

    for (const format of [null, undefined, "", "pdf", "ZIP", "md"]) {
      const error = await expectApiError(workbench.services.exportTask(created.id, format), {
        status: 400,
        code: "VALIDATION_ERROR",
      });
      expect(error.fields).toBeDefined();
      expect(error.fields?.format).toBeTruthy();
    }

    const notFound = await expectApiError(workbench.services.exportTask("missing-task", "zip"), {
      status: 404,
      code: "NOT_FOUND",
    });
    expect(notFound.message).toContain("missing-task");
    expect(rowCounts(workbench.db)).toEqual(before);
  });

  it("exports each Seed Tier with exactly its catalog Artifacts and pack Tier in the filename", async () => {
    const cases = [
      { key: "quick-change", tier: "quick-change", count: 8 },
      { key: "standard-change", tier: "standard-change", count: 17 },
      { key: "major-implementation", tier: "major-implementation", count: 25 },
    ] as const;

    for (const testCase of cases) {
      const created = await workbench.services.loadSeedExample(testCase.key);
      const download = await workbench.services.exportTask(created.id, "zip");
      expect(download.filename.endsWith(`-${testCase.tier}-r1.zip`)).toBe(true);
      const entries = unzipSync(download.body);
      expect(Object.keys(entries)).toHaveLength(testCase.count + 1);
      expect(Object.keys(entries).at(-1)).toBe("manifest.json");
      const manifest = JSON.parse(strFromU8(entries["manifest.json"]!)) as {
        sizing: { effectiveTier: string };
        revision: { packTier: string };
        artifacts: Array<{ position: number; key: string; filename: string }>;
      };
      expect(manifest.sizing.effectiveTier).toBe(testCase.tier);
      expect(manifest.revision.packTier).toBe(testCase.tier);
      expect(manifest.artifacts.map((artifact) => artifact.key)).toEqual(
        artifactsForTier(testCase.tier).map((artifact) => artifact.key),
      );
      expect(manifest.artifacts.map((artifact) => artifact.position)).toEqual(
        artifactsForTier(testCase.tier).map((artifact) => artifact.position),
      );
    }
  });

  it("keeps the exported pack Tier distinct from a changed effective Tier and reports the mismatch in both formats", async () => {
    const created = await workbench.services.loadSeedExample("quick-change");
    const changed = await workbench.services.changeTier(created.id, {
      tier: "standard-change",
      justification: "Cross-team validation needs the Standard Change Artifacts.",
    });
    expect(changed.effectiveTier).toBe("standard-change");
    expect(changed.latestRevisionNumber).toBe(1);

    const zipDownload = await workbench.services.exportTask(created.id, "zip");
    expect(zipDownload.filename).toBe(`${QUICK_TITLE_SLUG}-quick-change-r1.zip`);
    const entries = unzipSync(zipDownload.body);
    const manifest = JSON.parse(strFromU8(entries["manifest.json"]!)) as {
      sizing: {
        effectiveTier: string;
        tierOverride: { tier: string; justification: string } | null;
      };
      revision: { packTier: string; packTierLabel: string };
      packTierMismatch: boolean;
    };
    expect(manifest.sizing.effectiveTier).toBe("standard-change");
    expect(manifest.sizing.tierOverride).toMatchObject({
      tier: "standard-change",
      justification: "Cross-team validation needs the Standard Change Artifacts.",
    });
    expect(manifest.revision).toMatchObject({
      packTier: "quick-change",
      packTierLabel: "Quick Change",
    });
    expect(manifest.packTierMismatch).toBe(true);

    const combined = strFromU8(
      (await workbench.services.exportTask(created.id, "markdown")).body,
    );
    expect(combined).toContain("- **Effective Tier:** Standard Change (`standard-change`)\n");
    expect(combined).toContain("- **Pack Tier:** Quick Change (`quick-change`)\n");
    expect(combined).toContain(
      "> **Pack/Tier mismatch:** this Output Pack (Revision 1) was generated for Quick Change (`quick-change`), while the Task's effective Tier is Standard Change (`standard-change`).",
    );
    expect(combined).toContain("Cross-team validation needs the Standard Change Artifacts.");
  });
});
