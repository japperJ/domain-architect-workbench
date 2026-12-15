import { strFromU8, unzipSync } from "fflate";
import { describe, expect, it } from "vitest";

import {
  artifactFilename,
  buildCombinedMarkdown,
  buildExportManifest,
  buildExportZip,
  exportFileBaseName,
  exportFilename,
  slugifyTaskTitle,
  type ExportRevision,
  type ExportTask,
} from "@/domain/export";
import { notRequestedAiTailoring } from "@/domain/types";

describe("slugifyTaskTitle", () => {
  it("lowercases the title and replaces punctuation and separator runs with single hyphens", () => {
    expect(slugifyTaskTitle("Add delivery window to email")).toBe(
      "add-delivery-window-to-email",
    );
    expect(slugifyTaskTitle("  Expose API: v2 (partner/marketplace)!  ")).toBe(
      "expose-api-v2-partner-marketplace",
    );
    expect(slugifyTaskTitle("Rollback: config + flag -- no data change")).toBe(
      "rollback-config-flag-no-data-change",
    );
  });

  it("trims leading and trailing separators exposed by punctuation", () => {
    expect(slugifyTaskTitle("  ...Launch usage-based billing...  ")).toBe(
      "launch-usage-based-billing",
    );
    expect(slugifyTaskTitle("---")).toBe("task");
  });

  it("truncates to 48 characters and trims any trailing hyphen exposed by truncation", () => {
    const title =
      "Standardise the partner marketplace stock availability API contract for all regions";
    const slug = slugifyTaskTitle(title);
    expect(slug).toHaveLength(48);
    expect(slug).toBe("standardise-the-partner-marketplace-stock-availa");
    expect(slug.endsWith("-")).toBe(false);

    // Truncation lands exactly on a separator: "a".repeat(47) + "-" + "b".
    const boundary = slugifyTaskTitle(`${"a".repeat(47)} b`);
    expect(boundary).toBe("a".repeat(47));
    expect(boundary).toHaveLength(47);
    expect(boundary.endsWith("-")).toBe(false);
  });

  it("falls back to `task` when the trimmed title has no alphanumeric characters", () => {
    expect(slugifyTaskTitle("")).toBe("task");
    expect(slugifyTaskTitle("   ")).toBe("task");
    expect(slugifyTaskTitle("!!! ??? ***")).toBe("task");
    expect(slugifyTaskTitle("—")).toBe("task");
  });
});

describe("export filenames", () => {
  const revision = {
    number: 7,
    packTier: "standard-change",
  } as const;

  it("names the ZIP and combined Markdown with the task slug, Revision pack Tier, and Revision number", () => {
    const title = "Expose real-time stock availability to partner marketplace API";
    const slug = "expose-real-time-stock-availability-to-partner-m";
    expect(exportFileBaseName(title, revision)).toBe(`${slug}-standard-change-r7`);
    expect(exportFilename(title, revision, "zip")).toBe(`${slug}-standard-change-r7.zip`);
    expect(exportFilename(title, revision, "markdown")).toBe(`${slug}-standard-change-r7.md`);
  });

  it("uses the pack Tier slug for every Tier and falls back to `task` for empty titles", () => {
    expect(
      exportFilename("Add delivery window", { number: 1, packTier: "quick-change" }, "zip"),
    ).toBe("add-delivery-window-quick-change-r1.zip");
    expect(
      exportFilename("Launch billing", { number: 12, packTier: "major-implementation" }, "markdown"),
    ).toBe("launch-billing-major-implementation-r12.md");
    expect(exportFilename("!!!", { number: 3, packTier: "quick-change" }, "zip")).toBe(
      "task-quick-change-r3.zip",
    );
  });

  it("names Artifact files with the catalog position padded to two digits", () => {
    expect(artifactFilename({ position: 1, key: "task-brief" })).toBe("01-task-brief.md");
    expect(artifactFilename({ position: 9, key: "domain-context" })).toBe("09-domain-context.md");
    expect(artifactFilename({ position: 25, key: "outcome-review-plan" })).toBe(
      "25-outcome-review-plan.md",
    );
  });
});

const SAMPLE_FACTOR_SCORES = {
  blastRadius: 3,
  reversibility: 2,
  dataContractImpact: 3,
  nfrSecurityCompliance: 3,
  uncertaintyNovelty: 2,
  dependencyCoordination: 3,
  investmentStrategicImpact: 3,
} as const;

const SAMPLE_TASK: ExportTask = {
  id: "task-1",
  title: "Launch usage-based billing in a new region",
  rawRequest: "Launch usage-based subscription billing for customers in the EU region.",
  desiredOutcome: "Customers in the EU region receive accurate EUR invoices.",
  requester: null,
  affectedSystems: ["Billing Engine", "Payments Provider"],
  constraints: "Finance sign-off is required before go-live.",
  factorScores: SAMPLE_FACTOR_SCORES,
  totalScore: 20,
  tierRecommendation: "major-implementation",
  tierOverride: {
    tier: "standard-change",
    justification: "Phased rollout limits blast radius.",
    decidedAt: "2026-01-02T03:04:05.000Z",
  },
  effectiveTier: "standard-change",
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-03T00:00:00.000Z",
};

const SAMPLE_REVISION: ExportRevision = {
  number: 4,
  source: "restored",
  baseRevisionNumber: 2,
  packTier: "major-implementation",
  createdAt: "2026-01-03T00:00:00.000Z",
  aiTailoring: {
    requested: true,
    outcome: "partial_fallback",
    model: "architect-model",
    tailoredKeys: ["task-brief"],
    fallenBackKeys: ["sizing-rationale"],
    message: "1 of 2 Artifacts tailored; 1 fell back to deterministic content.",
  },
  artifacts: [
    {
      key: "domain-context",
      title: "Domain Context & Glossary Deltas",
      group: "standard",
      position: 9,
      markdown: "# Domain Context & Glossary Deltas\n\nStored body for domain context.\n",
    },
    {
      key: "task-brief",
      title: "Task Brief",
      group: "core",
      position: 1,
      markdown: "# Task Brief\n\nStored body for the task brief.\n",
    },
  ],
};

const EXPORTED_AT = "2026-02-03T04:05:06.000Z";

describe("buildExportManifest", () => {
  it("includes app and schema versions, timestamps, Task identity and Intake fields in stable order", () => {
    const manifest = buildExportManifest({
      task: SAMPLE_TASK,
      revision: SAMPLE_REVISION,
      exportedAt: EXPORTED_AT,
    });

    expect(Object.keys(manifest)).toEqual([
      "app",
      "manifestSchemaVersion",
      "exportedAt",
      "task",
      "sizing",
      "revision",
      "packTierMismatch",
      "artifacts",
    ]);
    expect(manifest.app).toEqual({ name: "Domain Architect Workbench", version: "1.0.0" });
    expect(manifest.manifestSchemaVersion).toBe(1);
    expect(manifest.exportedAt).toBe(EXPORTED_AT);
    expect(manifest.task).toEqual({
      id: "task-1",
      title: "Launch usage-based billing in a new region",
      rawRequest: "Launch usage-based subscription billing for customers in the EU region.",
      desiredOutcome: "Customers in the EU region receive accurate EUR invoices.",
      requester: null,
      affectedSystems: ["Billing Engine", "Payments Provider"],
      constraints: "Finance sign-off is required before go-live.",
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-03T00:00:00.000Z",
    });
  });

  it("records all seven ratings in factor order with labels and anchors, plus total, recommendation, override, and effective Tier", () => {
    const manifest = buildExportManifest({
      task: SAMPLE_TASK,
      revision: SAMPLE_REVISION,
      exportedAt: EXPORTED_AT,
    });

    expect(manifest.sizing).toEqual({
      ratings: [
        {
          key: "blastRadius",
          label: "Blast Radius",
          rating: 3,
          anchor: "Organization-wide, external partners, or customers at scale",
        },
        {
          key: "reversibility",
          label: "Reversibility",
          rating: 2,
          anchor: "Coordinated rollback across systems or teams",
        },
        {
          key: "dataContractImpact",
          label: "Data & Contract Impact",
          rating: 3,
          anchor: "Cross-domain data ownership change or regulated/financial record",
        },
        {
          key: "nfrSecurityCompliance",
          label: "NFR, Security & Compliance Impact",
          rating: 3,
          anchor: "Regulated or high-risk activity needing formal compliance or security sign-off",
        },
        {
          key: "uncertaintyNovelty",
          label: "Uncertainty & Novelty",
          rating: 2,
          anchor: "Significant unknowns or unfamiliar technology/domain",
        },
        {
          key: "dependencyCoordination",
          label: "Dependency & Coordination",
          rating: 3,
          anchor: "Critical external/vendor dependencies or long lead times",
        },
        {
          key: "investmentStrategicImpact",
          label: "Investment & Strategic Impact",
          rating: 3,
          anchor: "Multi-quarter investment or strategic capability change",
        },
      ],
      totalScore: 20,
      maxScore: 21,
      tierRecommendation: "major-implementation",
      tierOverride: {
        tier: "standard-change",
        tierLabel: "Standard Change",
        justification: "Phased rollout limits blast radius.",
        decidedAt: "2026-01-02T03:04:05.000Z",
      },
      effectiveTier: "standard-change",
    });
  });

  it("records Revision metadata, full AI Tailoring metadata, and the effective Tier versus pack Tier mismatch", () => {
    const manifest = buildExportManifest({
      task: SAMPLE_TASK,
      revision: SAMPLE_REVISION,
      exportedAt: EXPORTED_AT,
    });

    expect(manifest.revision).toEqual({
      number: 4,
      source: "restored",
      baseRevisionNumber: 2,
      packTier: "major-implementation",
      packTierLabel: "Major Implementation",
      createdAt: "2026-01-03T00:00:00.000Z",
      aiTailoring: {
        requested: true,
        outcome: "partial_fallback",
        model: "architect-model",
        tailoredKeys: ["task-brief"],
        fallenBackKeys: ["sizing-rationale"],
        message: "1 of 2 Artifacts tailored; 1 fell back to deterministic content.",
      },
    });
    expect(manifest.sizing.effectiveTier).toBe("standard-change");
    expect(manifest.revision.packTier).toBe("major-implementation");
    expect(manifest.packTierMismatch).toBe(true);
  });

  it("lists Artifacts in catalog (position) order with position, key, title, group, and filename", () => {
    const manifest = buildExportManifest({
      task: SAMPLE_TASK,
      revision: SAMPLE_REVISION,
      exportedAt: EXPORTED_AT,
    });

    expect(manifest.artifacts).toEqual([
      {
        position: 1,
        key: "task-brief",
        title: "Task Brief",
        group: "core",
        filename: "01-task-brief.md",
      },
      {
        position: 9,
        key: "domain-context",
        title: "Domain Context & Glossary Deltas",
        group: "standard",
        filename: "09-domain-context.md",
      },
    ]);
  });

  it("always includes AI Tailoring metadata and a null Tier Override, with no mismatch when Tiers agree", () => {
    const manifest = buildExportManifest({
      task: {
        ...SAMPLE_TASK,
        tierOverride: null,
        effectiveTier: "major-implementation",
      },
      revision: {
        ...SAMPLE_REVISION,
        number: 1,
        source: "generated",
        baseRevisionNumber: null,
        packTier: "major-implementation",
        aiTailoring: notRequestedAiTailoring(),
      },
      exportedAt: EXPORTED_AT,
    });

    expect(manifest.sizing.tierOverride).toBeNull();
    expect(manifest.revision.aiTailoring).toEqual({
      requested: false,
      outcome: "not_requested",
      model: null,
      tailoredKeys: [],
      fallenBackKeys: [],
      message: null,
    });
    expect(manifest.packTierMismatch).toBe(false);
  });
});

describe("buildCombinedMarkdown", () => {
  const markdown = buildCombinedMarkdown({
    task: SAMPLE_TASK,
    revision: SAMPLE_REVISION,
    exportedAt: EXPORTED_AT,
  });

  it("opens with the Task title and self-describing metadata including both Tiers and Revision details", () => {
    expect(
      markdown.startsWith(
        "# Launch usage-based billing in a new region — Output Pack\n",
      ),
    ).toBe(true);
    expect(markdown).toContain("- **Requester:** Not provided\n");
    expect(markdown).toContain("- **Task created:** 2026-01-01T00:00:00.000Z\n");
    expect(markdown).toContain("- **Effective Tier:** Standard Change (`standard-change`)\n");
    expect(markdown).toContain("- **Pack Tier:** Major Implementation (`major-implementation`)\n");
    expect(markdown).toContain(
      "- **Tier Recommendation:** Major Implementation (`major-implementation`)\n",
    );
    expect(markdown).toContain("- **Total score:** 20 / 21\n");
    expect(markdown).toContain(
      "- **Tier Override:** Standard Change (`standard-change`) — Phased rollout limits blast radius. (decided 2026-01-02T03:04:05.000Z)\n",
    );
    expect(markdown).toContain("- **Revision:** 4\n");
    expect(markdown).toContain("- **Revision source:** Restored (`restored`)\n");
    expect(markdown).toContain("- **Revision created:** 2026-01-03T00:00:00.000Z\n");
    expect(markdown).toContain(
      "- **AI Tailoring:** Partially tailored with Fallback (`partial_fallback`)\n",
    );
    expect(markdown).toContain("- **AI Tailoring model:** `architect-model`\n");
    expect(markdown).toContain("- **AI tailored Artifacts (1):** `task-brief`\n");
    expect(markdown).toContain("- **AI fallen-back Artifacts (1):** `sizing-rationale`\n");
    expect(markdown).toContain(
      "- **AI Tailoring note:** 1 of 2 Artifacts tailored; 1 fell back to deterministic content.\n",
    );
    expect(markdown).toContain(`- **Exported:** ${EXPORTED_AT}\n`);
  });

  it("explains a pack/Tier mismatch using both the effective Tier and the Revision pack Tier", () => {
    expect(markdown).toContain(
      "> **Pack/Tier mismatch:** this Output Pack (Revision 4) was generated for Major Implementation (`major-implementation`), while the Task's effective Tier is Standard Change (`standard-change`).",
    );
  });

  it("includes the scoring table for all seven Scoring Factors in factor order", () => {
    expect(markdown).toContain("## Sizing\n");
    expect(markdown).toContain("| Scoring Factor | Rating | Anchor |\n| --- | --- | --- |");
    const rows = [
      "| Blast Radius | 3 | Organization-wide, external partners, or customers at scale |",
      "| Reversibility | 2 | Coordinated rollback across systems or teams |",
      "| Data & Contract Impact | 3 | Cross-domain data ownership change or regulated/financial record |",
      "| NFR, Security & Compliance Impact | 3 | Regulated or high-risk activity needing formal compliance or security sign-off |",
      "| Uncertainty & Novelty | 2 | Significant unknowns or unfamiliar technology/domain |",
      "| Dependency & Coordination | 3 | Critical external/vendor dependencies or long lead times |",
      "| Investment & Strategic Impact | 3 | Multi-quarter investment or strategic capability change |",
    ];
    let cursor = markdown.indexOf("| Scoring Factor | Rating | Anchor |");
    for (const row of rows) {
      const index = markdown.indexOf(row);
      expect(index, row).toBeGreaterThan(cursor);
      cursor = index;
    }
  });

  it("follows metadata with a catalog-order table of contents, then each Artifact verbatim separated by horizontal rules", () => {
    const metadataIndex = markdown.indexOf("## Task Metadata");
    const sizingIndex = markdown.indexOf("## Sizing");
    const tocIndex = markdown.indexOf("## Table of Contents");

    const tocEntryOne = "1. Task Brief (`task-brief`)";
    const tocEntryTwo = "2. Domain Context & Glossary Deltas (`domain-context`)";
    const firstArtifact = "# Task Brief\n\nStored body for the task brief.\n";
    const secondArtifact = "# Domain Context & Glossary Deltas\n\nStored body for domain context.\n";
    const firstArtifactIndex = markdown.indexOf(firstArtifact);
    const secondArtifactIndex = markdown.indexOf(secondArtifact);
    const tocEntryOneIndex = markdown.indexOf(tocEntryOne);
    const tocEntryTwoIndex = markdown.indexOf(tocEntryTwo);

    expect(metadataIndex).toBeGreaterThanOrEqual(0);
    expect(sizingIndex).toBeGreaterThan(metadataIndex);
    expect(tocIndex).toBeGreaterThan(sizingIndex);
    expect(tocEntryOneIndex).toBeGreaterThan(tocIndex);
    expect(tocEntryTwoIndex).toBeGreaterThan(tocEntryOneIndex);
    expect(firstArtifactIndex).toBeGreaterThan(tocEntryTwoIndex);
    expect(secondArtifactIndex).toBeGreaterThan(firstArtifactIndex);
    // The stored Artifact bodies appear byte-for-byte and are separated by a rule.
    const between = markdown.slice(
      firstArtifactIndex + firstArtifact.length,
      secondArtifactIndex,
    );
    expect(between).toBe("\n\n---\n\n");
    expect(markdown.endsWith(secondArtifact)).toBe(true);
  });

  it("renders an omitted exporter timestamp, absent override, and not-requested AI Tailoring without a mismatch note", () => {
    const matching = buildCombinedMarkdown({
      task: {
        ...SAMPLE_TASK,
        requester: "Finance & Revenue Operations",
        tierOverride: null,
        effectiveTier: "major-implementation",
      },
      revision: {
        ...SAMPLE_REVISION,
        number: 1,
        source: "generated",
        baseRevisionNumber: null,
        packTier: "major-implementation",
        aiTailoring: notRequestedAiTailoring(),
      },
    });

    expect(matching).toContain("- **Requester:** Finance & Revenue Operations\n");
    expect(matching).toContain("- **Effective Tier:** Major Implementation (`major-implementation`)\n");
    expect(matching).toContain("- **Pack Tier:** Major Implementation (`major-implementation`)\n");
    expect(matching).toContain("- **Tier Override:** None\n");
    expect(matching).toContain("- **Revision:** 1\n");
    expect(matching).toContain("- **Revision source:** Generated (`generated`)\n");
    expect(matching).toContain("- **AI Tailoring:** Not requested (`not_requested`)\n");
    expect(matching).toContain("- **AI Tailoring model:** None\n");
    expect(matching).toContain("- **AI tailored Artifacts:** None\n");
    expect(matching).toContain("- **AI fallen-back Artifacts:** None\n");
    expect(matching).not.toContain("Pack/Tier mismatch");
    expect(matching).not.toContain("- **Exported:**");
  });

  it("honours an exported timestamp only when supplied", () => {
    const withoutTimestamp = buildCombinedMarkdown({
      task: SAMPLE_TASK,
      revision: SAMPLE_REVISION,
    });
    expect(withoutTimestamp).not.toContain("- **Exported:**");
  });

  it("keeps an Artifact body without a trailing newline verbatim and still separates the next Artifact with a rule", () => {
    const noTrailingNewline = buildCombinedMarkdown({
      task: SAMPLE_TASK,
      revision: {
        ...SAMPLE_REVISION,
        artifacts: [
          {
            key: "task-brief",
            title: "Task Brief",
            group: "core",
            position: 1,
            markdown: "# Task Brief\n\nNo trailing newline here.",
          },
          {
            key: "domain-context",
            title: "Domain Context & Glossary Deltas",
            group: "standard",
            position: 9,
            markdown: "# Domain Context & Glossary Deltas\n\nSecond body.",
          },
        ],
      },
    });

    expect(noTrailingNewline).toContain(
      "# Task Brief\n\nNo trailing newline here.\n\n---\n\n# Domain Context & Glossary Deltas",
    );
    expect(noTrailingNewline.endsWith("# Domain Context & Glossary Deltas\n\nSecond body.\n")).toBe(
      true,
    );
  });
});

describe("buildExportZip", () => {
  const revisionWithUnicode: ExportRevision = {
    ...SAMPLE_REVISION,
    artifacts: [
      SAMPLE_REVISION.artifacts[1]!,
      SAMPLE_REVISION.artifacts[0]!,
      {
        key: "sizing-rationale",
        title: "Sizing Rationale",
        group: "core",
        position: 2,
        markdown: "# Sizing Rationale\n\nTotal 20 / 21 — naïve café check.\n",
      },
    ],
  };

  it("contains one UTF-8 Markdown file per Artifact in catalog order plus a pretty manifest.json at the root", () => {
    const zip = buildExportZip({
      task: SAMPLE_TASK,
      revision: revisionWithUnicode,
      exportedAt: EXPORTED_AT,
    });
    const entries = unzipSync(zip);

    expect(Object.keys(entries)).toEqual([
      "01-task-brief.md",
      "02-sizing-rationale.md",
      "09-domain-context.md",
      "manifest.json",
    ]);
    expect(strFromU8(entries["01-task-brief.md"]!)).toBe(
      "# Task Brief\n\nStored body for the task brief.\n",
    );
    expect(strFromU8(entries["02-sizing-rationale.md"]!)).toBe(
      "# Sizing Rationale\n\nTotal 20 / 21 — naïve café check.\n",
    );
    expect(strFromU8(entries["09-domain-context.md"]!)).toBe(
      "# Domain Context & Glossary Deltas\n\nStored body for domain context.\n",
    );
  });

  it("stores the manifest as pretty-printed JSON with a trailing newline and every required section", () => {
    const zip = buildExportZip({
      task: SAMPLE_TASK,
      revision: revisionWithUnicode,
      exportedAt: EXPORTED_AT,
    });
    const entries = unzipSync(zip);
    const manifestText = strFromU8(entries["manifest.json"]!);

    expect(manifestText.endsWith("\n")).toBe(true);
    expect(manifestText).toBe(`${JSON.stringify(JSON.parse(manifestText), null, 2)}\n`);
    const manifest = JSON.parse(manifestText) as Record<string, unknown>;
    expect(manifest.manifestSchemaVersion).toBe(1);
    expect(manifest.exportedAt).toBe(EXPORTED_AT);
    expect(manifest.packTierMismatch).toBe(true);
    expect(manifest.artifacts).toHaveLength(3);
  });
});
