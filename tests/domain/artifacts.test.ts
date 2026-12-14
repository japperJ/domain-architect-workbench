import { describe, expect, it } from "vitest";

import {
  ARTIFACT_CATALOG,
  artifactsForTier,
  getArtifactDefinition,
} from "@/domain/artifacts/catalog";
import { buildDeterministicPack, createArtifactContext } from "@/domain/artifacts/pack";
import { validateStructure } from "@/domain/artifacts/structure";
import type { ArtifactContext, RequiredHeading } from "@/domain/artifacts/types";
import { getSeedExample } from "@/domain/examples";
import { SCORING_FACTORS, scoreIntake, type FactorScores } from "@/domain/scoring";
import type { Tier } from "@/domain/tier";

const CORE_ARTIFACTS = [
  { position: 1, key: "task-brief", title: "Task Brief", group: "core" },
  { position: 2, key: "sizing-rationale", title: "Sizing Rationale", group: "core" },
  { position: 3, key: "impact-checklist", title: "Impact Checklist", group: "core" },
  { position: 4, key: "affected-components-owners", title: "Affected Components & Owners", group: "core" },
  { position: 5, key: "acceptance-criteria", title: "Acceptance Criteria", group: "core" },
  { position: 6, key: "implementation-checklist", title: "Implementation Checklist", group: "core" },
  { position: 7, key: "decision-note", title: "Lightweight Decision Note", group: "core" },
  { position: 8, key: "review-checklist", title: "PR & Review Checklist", group: "core" },
] as const;

const BASE_SCORES: FactorScores = {
  blastRadius: 0,
  reversibility: 0,
  dataContractImpact: 1,
  nfrSecurityCompliance: 0,
  uncertaintyNovelty: 0,
  dependencyCoordination: 1,
  investmentStrategicImpact: 0,
};

function context(overrides: Partial<ArtifactContext> = {}): ArtifactContext {
  const base = createArtifactContext(
    {
      title: "Add delivery-window to click-and-collect confirmation email",
      rawRequest:
        "Customers who choose click-and-collect receive an order confirmation email with no delivery window. Add the delivery window already calculated by the fulfilment service.",
      desiredOutcome: "Customers see the delivery window in the confirmation email.",
      requester: "Customer Experience team",
      affectedSystems: ["Order Notifications", "Click & Collect Fulfilment"],
      constraints: "Reuse the existing delivery-window value; no new customer data.",
      factorScores: BASE_SCORES,
    },
    null,
  );
  return { ...base, ...overrides };
}

function headingLines(markdown: string): string[] {
  const lines: string[] = [];
  let fence: string | null = null;
  for (const line of markdown.split(/\r?\n/)) {
    const trimmed = line.trim();
    const fenceMatch = /^(`{3,}|~{3,})/.exec(trimmed);
    if (fenceMatch) {
      const marker = fenceMatch[1][0];
      if (fence === null) {
        fence = marker;
      } else if (fence === marker) {
        fence = null;
      }
      continue;
    }
    if (fence === null && /^#{1,6}\s/.test(trimmed)) {
      lines.push(trimmed);
    }
  }
  return lines;
}

describe("Artifact Catalog — Core Artifacts", () => {
  it("contains the eight Core Artifact Definitions in exact catalog order with positions, keys, titles, and groups", () => {
    const core = artifactsForTier("quick-change");
    expect(core).toHaveLength(8);
    expect(core.map(({ position, key, title, group }) => ({ position, key, title, group }))).toEqual(
      CORE_ARTIFACTS,
    );
    expect(ARTIFACT_CATALOG.slice(0, 8).map((definition) => definition.key)).toEqual(
      CORE_ARTIFACTS.map((artifact) => artifact.key),
    );
  });

  it("gives every Artifact Definition a purpose, ordered required headings, Mermaid flag, and stable lookup", () => {
    for (const definition of artifactsForTier("quick-change")) {
      expect(definition.purpose.length).toBeGreaterThan(20);
      expect(definition.requiredHeadings.length).toBeGreaterThanOrEqual(3);
      expect(new Set(definition.requiredHeadings.map((heading) => heading.text)).size).toBe(
        definition.requiredHeadings.length,
      );
      expect(definition.includesMermaid).toBe(false);
      expect(getArtifactDefinition(definition.key)).toBe(definition);
      for (const heading of definition.requiredHeadings) {
        expect([2, 3]).toContain(heading.level);
      }
    }
    expect(getArtifactDefinition("not-an-artifact")).toBeUndefined();
  });
});

describe("Deterministic Pack — Quick Change", () => {
  it("builds eight Artifact snapshots in catalog order with their title, key, group, and position", () => {
    const pack = buildDeterministicPack(context());
    expect(pack).toHaveLength(8);
    expect(pack.map(({ position, key, title, group }) => ({ position, key, title, group }))).toEqual(
      CORE_ARTIFACTS,
    );
  });

  it("gives every Artifact its title heading and all required headings at the defined level and in order", () => {
    const ctx = context();
    const pack = buildDeterministicPack(ctx);
    for (const snapshot of pack) {
      const definition = getArtifactDefinition(snapshot.key);
      expect(definition).toBeDefined();
      if (!definition) continue;
      const validation = validateStructure(snapshot.markdown, definition);
      expect(validation, snapshot.key).toMatchObject({ ok: true });
      expect(snapshot.markdown.startsWith(`# ${definition.title}\n`)).toBe(true);
      expect(snapshot.markdown.endsWith("\n")).toBe(true);
      expect(snapshot.markdown.endsWith("\n\n")).toBe(false);

      const headings = headingLines(snapshot.markdown);
      expect(headings[0]).toBe(`# ${definition.title}`);
      const expected = [
        `# ${definition.title}`,
        ...definition.requiredHeadings.map((heading) => `${"#".repeat(heading.level)} ${heading.text}`),
      ];
      let cursor = 0;
      for (const line of expected) {
        const found = headings.indexOf(line, cursor);
        expect(found, `${snapshot.key} missing heading ${line}`).toBeGreaterThanOrEqual(cursor);
        cursor = found + 1;
      }
    }
  });

  it("derives content only from Intake and scores and contains no run-specific values", () => {
    const ctx = context();
    const first = buildDeterministicPack(ctx);
    const second = buildDeterministicPack(
      createArtifactContext(
        {
          title: ctx.title,
          rawRequest: ctx.rawRequest,
          desiredOutcome: ctx.desiredOutcome,
          requester: ctx.requester,
          affectedSystems: [...ctx.affectedSystems],
          constraints: ctx.constraints,
          factorScores: { ...ctx.factorScores },
        },
        null,
      ),
    );
    expect(second).toEqual(first);
    for (const snapshot of first) {
      expect(snapshot.markdown).not.toMatch(/\b\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/);
      expect(snapshot.markdown).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i);
      expect(snapshot.markdown).not.toMatch(/https?:\/\//);
      expect(snapshot.markdown).not.toMatch(/\bRevision\s+\d+\b/i);
    }
  });

  it("keeps Sizing Rationale independent of the Tier Override decidedAt timestamp", () => {
    const noTimestamp = createArtifactContext(
      {
        title: "Cross-team change",
        rawRequest: "Expose stock to a partner.",
        desiredOutcome: null,
        requester: null,
        affectedSystems: [],
        constraints: null,
        factorScores: BASE_SCORES,
      },
      { tier: "standard-change", justification: "Partner contract requires the extra Artifacts.", decidedAt: "2026-01-01T00:00:00.000Z" },
    );
    const laterTimestamp = createArtifactContext(
      {
        title: "Cross-team change",
        rawRequest: "Expose stock to a partner.",
        desiredOutcome: null,
        requester: null,
        affectedSystems: [],
        constraints: null,
        factorScores: BASE_SCORES,
      },
      { tier: "standard-change", justification: "Partner contract requires the extra Artifacts.", decidedAt: "2026-12-31T23:59:59.000Z" },
    );
    expect(buildDeterministicPack(laterTimestamp)).toEqual(buildDeterministicPack(noTimestamp));
  });

  it("turns missing optional Intake fields into explicit To confirm prompts instead of inventing facts", () => {
    const ctx = createArtifactContext(
      {
        title: "Minimal request",
        rawRequest: "Change the label on the status page.",
        desiredOutcome: null,
        requester: null,
        affectedSystems: [],
        constraints: null,
        factorScores: BASE_SCORES,
      },
      null,
    );
    const pack = buildDeterministicPack(ctx);
    const taskBrief = pack.find((artifact) => artifact.key === "task-brief")?.markdown ?? "";
    expect(taskBrief).toContain("Change the label on the status page.");
    expect(taskBrief).toContain("To confirm: What outcome should this Task achieve?");
    expect(taskBrief).toContain("To confirm: Who is the requester for this Task?");
    expect(taskBrief).toContain("To confirm: What known constraints apply");
    expect(taskBrief).toContain("To confirm: Which systems and teams are affected by this Task?");
    expect(taskBrief).not.toContain("Customer Experience");
    for (const snapshot of pack.filter((artifact) => artifact.key !== "sizing-rationale")) {
      expect(snapshot.markdown, snapshot.key).toMatch(/To confirm/);
    }
  });

  it("includes provided optional Intake fields in the Task Brief and affected owner tables", () => {
    const ctx = context();
    const pack = buildDeterministicPack(ctx);
    const taskBrief = pack.find((artifact) => artifact.key === "task-brief")?.markdown ?? "";
    expect(taskBrief).toContain(ctx.rawRequest);
    expect(taskBrief).toContain("Customers see the delivery window in the confirmation email.");
    expect(taskBrief).toContain("Customer Experience team");
    expect(taskBrief).toContain("Reuse the existing delivery-window value; no new customer data.");
    expect(taskBrief).toContain("- Order Notifications");
    expect(taskBrief).toContain("- Click & Collect Fulfilment");

    const owners = pack.find((artifact) => artifact.key === "affected-components-owners")?.markdown ?? "";
    expect(owners).toContain("| Order Notifications | To confirm |");
    expect(owners).toContain("| Click & Collect Fulfilment | To confirm |");
  });

  it("Sizing Rationale lists all seven ratings with anchors, total out of 21, band, recommendation, and override", () => {
    const plain = buildDeterministicPack(context()).find((artifact) => artifact.key === "sizing-rationale")?.markdown ?? "";
    for (const factor of SCORING_FACTORS) {
      expect(plain).toContain(factor.label);
      expect(plain).toContain(factor.anchors[BASE_SCORES[factor.key]]);
    }
    expect(plain).toContain("2 / 21");
    expect(plain).toContain("0–5 → Quick Change");
    expect(plain).toContain("Tier Recommendation: Quick Change");
    expect(plain).toContain("No Tier Override.");
    expect(plain).toContain("Effective Tier: Quick Change");
    expect(plain).toMatch(/deterministic and never uses AI/i);

    const overriddenCtx = context({
      tierOverride: {
        tier: "standard-change",
        justification: "Partner contract requires the extra Artifacts.",
        decidedAt: "2026-01-01T00:00:00.000Z",
      },
      effectiveTier: "standard-change",
    });
    const overridden =
      buildDeterministicPack(overriddenCtx).find((artifact) => artifact.key === "sizing-rationale")?.markdown ?? "";
    expect(overridden).toContain("Tier Override: Standard Change");
    expect(overridden).toContain("Partner contract requires the extra Artifacts.");
    expect(overridden).toContain("Effective Tier: Standard Change");
    expect(overridden).toContain("Tier Recommendation: Quick Change");
    expect(overridden).not.toContain("No Tier Override.");
    expect(overridden).not.toContain("2026-01-01T00:00:00.000Z");
  });

  it("includes GFM task lists and tables in the Core Artifacts", () => {
    const pack = buildDeterministicPack(context());
    const all = pack.map((artifact) => artifact.markdown).join("\n");
    expect(all).toContain("- [ ] ");
    expect(all).toContain("| Scoring Factor | Rating | Anchor |");
    expect(all).toContain("| --- | --- | --- |");
  });

  it("renders a Tier-specific pack only for the effective Tier", () => {
    const quick = buildDeterministicPack(context());
    expect(quick.every((artifact) => artifact.group === "core")).toBe(true);
    const tiers: Tier[] = ["quick-change", "standard-change", "major-implementation"];
    for (const tier of tiers) {
      const key = getArtifactDefinition("task-brief");
      expect(key).toBeDefined();
      expect(artifactsForTier(tier).length).toBeGreaterThanOrEqual(8);
    }
  });
});

describe("Seed Examples — Quick Change", () => {
  it("provides the Quick Change Seed Example with the documented title, ratings, total, and Tier", () => {
    const example = getSeedExample("quick-change");
    expect(example).toBeDefined();
    if (!example) return;
    expect(example.intake.title).toBe("Add delivery-window to click-and-collect confirmation email");
    expect(example.intake.factorScores).toEqual(BASE_SCORES);
    const scoring = scoreIntake(example.intake.factorScores);
    expect(scoring).toEqual({ totalScore: 2, tierRecommendation: "quick-change" });
    expect(example.intake.rawRequest.length).toBeGreaterThan(20);
    expect(example.intake.affectedSystems.length).toBeGreaterThan(0);
    expect(getSeedExample("unknown")).toBeUndefined();
  });
});

describe("Structure Validation", () => {
  const definition = {
    title: "Example Artifact",
    requiredHeadings: [
      { level: 2, text: "First Section" },
      { level: 2, text: "Second Section" },
      { level: 3, text: "Detail" },
    ] as readonly RequiredHeading[],
  };
  const valid = [
    "# Example Artifact",
    "",
    "Intro.",
    "",
    "## First Section",
    "",
    "Body.",
    "",
    "### Extra Subheading",
    "",
    "More body.",
    "",
    "## Second Section",
    "",
    "Body.",
    "",
    "### Detail",
    "",
    "Detail body.",
    "",
  ].join("\n");

  it("accepts valid Markdown, trims outer whitespace, and allows extra subheadings", () => {
    const result = validateStructure(`\n\n  ${valid}\n\n`, definition);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.markdown).toBe(valid.trim());
    }
  });

  it("rejects empty content, a missing title heading, and a wrong title heading", () => {
    expect(validateStructure("   \n ", definition).ok).toBe(false);
    expect(validateStructure(valid.replace("# Example Artifact", "## Example Artifact"), definition).ok).toBe(false);
    expect(validateStructure(valid.replace("# Example Artifact", "# Other Title"), definition).ok).toBe(false);
    expect(validateStructure(valid.replace("## First Section", "First Section"), definition).ok).toBe(false);
  });

  it("rejects a missing required heading, a reordered heading, and a heading at the wrong level", () => {
    expect(validateStructure(valid.replace("## Second Section", "## Other Section"), definition).ok).toBe(false);
    const reordered = [
      "# Example Artifact",
      "## Second Section",
      "## First Section",
      "### Detail",
    ].join("\n");
    expect(validateStructure(reordered, definition).ok).toBe(false);
    expect(validateStructure(valid.replace("### Detail", "#### Detail"), definition).ok).toBe(false);
  });

  it("ignores heading-like lines inside fenced code blocks", () => {
    const withFence = [
      "# Example Artifact",
      "",
      "```markdown",
      "## Second Section",
      "### Detail",
      "```",
      "",
      "## First Section",
      "",
      "Body.",
      "",
      "## Second Section",
      "",
      "### Detail",
      "",
    ].join("\n");
    expect(validateStructure(withFence, definition).ok).toBe(true);
  });
});
