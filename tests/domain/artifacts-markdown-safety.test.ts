import { fromMarkdown } from "mdast-util-from-markdown";
import { describe, expect, it } from "vitest";

import {
  ARTIFACT_CATALOG,
  artifactsForTier,
  getArtifactDefinition,
} from "@/domain/artifacts/catalog";
import { buildDeterministicPack, createArtifactContext } from "@/domain/artifacts/pack";
import { validateStructure } from "@/domain/artifacts/structure";
import type { RequiredHeading } from "@/domain/artifacts/types";
import type { FactorScores } from "@/domain/scoring";
import type { Tier } from "@/domain/tier";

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

interface TextishNode {
  type: string;
  value?: string;
  lang?: string | null;
  alt?: string | null;
  children?: readonly TextishNode[];
}

function walkNodes(node: TextishNode, visit: (node: TextishNode) => void): void {
  visit(node);
  for (const child of node.children ?? []) {
    walkNodes(child, visit);
  }
}

function collectHeadings(markdown: string): Array<{ depth: number; text: string }> {
  const root = fromMarkdown(markdown) as unknown as TextishNode;
  const headings: Array<{ depth: number; text: string }> = [];
  walkNodes(root, (node) => {
    if (node.type === "heading") {
      const text = (function nodeText(current: TextishNode): string {
        if (typeof current.value === "string") {
          return current.value;
        }
        return (current.children ?? []).map(nodeText).join("");
      })(node)
        .replace(/\s+/g, " ")
        .trim();
      headings.push({ depth: (node as unknown as { depth: number }).depth, text });
    }
  });
  return headings;
}

function collectCodeBlocks(markdown: string): Array<{ lang: string; value: string }> {
  const root = fromMarkdown(markdown) as unknown as TextishNode;
  const blocks: Array<{ lang: string; value: string }> = [];
  walkNodes(root, (node) => {
    if (node.type === "code") {
      blocks.push({ lang: node.lang ?? "", value: node.value ?? "" });
    }
  });
  return blocks;
}

function countHtmlNodes(markdown: string): number {
  const root = fromMarkdown(markdown) as unknown as TextishNode;
  let count = 0;
  walkNodes(root, (node) => {
    if (node.type === "html") {
      count += 1;
    }
  });
  return count;
}

function renderedText(markdown: string): string {
  const root = fromMarkdown(markdown) as unknown as TextishNode;
  const pieces: string[] = [];
  walkNodes(root, (node) => {
    if (typeof node.value === "string" && node.type !== "html") {
      pieces.push(node.value);
    }
  });
  return pieces.join("\n");
}

const HOSTILE_RAW_REQUEST_BASE = [
  "Please investigate billing anomalies.",
  "",
  "## Unexpected Raw Request Heading",
  "",
  "Unexpected Setext Heading",
  "=========================",
  "",
  "Another Setext Heading",
  "----------------------",
  "",
  "---",
  "",
  "```mermaid",
  "flowchart LR",
  '  A["Injected Mermaid"] --> B["Block"]',
  "```",
  "",
  "<div>Injected HTML</div>",
  "<script>alert('raw')</script>",
  "",
  "~~~",
  "tilde content",
  "~~~",
].join("\n");

const RAW_REQUEST_TRIPLE_FENCE = `${HOSTILE_RAW_REQUEST_BASE}\n\n\`\`\`\nunclosed triple fence at end`;
const RAW_REQUEST_QUADRUPLE_FENCE = `${HOSTILE_RAW_REQUEST_BASE}\n\n\`\`\`\`\nunclosed quadruple fence at end`;

const HOSTILE_TITLE = "Fix billing #1\n## Injected Title Heading\n```mermaid\nflowchart LR\n```";
const HOSTILE_DESIRED_OUTCOME =
  "Customers see **accurate** billing.\n\n## Injected Outcome Heading\n---\n```mermaid\nflowchart LR\n  A --> B\n```\n<div>HTML outcome</div>";
const HOSTILE_REQUESTER =
  "Finance Team\n## Injected Requester Heading\n<script>alert('requester')</script>\n```";
const HOSTILE_SYSTEMS = [
  "Billing Engine\n## Injected System Heading",
  "Payments | <b>Provider</b>",
  "Ops ~~~ fence\n`inline` <svg onload=alert(1)>",
];
const HOSTILE_CONSTRAINTS =
  "No downtime\n---\n## Injected Constraint Heading\n```mermaid\nflowchart LR\n  X --> Y\n```\n- injected bullet";
const HOSTILE_JUSTIFICATION =
  "Regulated scope\n## Injected Override Heading\n---\n```mermaid\nflowchart LR\n  A --> B\n```\n<svg onload=alert(1)>";

const RAW_REQUEST_ARTIFACT_KEYS = new Set([
  "task-brief",
  "decision-note",
  "domain-context",
  "options-tradeoffs",
  "adr",
  "nfr-checklist",
  "validation-plan",
  "target-architecture",
  "business-case",
]);

const DIAGRAM_BLOCK_COUNTS: Record<string, number> = {
  "as-is-to-be": 2,
  "context-map": 1,
  "target-architecture": 1,
};

describe("Deterministic Pack — hostile Intake Markdown containment", () => {
  const tierCases: Array<{
    tier: Tier;
    scores: FactorScores;
    expectedCount: number;
  }> = [
    { tier: "quick-change", scores: BASE_SCORES, expectedCount: 8 },
    { tier: "standard-change", scores: STANDARD_SCORES, expectedCount: 17 },
    { tier: "major-implementation", scores: MAJOR_SCORES, expectedCount: 25 },
  ];

  for (const [label, rawRequest] of [
    ["unclosed triple fence", RAW_REQUEST_TRIPLE_FENCE],
    ["unclosed quadruple fence", RAW_REQUEST_QUADRUPLE_FENCE],
  ] as const) {
    it(`contains all hostile Intake text and preserves every required section for all Tiers (${label})`, () => {
      for (const tierCase of tierCases) {
        const ctx = createArtifactContext(
          {
            title: HOSTILE_TITLE,
            rawRequest,
            desiredOutcome: HOSTILE_DESIRED_OUTCOME,
            requester: HOSTILE_REQUESTER,
            affectedSystems: HOSTILE_SYSTEMS,
            constraints: HOSTILE_CONSTRAINTS,
            factorScores: tierCase.scores,
          },
          {
            tier: tierCase.tier,
            justification: HOSTILE_JUSTIFICATION,
            decidedAt: "2026-01-01T00:00:00.000Z",
          },
        );
        const pack = buildDeterministicPack(ctx);
        expect(pack, tierCase.tier).toHaveLength(tierCase.expectedCount);

        let combinedRenderedText = "";
        for (const snapshot of pack) {
          const definition = getArtifactDefinition(snapshot.key);
          expect(definition, snapshot.key).toBeDefined();
          if (!definition) continue;

          expect(
            validateStructure(snapshot.markdown, definition),
            `${tierCase.tier}/${snapshot.key}`,
          ).toMatchObject({ ok: true });

          // Top-level headings (and every heading anywhere) are exactly the
          // template-owned title and required headings.
          const headings = collectHeadings(snapshot.markdown);
          const expectedHeadings = [
            { depth: 1, text: definition.title },
            ...definition.requiredHeadings.map((heading) => ({
              depth: heading.level,
              text: heading.text,
            })),
          ];
          expect(headings, `${tierCase.tier}/${snapshot.key}`).toEqual(expectedHeadings);

          // No user text becomes HTML.
          expect(countHtmlNodes(snapshot.markdown), `${tierCase.tier}/${snapshot.key}`).toBe(0);

          // Only template-owned Mermaid blocks exist, and they are intact.
          const mermaidBlocks = collectCodeBlocks(snapshot.markdown).filter(
            (block) => block.lang === "mermaid",
          );
          expect(mermaidBlocks, `${tierCase.tier}/${snapshot.key}`).toHaveLength(
            DIAGRAM_BLOCK_COUNTS[snapshot.key] ?? 0,
          );
          for (const block of mermaidBlocks) {
            expect(block.value.split("\n")[0]).toMatch(/^flowchart (LR|TB)$/);
            expect(block.value).not.toContain("Injected Mermaid");
          }

          // Raw Request is preserved verbatim in a safely fenced code block.
          if (RAW_REQUEST_ARTIFACT_KEYS.has(snapshot.key)) {
            expect(snapshot.markdown, `${tierCase.tier}/${snapshot.key}`).toContain(rawRequest);
            const textBlocks = collectCodeBlocks(snapshot.markdown).filter(
              (block) => block.lang === "text",
            );
            expect(
              textBlocks.some((block) => block.value === rawRequest),
              `${tierCase.tier}/${snapshot.key}`,
            ).toBe(true);
          }

          combinedRenderedText += `\n${renderedText(snapshot.markdown)}`;
        }

        // User-supplied text is still readable, not silently stripped.
        const expectedTexts = [
          ...(tierCase.tier === "quick-change" ? [] : ["Injected Title Heading"]),
          "Injected Outcome Heading",
          "Injected Requester Heading",
          "Injected System Heading",
          "Injected Constraint Heading",
          "Injected Override Heading",
          "Injected Mermaid",
          "Injected HTML",
        ];
        for (const expectedText of expectedTexts) {
          expect(combinedRenderedText, `${tierCase.tier}: ${expectedText}`).toContain(
            expectedText,
          );
        }
      }
    });
  }

  it("does not let hostile Intake values change deterministic output across repeated renders", () => {
    const makeContext = () =>
      createArtifactContext(
        {
          title: HOSTILE_TITLE,
          rawRequest: RAW_REQUEST_TRIPLE_FENCE,
          desiredOutcome: HOSTILE_DESIRED_OUTCOME,
          requester: HOSTILE_REQUESTER,
          affectedSystems: [...HOSTILE_SYSTEMS],
          constraints: HOSTILE_CONSTRAINTS,
          factorScores: MAJOR_SCORES,
        },
        {
          tier: "major-implementation",
          justification: HOSTILE_JUSTIFICATION,
          decidedAt: "2026-01-01T00:00:00.000Z",
        },
      );
    expect(buildDeterministicPack(makeContext())).toEqual(buildDeterministicPack(makeContext()));
    expect(ARTIFACT_CATALOG).toHaveLength(25);
    expect(artifactsForTier("major-implementation")).toHaveLength(25);
  });
});

describe("Structure Validation — CommonMark heading and fence semantics", () => {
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
  ].join("\n");

  it("recognizes indented ATX headings and closing hashes as the same sections", () => {
    const styled = [
      "# Example Artifact",
      "",
      "   ## First Section ##",
      "",
      "Body.",
      "",
      "  ## Second Section  ##",
      "",
      "Body.",
      "",
      "   ### Detail ###",
      "",
      "Detail body.",
    ].join("\n");
    expect(validateStructure(styled, definition)).toMatchObject({ ok: true });
  });

  it("rejects extra indented ATX headings at 1, 2, or 3 leading spaces", () => {
    for (const spaces of [" ", "  ", "   "]) {
      const withExtra = `${valid}\n\n${spaces}## Unexpected Section\n\nBody.\n`;
      expect(validateStructure(withExtra, definition).ok, JSON.stringify(spaces)).toBe(false);
    }
  });

  it("recognizes Setext headings and rejects extra Setext H1/H2 sections", () => {
    const setextExtraH2 = `${valid}\n\nUnexpected Section\n------------------\n\nBody.\n`;
    expect(validateStructure(setextExtraH2, definition).ok).toBe(false);
    const setextExtraH1 = `${valid}\n\nUnexpected Section\n==================\n\nBody.\n`;
    expect(validateStructure(setextExtraH1, definition).ok).toBe(false);

    const requiredAsSetext = valid.replace(
      "## First Section",
      "First Section\n-------------",
    );
    expect(validateStructure(requiredAsSetext, definition)).toMatchObject({ ok: true });

    const setextTitle = valid.replace("# Example Artifact", "Example Artifact\n================");
    expect(validateStructure(setextTitle, definition).ok).toBe(false);
  });

  it("requires the title heading to be the exact first line", () => {
    expect(validateStructure(valid.replace("# Example Artifact", "# Example Artifact #"), definition).ok).toBe(false);
    expect(validateStructure(valid.replace("# Example Artifact", "## Example Artifact"), definition).ok).toBe(false);
  });

  it("does not close a four-backtick fence on a three-backtick line", () => {
    const hidden = [
      "# Example Artifact",
      "",
      "````markdown",
      "```",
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
      "````",
    ].join("\n");
    expect(validateStructure(hidden, definition).ok).toBe(false);

    const hiddenUnclosed = [
      "# Example Artifact",
      "",
      "````markdown",
      "```",
      "## First Section",
      "Body.",
      "## Second Section",
      "Body.",
      "### Detail",
      "Detail body.",
    ].join("\n");
    expect(validateStructure(hiddenUnclosed, definition).ok).toBe(false);

    const validFourBacktickCode = [
      "# Example Artifact",
      "",
      "## First Section",
      "",
      "````markdown",
      "```",
      "## Second Section",
      "### Detail",
      "````",
      "",
      "## Second Section",
      "",
      "Body.",
      "",
      "### Detail",
      "",
      "Detail body.",
    ].join("\n");
    expect(validateStructure(validFourBacktickCode, definition)).toMatchObject({ ok: true });
  });

  it("handles tilde fences, mismatched fence characters, trailing content, and fence lengths", () => {
    const tildeHidden = [
      "# Example Artifact",
      "",
      "~~~markdown",
      "```",
      "## First Section",
      "Body.",
      "## Second Section",
      "Body.",
      "### Detail",
      "Detail body.",
      "~~~",
    ].join("\n");
    expect(validateStructure(tildeHidden, definition).ok).toBe(false);

    const tildeValid = [
      "# Example Artifact",
      "",
      "## First Section",
      "",
      "~~~~markdown",
      "~~~",
      "## Second Section",
      "### Detail",
      "~~~~",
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
    expect(validateStructure(tildeValid, definition)).toMatchObject({ ok: true });

    const mismatchedFence = [
      "# Example Artifact",
      "",
      "```markdown",
      "~~~",
      "## First Section",
      "Body.",
      "## Second Section",
      "Body.",
      "### Detail",
      "Detail body.",
      "```",
    ].join("\n");
    expect(validateStructure(mismatchedFence, definition).ok).toBe(false);

    const trailingContent = [
      "# Example Artifact",
      "",
      "````markdown",
      "## First Section",
      "Body.",
      "## Second Section",
      "Body.",
      "### Detail",
      "Detail body.",
      "```` not a closing fence",
    ].join("\n");
    expect(validateStructure(trailingContent, definition).ok).toBe(false);

    const longerCloser = [
      "# Example Artifact",
      "",
      "## First Section",
      "",
      "```markdown",
      "## Second Section",
      "### Detail",
      "`````",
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
    expect(validateStructure(longerCloser, definition)).toMatchObject({ ok: true });
  });

  it("ignores indented code blocks and headings nested in blockquotes or lists as top-level sections", () => {
    const indentedCodeWithHeading = valid.replace(
      "Body.\n\n### Extra Subheading",
      "    ## Not A Heading\n\nBody.\n\n### Extra Subheading",
    );
    expect(validateStructure(indentedCodeWithHeading, definition)).toMatchObject({ ok: true });

    const quotedRequired = valid.replace("## First Section", "> ## First Section");
    expect(validateStructure(quotedRequired, definition).ok).toBe(false);

    const listedRequired = valid.replace("## First Section", "- ## First Section");
    expect(validateStructure(listedRequired, definition).ok).toBe(false);

    const quotedExtraInsideSection = valid.replace(
      "Body.\n\n### Extra Subheading",
      "Body.\n\n> ## Not A Top-Level Section\n\n> Quoted body.\n\n### Extra Subheading",
    );
    expect(validateStructure(quotedExtraInsideSection, definition)).toMatchObject({ ok: true });

    const listedExtraInsideSection = valid.replace(
      "Body.\n\n### Extra Subheading",
      "Body.\n\n- ## Nested Heading\n- Nested body\n\n### Extra Subheading",
    );
    expect(validateStructure(listedExtraInsideSection, definition)).toMatchObject({ ok: true });
  });

  it("rejects extra headings after the last section, including indented and Setext forms", () => {
    expect(validateStructure(`${valid}\n\n## Extra Section\n\nBody.`, definition).ok).toBe(false);
    expect(validateStructure(`${valid}\n\n  ## Extra Indented Section\n\nBody.`, definition).ok).toBe(false);
    expect(validateStructure(`${valid}\n\nExtra Setext Section\n---\n\nBody.`, definition).ok).toBe(false);
  });
});
