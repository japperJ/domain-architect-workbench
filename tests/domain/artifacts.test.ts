import { describe, expect, it } from "vitest";

import {
  ARTIFACT_CATALOG,
  artifactsForTier,
  getArtifactDefinition,
} from "@/domain/artifacts/catalog";
import { buildDeterministicPack, createArtifactContext } from "@/domain/artifacts/pack";
import { validateStructure } from "@/domain/artifacts/structure";
import type { ArtifactContext, RequiredHeading } from "@/domain/artifacts/types";
import {
  SEED_EXAMPLES,
  getSeedExample,
  listSeedExampleSummaries,
} from "@/domain/examples";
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

const STANDARD_ARTIFACTS = [
  { position: 9, key: "domain-context", title: "Domain Context & Glossary Deltas", group: "standard" },
  { position: 10, key: "as-is-to-be", title: "As-Is / To-Be View", group: "standard" },
  { position: 11, key: "options-tradeoffs", title: "Options & Trade-offs", group: "standard" },
  { position: 12, key: "adr", title: "Architecture Decision Record", group: "standard" },
  { position: 13, key: "interface-data-contracts", title: "Interface & Data Contract Notes", group: "standard" },
  { position: 14, key: "nfr-checklist", title: "NFR Checklist", group: "standard" },
  { position: 15, key: "risks-dependencies", title: "Risks & Dependencies", group: "standard" },
  { position: 16, key: "delivery-slices", title: "Delivery Slices", group: "standard" },
  { position: 17, key: "validation-plan", title: "Validation & Review Plan", group: "standard" },
] as const;

const MAJOR_ARTIFACTS = [
  { position: 18, key: "stakeholder-capability-map", title: "Stakeholder & Capability Map", group: "major" },
  { position: 19, key: "context-map", title: "Bounded Context & Context Map", group: "major" },
  { position: 20, key: "target-architecture", title: "Target Architecture", group: "major" },
  { position: 21, key: "transition-plan", title: "Transition & Migration Plan", group: "major" },
  { position: 22, key: "business-case", title: "Business Case & Option Appraisal", group: "major" },
  { position: 23, key: "phased-roadmap", title: "Phased Roadmap", group: "major" },
  { position: 24, key: "governance-operability-security", title: "Governance, Operability & Security Plan", group: "major" },
  { position: 25, key: "outcome-review-plan", title: "Outcome Review Plan", group: "major" },
] as const;

const FULL_CATALOG = [...CORE_ARTIFACTS, ...STANDARD_ARTIFACTS, ...MAJOR_ARTIFACTS] as const;

const DIAGRAM_KEYS = ["as-is-to-be", "context-map", "target-architecture"] as const;

const BASE_SCORES: FactorScores = {
  blastRadius: 0,
  reversibility: 0,
  dataContractImpact: 1,
  nfrSecurityCompliance: 0,
  uncertaintyNovelty: 0,
  dependencyCoordination: 1,
  investmentStrategicImpact: 0,
};

const STANDARD_SCORES: FactorScores = {
  blastRadius: 2,
  reversibility: 1,
  dataContractImpact: 2,
  nfrSecurityCompliance: 2,
  uncertaintyNovelty: 1,
  dependencyCoordination: 2,
  investmentStrategicImpact: 1,
};

const MAJOR_SCORES: FactorScores = {
  blastRadius: 3,
  reversibility: 3,
  dataContractImpact: 3,
  nfrSecurityCompliance: 3,
  uncertaintyNovelty: 2,
  dependencyCoordination: 3,
  investmentStrategicImpact: 3,
};

const MINIMAL_INTAKE: Omit<
  ArtifactContext,
  "factorScores" | "totalScore" | "tierRecommendation" | "tierOverride" | "effectiveTier"
> = {
  title: "Minimal request",
  rawRequest: "Change the label on the status page.",
  desiredOutcome: null,
  requester: null,
  affectedSystems: [],
  constraints: null,
};

function contextForScores(
  scores: FactorScores,
  overrides: Partial<ArtifactContext> = {},
  intakeOverrides: Partial<Omit<ArtifactContext, "factorScores" | "totalScore" | "tierRecommendation" | "tierOverride" | "effectiveTier">> = {},
): ArtifactContext {
  const base = createArtifactContext(
    {
      title: "Minimal request",
      rawRequest: "Change the label on the status page.",
      desiredOutcome: null,
      requester: null,
      affectedSystems: [],
      constraints: null,
      ...intakeOverrides,
      factorScores: scores,
    },
    null,
  );
  return { ...base, ...overrides };
}

function mermaidBlocks(markdown: string): string[] {
  const blocks: string[] = [];
  const pattern = /```mermaid\r?\n([\s\S]*?)\r?\n```/g;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(markdown)) !== null) {
    blocks.push(match[1]);
  }
  return blocks;
}

function openedFences(markdown: string): string[] {
  return markdown.split(/\r?\n/).filter((line) => /^```/.test(line.trim()));
}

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

describe("Artifact Catalog — full cumulative catalog", () => {
  it("contains all 25 Artifact Definitions in exact catalog order with positions, keys, titles, and groups", () => {
    const shape = (items: readonly { position: number; key: string; title: string; group: string }[]) =>
      items.map(({ position, key, title, group }) => ({ position, key, title, group }));

    expect(ARTIFACT_CATALOG).toHaveLength(25);
    expect(shape(ARTIFACT_CATALOG)).toEqual(FULL_CATALOG);
    expect(ARTIFACT_CATALOG.map((definition) => definition.position)).toEqual(
      Array.from({ length: 25 }, (_, index) => index + 1),
    );
    expect(new Set(ARTIFACT_CATALOG.map((definition) => definition.key)).size).toBe(25);
    expect(new Set(ARTIFACT_CATALOG.map((definition) => definition.title)).size).toBe(25);
    expect(ARTIFACT_CATALOG.filter((definition) => definition.group === "core")).toHaveLength(8);
    expect(ARTIFACT_CATALOG.filter((definition) => definition.group === "standard")).toHaveLength(9);
    expect(ARTIFACT_CATALOG.filter((definition) => definition.group === "major")).toHaveLength(8);
  });

  it("selects cumulative Artifact Definitions per Tier in catalog order with counts 8, 17, and 25", () => {
    const quick = artifactsForTier("quick-change");
    const standard = artifactsForTier("standard-change");
    const major = artifactsForTier("major-implementation");

    expect(quick).toHaveLength(8);
    expect(standard).toHaveLength(17);
    expect(major).toHaveLength(25);
    expect(quick.map(({ position, key, title, group }) => ({ position, key, title, group }))).toEqual(
      CORE_ARTIFACTS,
    );
    expect(
      standard.map(({ position, key, title, group }) => ({ position, key, title, group })),
    ).toEqual([...CORE_ARTIFACTS, ...STANDARD_ARTIFACTS]);
    expect(major.map(({ position, key, title, group }) => ({ position, key, title, group }))).toEqual(
      FULL_CATALOG,
    );
    expect(standard.slice(0, 8)).toEqual(quick);
    expect(major.slice(0, 17)).toEqual(standard);
    for (const definition of ARTIFACT_CATALOG) {
      expect(getArtifactDefinition(definition.key)).toBe(definition);
    }
  });

  it("gives every Artifact Definition a purpose, unique ordered required headings, and the correct Mermaid flag", () => {
    for (const definition of ARTIFACT_CATALOG) {
      expect(definition.purpose.length, definition.key).toBeGreaterThan(20);
      expect(definition.requiredHeadings.length, definition.key).toBeGreaterThanOrEqual(3);
      expect(
        new Set(definition.requiredHeadings.map((heading) => heading.text)).size,
        definition.key,
      ).toBe(definition.requiredHeadings.length);
      for (const heading of definition.requiredHeadings) {
        expect([2, 3]).toContain(heading.level);
        expect(heading.text.trim().length).toBeGreaterThan(2);
      }
      expect(definition.includesMermaid, definition.key).toBe(
        (DIAGRAM_KEYS as readonly string[]).includes(definition.key),
      );
    }
  });
});

describe("Deterministic Pack — Standard Change and Major Implementation", () => {
  it("builds every Tier's pack with exact membership, catalog order, and matching snapshot metadata", () => {
    const cases: Array<{ scores: FactorScores; length: number; expected: readonly typeof FULL_CATALOG[number][] }> = [
      { scores: BASE_SCORES, length: 8, expected: CORE_ARTIFACTS },
      { scores: STANDARD_SCORES, length: 17, expected: [...CORE_ARTIFACTS, ...STANDARD_ARTIFACTS] },
      { scores: MAJOR_SCORES, length: 25, expected: FULL_CATALOG },
    ];

    for (const { scores, length, expected } of cases) {
      const pack = buildDeterministicPack(contextForScores(scores));
      expect(pack).toHaveLength(length);
      expect(pack.map(({ position, key, title, group }) => ({ position, key, title, group }))).toEqual(
        expected,
      );
    }
  });

  it("gives every one of the 25 Artifacts its title heading and all required headings at the defined level and in order", () => {
    const ctx = contextForScores(MAJOR_SCORES, {}, {
      title: "Launch usage-based subscription billing in a new region",
      rawRequest: "Launch usage-based subscription billing for customers in the EU region.",
      desiredOutcome: "Customers receive accurate EUR invoices.",
      requester: "Finance & Revenue Operations",
      affectedSystems: ["Billing Engine", "Payments Provider"],
      constraints: "Finance sign-off is required before go-live.",
    });
    const pack = buildDeterministicPack(ctx);
    expect(pack).toHaveLength(25);

    for (const snapshot of pack) {
      const definition = getArtifactDefinition(snapshot.key);
      expect(definition, snapshot.key).toBeDefined();
      if (!definition) continue;

      const validation = validateStructure(snapshot.markdown, definition);
      expect(validation, snapshot.key).toMatchObject({ ok: true });
      expect(snapshot.markdown.startsWith(`# ${definition.title}\n`)).toBe(true);
      expect(snapshot.markdown.endsWith("\n")).toBe(true);
      expect(snapshot.markdown.endsWith("\n\n")).toBe(false);

      const headings = headingLines(snapshot.markdown);
      expect(headings[0], snapshot.key).toBe(`# ${definition.title}`);
      const expected = [
        `# ${definition.title}`,
        ...definition.requiredHeadings.map(
          (heading) => `${"#".repeat(heading.level)} ${heading.text}`,
        ),
      ];
      let cursor = 0;
      for (const line of expected) {
        const found = headings.indexOf(line, cursor);
        expect(found, `${snapshot.key} missing heading ${line}`).toBeGreaterThanOrEqual(cursor);
        cursor = found + 1;
      }
      // No required heading may be skipped or reordered even if a document has extra headings.
      for (const heading of definition.requiredHeadings) {
        const line = `${"#".repeat(heading.level)} ${heading.text}`;
        expect(headings.filter((entry) => entry === line), `${snapshot.key} duplicate ${line}`).toHaveLength(1);
      }
    }
  });

  it("produces identical Deterministic Pack Markdown for the same Intake and effective Tier across all Tiers", () => {
    const intakes: Array<{ scores: FactorScores; intake: Partial<ArtifactContext> }> = [
      {
        scores: BASE_SCORES,
        intake: {
          title: "Add delivery-window to click-and-collect confirmation email",
          rawRequest: "Show the delivery window in the confirmation email.",
          desiredOutcome: "Customers see the delivery window.",
          requester: "Customer Experience team",
          affectedSystems: ["Order Notifications", "Click & Collect Fulfilment"],
          constraints: "Reuse the existing delivery-window value.",
        },
      },
      {
        scores: STANDARD_SCORES,
        intake: {
          title: "Expose real-time stock availability to partner marketplace API",
          rawRequest: "Expose stock availability to the partner marketplace.",
          desiredOutcome: "Partners show live stock.",
          requester: "Partnerships team",
          affectedSystems: ["Partner API", "Inventory Service"],
          constraints: "Read-only access; follow API policy.",
        },
      },
      {
        scores: MAJOR_SCORES,
        intake: {
          title: "Launch usage-based subscription billing in a new region",
          rawRequest: "Launch usage-based billing in the EU region.",
          desiredOutcome: "Customers receive accurate EUR invoices.",
          requester: "Finance & Revenue Operations",
          affectedSystems: ["Billing Engine", "Payments Provider"],
          constraints: "Finance and compliance sign-off is required.",
        },
      },
    ];

    for (const { scores, intake } of intakes) {
      const firstCtx = contextForScores(scores, {}, intake);
      const secondCtx = createArtifactContext(
        {
          title: intake.title ?? "",
          rawRequest: intake.rawRequest ?? "",
          desiredOutcome: intake.desiredOutcome ?? null,
          requester: intake.requester ?? null,
          affectedSystems: [...(intake.affectedSystems ?? [])],
          constraints: intake.constraints ?? null,
          factorScores: { ...scores },
        },
        null,
      );
      const first = buildDeterministicPack(firstCtx);
      const second = buildDeterministicPack(secondCtx);
      expect(second).toEqual(first);
      for (const snapshot of first) {
        expect(snapshot.markdown, snapshot.key).not.toMatch(/\b\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/);
        expect(snapshot.markdown, snapshot.key).not.toMatch(
          /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i,
        );
        expect(snapshot.markdown, snapshot.key).not.toMatch(/https?:\/\//);
        expect(snapshot.markdown, snapshot.key).not.toMatch(/\bRevision\s+\d+\b/i);
      }
    }
  });

  it("turns missing optional Intake fields into explicit To confirm prompts across Standard and Major Artifacts", () => {
    for (const scores of [STANDARD_SCORES, MAJOR_SCORES]) {
      const ctx = createArtifactContext({ ...MINIMAL_INTAKE, factorScores: scores }, null);
      const pack = buildDeterministicPack(ctx);
      expect(pack.length).toBeGreaterThan(8);
      for (const snapshot of pack) {
        if (snapshot.key === "sizing-rationale") continue;
        expect(snapshot.markdown, snapshot.key).toMatch(/To confirm/);
        expect(snapshot.markdown, snapshot.key).not.toContain("Customer Experience");
        expect(snapshot.markdown, snapshot.key).not.toContain("Finance & Revenue");
      }
    }
  });

  it("keeps explicit To confirm prompts and derived Intake facts visible when optional fields are provided", () => {
    const ctx = createArtifactContext(
      {
        title: "Expose real-time stock availability to partner marketplace API",
        rawRequest: "Expose read-only stock availability to the partner marketplace API.",
        desiredOutcome: "Partners show live stock availability.",
        requester: "Partnerships & Integrations team",
        affectedSystems: ["Partner API Gateway", "Inventory Service"],
        constraints: "Read-only exposure; no change to reservation logic.",
        factorScores: STANDARD_SCORES,
      },
      null,
    );
    const pack = buildDeterministicPack(ctx);
    expect(pack).toHaveLength(17);
    for (const snapshot of pack) {
      if (snapshot.key === "sizing-rationale") continue;
      expect(snapshot.markdown, snapshot.key).toMatch(/To confirm/);
    }
    const all = pack.map((snapshot) => snapshot.markdown).join("\n");
    expect(all).toContain("Partnerships & Integrations team");
    expect(all).toContain("Partner API Gateway");
    expect(all).toContain("Read-only exposure; no change to reservation logic.");
    expect(all).toContain("Partners show live stock availability.");
  });

  it("Sizing Rationale lists all seven ratings with anchors, total, band, recommendation, override, and effective Tier for Standard and Major", () => {
    const ctx = createArtifactContext(
      {
        title: "Cross-team change overridden to Major",
        rawRequest: "Expose stock to a partner.",
        desiredOutcome: null,
        requester: null,
        affectedSystems: [],
        constraints: null,
        factorScores: STANDARD_SCORES,
      },
      {
        tier: "major-implementation",
        justification: "Regulated commitment requires the full Major Implementation pack.",
        decidedAt: "2026-03-01T12:00:00.000Z",
      },
    );
    const pack = buildDeterministicPack(ctx);
    expect(pack).toHaveLength(25);
    const sizing = pack.find((artifact) => artifact.key === "sizing-rationale")?.markdown ?? "";
    for (const factor of SCORING_FACTORS) {
      expect(sizing).toContain(factor.label);
      expect(sizing).toContain(factor.anchors[STANDARD_SCORES[factor.key]]);
    }
    expect(sizing).toContain("11 / 21");
    expect(sizing).toContain("6–12 → Standard Change");
    expect(sizing).toContain("Tier Recommendation: Standard Change");
    expect(sizing).toContain("Tier Override: Major Implementation");
    expect(sizing).toContain("Regulated commitment requires the full Major Implementation pack.");
    expect(sizing).toContain("Effective Tier: Major Implementation");
    expect(sizing).not.toContain("No Tier Override.");
    expect(sizing).not.toContain("2026-03-01T12:00:00.000Z");
  });

  it("renders both Mermaid blocks in as-is-to-be and a Mermaid diagram in context-map and target-architecture", () => {
    const ctx = contextForScores(MAJOR_SCORES, {}, {
      affectedSystems: ["Billing Engine", "Payments Provider", "EU Tax & Compliance"],
    });
    const pack = buildDeterministicPack(ctx);
    for (const key of DIAGRAM_KEYS) {
      const snapshot = pack.find((artifact) => artifact.key === key);
      expect(snapshot, key).toBeDefined();
      if (!snapshot) continue;
      const blocks = mermaidBlocks(snapshot.markdown);
      if (key === "as-is-to-be") {
        expect(blocks, key).toHaveLength(2);
      } else {
        expect(blocks.length, key).toBeGreaterThanOrEqual(1);
      }
      for (const block of blocks) {
        const lines = block.split("\n");
        expect(lines[0], key).toMatch(/^flowchart (LR|TB)$/);
        expect(block.trim().length).toBeGreaterThan(20);
        // Every node label is quoted and free of characters that break Mermaid labels.
        const labels = [...block.matchAll(/\["([^"]*)"\]/g)].map((match) => match[1]);
        expect(labels.length, key).toBeGreaterThan(0);
        for (const label of labels) {
          expect(label.length, key).toBeGreaterThan(0);
          expect(label.length, key).toBeLessThanOrEqual(48);
          expect(label, key).not.toMatch(/["[\]{}()<>|#;\n]/);
        }
        // Fences are balanced in the enclosing document.
        expect(openedFences(snapshot.markdown).length % 2, key).toBe(0);
      }
      for (const block of blocks) {
        expect(block, key).toContain("Billing Engine");
        expect(block, key).toContain("Payments Provider");
        expect(block, key).toContain("EU Tax & Compliance");
      }
    }
  });

  it("uses clearly generic baseline nodes in Mermaid diagrams when Affected Systems & Teams are empty", () => {
    const ctx = createArtifactContext({ ...MINIMAL_INTAKE, factorScores: MAJOR_SCORES }, null);
    const pack = buildDeterministicPack(ctx);
    const blocksFor = (key: string) =>
      mermaidBlocks(pack.find((artifact) => artifact.key === key)?.markdown ?? "").join("\n");

    const asIsToBe = blocksFor("as-is-to-be");
    expect(asIsToBe).toContain("Client or Caller");
    expect(asIsToBe).toContain("Affected Component");
    expect(asIsToBe).toContain("Changed Component");
    expect(asIsToBe).toContain("Downstream System");
    expect(asIsToBe).toMatch(/To confirm/);

    const contextMap = blocksFor("context-map");
    expect(contextMap).toContain("Core Context");
    expect(contextMap).toContain("Supporting Context");
    expect(contextMap).toContain("External Context");
    expect(contextMap).toMatch(/To confirm/);

    const targetArchitecture = blocksFor("target-architecture");
    expect(targetArchitecture).toContain("Client or Caller");
    expect(targetArchitecture).toContain("Entry Point or API");
    expect(targetArchitecture).toContain("Changed Component");
    expect(targetArchitecture).toContain("Data Store");
    expect(targetArchitecture).toContain("Downstream System");
    expect(targetArchitecture).toMatch(/To confirm/);
  });

  it("sanitizes and truncates Mermaid labels derived from Affected Systems & Teams", () => {
    const ctx = contextForScores(MAJOR_SCORES, {}, {
      affectedSystems: [
        'Billing "Core" [v2] (legacy)',
        "A very long affected system name that definitely exceeds the diagram label limit",
        "Payments_Provider & Tax",
      ],
    });
    const pack = buildDeterministicPack(ctx);
    for (const key of DIAGRAM_KEYS) {
      const snapshot = pack.find((artifact) => artifact.key === key);
      expect(snapshot, key).toBeDefined();
      if (!snapshot) continue;
      for (const block of mermaidBlocks(snapshot.markdown)) {
        expect(block, key).toContain("Billing Core v2 legacy");
        expect(block, key).toContain("Payments_Provider & Tax");
        const labels = [...block.matchAll(/\["([^"]*)"\]/g)].map((match) => match[1]);
        expect(labels.every((label) => label.length <= 48 && !label.includes('"'))).toBe(true);
        expect(labels.some((label) => label.startsWith("A very long affected system name"))).toBe(
          true,
        );
      }
    }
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

describe("Seed Examples — all three Tiers", () => {
  it("provides quick-change, standard-change, and major-implementation with the documented titles, ratings, totals, and Tiers", () => {
    const expected = [
      {
        key: "quick-change",
        title: "Add delivery-window to click-and-collect confirmation email",
        tier: "quick-change",
        totalScore: 2,
        factorScores: BASE_SCORES,
      },
      {
        key: "standard-change",
        title: "Expose real-time stock availability to partner marketplace API",
        tier: "standard-change",
        totalScore: 11,
        factorScores: STANDARD_SCORES,
      },
      {
        key: "major-implementation",
        title: "Launch usage-based subscription billing in a new region",
        tier: "major-implementation",
        totalScore: 20,
        factorScores: MAJOR_SCORES,
      },
    ] as const;

    expect(SEED_EXAMPLES.map((example) => example.key)).toEqual(expected.map((item) => item.key));
    expect(listSeedExampleSummaries()).toEqual(
      expected.map(({ key, title, tier, totalScore }) => ({ key, title, tier, totalScore })),
    );

    for (const item of expected) {
      const example = getSeedExample(item.key);
      expect(example, item.key).toBeDefined();
      if (!example) continue;
      expect(example.intake.title).toBe(item.title);
      expect(example.intake.factorScores).toEqual(item.factorScores);
      const scoring = scoreIntake(example.intake.factorScores);
      expect(scoring).toEqual({ totalScore: item.totalScore, tierRecommendation: item.tier });
    }
    expect(getSeedExample("unknown")).toBeUndefined();
  });

  it("gives every Seed Example complete structured Intake fields and full packs for its Tier", () => {
    for (const example of SEED_EXAMPLES) {
      const { intake } = example;
      expect(intake.rawRequest.length, example.key).toBeGreaterThan(20);
      expect(intake.desiredOutcome, example.key).toBeTruthy();
      expect(intake.requester, example.key).toBeTruthy();
      expect(intake.constraints, example.key).toBeTruthy();
      expect(intake.affectedSystems.length, example.key).toBeGreaterThan(0);
      expect(Object.keys(intake.factorScores)).toHaveLength(7);

      const ctx = createArtifactContext(intake, null);
      const pack = buildDeterministicPack(ctx);
      expect(pack.length, example.key).toBe(
        example.key === "quick-change" ? 8 : example.key === "standard-change" ? 17 : 25,
      );
      const all = pack.map((snapshot) => snapshot.markdown).join("\n");
      expect(all, example.key).toContain(intake.rawRequest);
      for (const system of intake.affectedSystems) {
        expect(all, `${example.key} should mention ${system}`).toContain(system);
      }
    }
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
      "Body.",
      "## First Section",
      "Body.",
      "### Detail",
      "Detail body.",
    ].join("\n");
    expect(validateStructure(reordered, definition).ok).toBe(false);
    expect(validateStructure(valid.replace("### Detail", "#### Detail"), definition).ok).toBe(false);
  });

  it("rejects extra top-level H2 sections and extra H1 headings", () => {
    const extraSection = valid.replace(
      "## Second Section",
      "## Extra Section\n\nExtra body.\n\n## Second Section",
    );
    expect(validateStructure(extraSection, definition).ok).toBe(false);

    const extraH1 = valid.replace("## First Section", "# Another Top-Level Title\n\n## First Section");
    expect(validateStructure(extraH1, definition).ok).toBe(false);

    const extraH2AtEnd = `${valid}\n## Trailing Extra Section\n\nTrailing body.\n`;
    expect(validateStructure(extraH2AtEnd, definition).ok).toBe(false);
  });

  it("rejects duplicated required headings", () => {
    const duplicateSection = valid.replace(
      "## Second Section",
      "## First Section\n\nDuplicate body.\n\n## Second Section",
    );
    expect(validateStructure(duplicateSection, definition).ok).toBe(false);

    const duplicateDetail = valid.replace(
      "### Detail\n\nDetail body.",
      "### Detail\n\nDetail body.\n\n### Detail\n\nDuplicate detail.",
    );
    expect(validateStructure(duplicateDetail, definition).ok).toBe(false);
  });

  it("rejects emptied required sections, including sections containing only subheadings", () => {
    const emptiedFirst = [
      "# Example Artifact",
      "",
      "Intro.",
      "",
      "## First Section",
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
    expect(validateStructure(emptiedFirst, definition).ok).toBe(false);

    const onlySubheading = [
      "# Example Artifact",
      "",
      "## First Section",
      "",
      "### Extra Subheading",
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
    expect(validateStructure(onlySubheading, definition).ok).toBe(false);

    const emptyDetail = valid.replace("Detail body.", "");
    expect(validateStructure(emptyDetail, definition).ok).toBe(false);
  });

  it("allows extra H3 and H4 subheadings inside a required section, including fenced code as content", () => {
    const enriched = [
      "# Example Artifact",
      "",
      "## First Section",
      "",
      "Body.",
      "",
      "### Extra Subheading",
      "",
      "More body.",
      "",
      "#### Deeper Subheading",
      "",
      "Deep body.",
      "",
      "## Second Section",
      "",
      "```text",
      "code block only section body",
      "```",
      "",
      "### Detail",
      "",
      "Detail body.",
      "",
    ].join("\n");
    expect(validateStructure(enriched, definition).ok).toBe(true);
  });

  it("rejects extra subheadings that appear outside any required section", () => {
    const beforeFirstSection = [
      "# Example Artifact",
      "",
      "### Stray Heading",
      "",
      "Stray body.",
      "",
      "## First Section",
      "",
      "Body.",
      "",
      "## Second Section",
      "",
      "Body.",
      "",
      "### Detail",
      "",
      "Detail body.",
    ].join("\n");
    expect(validateStructure(beforeFirstSection, definition).ok).toBe(false);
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
      "Detail body.",
      "",
    ].join("\n");
    expect(validateStructure(withFence, definition).ok).toBe(true);
  });
});
