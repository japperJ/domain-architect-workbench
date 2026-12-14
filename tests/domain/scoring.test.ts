import { describe, expect, it } from "vitest";

import {
  MAX_TOTAL_SCORE,
  SCORING_FACTORS,
  scoreIntake,
  tierFromTotal,
  validateFactorScores,
  type FactorKey,
  type FactorScores,
} from "@/domain/scoring";

const ANCHORS: Record<FactorKey, [string, string, string, string]> = {
  blastRadius: [
    "One component, one team",
    "Multiple components, one team",
    "Multiple teams or a shared interface",
    "Organization-wide, external partners, or customers at scale",
  ],
  reversibility: [
    "Trivial rollback (config/feature flag, no data change)",
    "Straightforward rollback or forward-fix",
    "Coordinated rollback across systems or teams",
    "Irreversible or very costly to undo (data migration, public contract, legal commitment)",
  ],
  dataContractImpact: [
    "None",
    "Additive or internal schema/API change",
    "Breaking shared contract, event, or schema with migration",
    "Cross-domain data ownership change or regulated/financial record",
  ],
  nfrSecurityCompliance: [
    "No material impact",
    "Minor performance or operability consideration",
    "Significant availability, performance, security, or privacy requirement",
    "Regulated or high-risk activity needing formal compliance or security sign-off",
  ],
  uncertaintyNovelty: [
    "Repeat of a well-understood change",
    "Familiar work with minor unknowns",
    "Significant unknowns or unfamiliar technology/domain",
    "Requires discovery, research, or a prototype before design can settle",
  ],
  dependencyCoordination: [
    "None beyond the team",
    "One internal dependency",
    "Several teams or coordinated sequencing",
    "Critical external/vendor dependencies or long lead times",
  ],
  investmentStrategicImpact: [
    "Days of effort, no strategic shift",
    "One sprint or small initiative",
    "Multiple sprints or a roadmap-level investment",
    "Multi-quarter investment or strategic capability change",
  ],
};

function scores(values: number[]): FactorScores {
  const keys = Object.keys(ANCHORS) as FactorKey[];
  return Object.fromEntries(keys.map((key, index) => [key, values[index]])) as FactorScores;
}

describe("Scoring Factors", () => {
  it("defines the seven Scoring Factors in the canonical order with labels", () => {
    expect(SCORING_FACTORS.map((factor) => factor.key)).toEqual([
      "blastRadius",
      "reversibility",
      "dataContractImpact",
      "nfrSecurityCompliance",
      "uncertaintyNovelty",
      "dependencyCoordination",
      "investmentStrategicImpact",
    ]);
    expect(SCORING_FACTORS.map((factor) => factor.label)).toEqual([
      "Blast Radius",
      "Reversibility",
      "Data & Contract Impact",
      "NFR, Security & Compliance Impact",
      "Uncertainty & Novelty",
      "Dependency & Coordination",
      "Investment & Strategic Impact",
    ]);
  });

  it("gives every Scoring Factor the four 0–3 anchor descriptions from the Tier Scoring Model", () => {
    for (const factor of SCORING_FACTORS) {
      expect(factor.anchors).toHaveLength(4);
      expect(factor.anchors).toEqual(ANCHORS[factor.key]);
    }
  });
});

describe("Tier Scoring Model boundaries", () => {
  it.each([
    { values: [0, 0, 0, 0, 0, 0, 0], total: 0, tier: "quick-change" },
    { values: [1, 1, 1, 1, 1, 0, 0], total: 5, tier: "quick-change" },
    { values: [1, 1, 1, 1, 1, 1, 0], total: 6, tier: "standard-change" },
    { values: [2, 2, 2, 2, 2, 1, 1], total: 12, tier: "standard-change" },
    { values: [2, 2, 2, 2, 2, 2, 1], total: 13, tier: "major-implementation" },
    { values: [3, 3, 3, 3, 3, 3, 3], total: 21, tier: "major-implementation" },
  ])("maps total $total to $tier", ({ values, total, tier }) => {
    expect(tierFromTotal(total)).toBe(tier);
    const result = scoreIntake(scores(values));
    expect(result.totalScore).toBe(total);
    expect(result.tierRecommendation).toBe(tier);
  });

  it("sums all seven ratings for the total score out of 21", () => {
    expect(MAX_TOTAL_SCORE).toBe(21);
    expect(scoreIntake(scores([3, 0, 2, 1, 3, 1, 2]))).toEqual({
      totalScore: 12,
      tierRecommendation: "standard-change",
    });
  });

  it("rejects totals outside 0–21", () => {
    expect(() => tierFromTotal(-1)).toThrow();
    expect(() => tierFromTotal(22)).toThrow();
    expect(() => tierFromTotal(2.5)).toThrow();
  });
});

describe("Scoring Factor validation", () => {
  it("accepts seven integer ratings from 0 to 3", () => {
    const result = validateFactorScores(scores([3, 0, 2, 1, 3, 1, 2]));
    expect(result).toEqual({ ok: true, scores: scores([3, 0, 2, 1, 3, 1, 2]) });
  });

  it("rejects missing factors with per-field details", () => {
    const input = scores([1, 1, 1, 1, 1, 1, 1]) as Record<string, unknown>;
    delete input.blastRadius;
    delete input.investmentStrategicImpact;
    const result = validateFactorScores(input);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(Object.keys(result.fields).sort()).toEqual([
        "factorScores.blastRadius",
        "factorScores.investmentStrategicImpact",
      ]);
    }
  });

  it("rejects non-integers and out-of-range ratings", () => {
    const result = validateFactorScores({
      ...scores([2, 2, 2, 2, 2, 2, 2]),
      reversibility: 1.5,
      dataContractImpact: 4,
      uncertaintyNovelty: -1,
      dependencyCoordination: Number.NaN,
      blastRadius: "2",
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(Object.keys(result.fields).sort()).toEqual([
        "factorScores.blastRadius",
        "factorScores.dataContractImpact",
        "factorScores.dependencyCoordination",
        "factorScores.reversibility",
        "factorScores.uncertaintyNovelty",
      ]);
    }
  });

  it("rejects non-object input and unknown factors", () => {
    expect(validateFactorScores(null).ok).toBe(false);
    expect(validateFactorScores([]).ok).toBe(false);
    const extra = { ...scores([1, 1, 1, 1, 1, 1, 1]), unknownFactor: 1 };
    expect(validateFactorScores(extra).ok).toBe(false);
  });
});
