import type { Tier } from "./tier";

export const FACTOR_KEYS = [
  "blastRadius",
  "reversibility",
  "dataContractImpact",
  "nfrSecurityCompliance",
  "uncertaintyNovelty",
  "dependencyCoordination",
  "investmentStrategicImpact",
] as const;

export type FactorKey = (typeof FACTOR_KEYS)[number];

export interface ScoringFactorDefinition {
  readonly key: FactorKey;
  readonly label: string;
  readonly anchors: readonly [string, string, string, string];
}

export const SCORING_FACTORS = [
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
] as const satisfies readonly ScoringFactorDefinition[];

export type FactorScores = Record<FactorKey, number>;

export const MAX_TOTAL_SCORE = 21;
export const MIN_TOTAL_SCORE = 0;

export const TIER_THRESHOLDS = [
  { tier: "quick-change", min: 0, max: 5, label: "Quick Change" },
  { tier: "standard-change", min: 6, max: 12, label: "Standard Change" },
  { tier: "major-implementation", min: 13, max: 21, label: "Major Implementation" },
] as const;

export type FactorScoresValidation =
  | { ok: true; scores: FactorScores }
  | { ok: false; fields: Record<string, string> };

export function validateFactorScores(input: unknown): FactorScoresValidation {
  const fields: Record<string, string> = {};
  const candidate =
    typeof input === "object" && input !== null && !Array.isArray(input)
      ? (input as Record<string, unknown>)
      : null;

  if (candidate === null) {
    return { ok: false, fields: { factorScores: "Provide a rating from 0 to 3 for all seven Scoring Factors." } };
  }

  for (const key of Object.keys(candidate)) {
    if (!(FACTOR_KEYS as readonly string[]).includes(key)) {
      fields[`factorScores.${key}`] = "Unknown Scoring Factor.";
    }
  }

  const scores = {} as FactorScores;
  for (const factor of SCORING_FACTORS) {
    const value = candidate[factor.key];
    if (value === undefined || value === null) {
      fields[`factorScores.${factor.key}`] = `${factor.label} rating is required.`;
      continue;
    }
    if (typeof value !== "number" || !Number.isInteger(value) || value < 0 || value > 3) {
      fields[`factorScores.${factor.key}`] = `${factor.label} rating must be an integer from 0 to 3.`;
      continue;
    }
    scores[factor.key] = value;
  }

  if (Object.keys(fields).length > 0) {
    return { ok: false, fields };
  }
  return { ok: true, scores };
}

export function tierFromTotal(total: number): Tier {
  if (!Number.isInteger(total) || total < MIN_TOTAL_SCORE || total > MAX_TOTAL_SCORE) {
    throw new RangeError(`Total score must be an integer from ${MIN_TOTAL_SCORE} to ${MAX_TOTAL_SCORE}.`);
  }
  const band = TIER_THRESHOLDS.find((threshold) => total >= threshold.min && total <= threshold.max);
  if (!band) {
    throw new RangeError(`No Tier threshold matches total score ${total}.`);
  }
  return band.tier;
}

export function totalScore(scores: FactorScores): number {
  return SCORING_FACTORS.reduce((sum, factor) => sum + scores[factor.key], 0);
}

export interface ScoringResult {
  totalScore: number;
  tierRecommendation: Tier;
}

export function scoreIntake(scores: FactorScores): ScoringResult {
  const total = totalScore(scores);
  return { totalScore: total, tierRecommendation: tierFromTotal(total) };
}

export function scoringFactor(key: FactorKey): (typeof SCORING_FACTORS)[number] {
  const factor = SCORING_FACTORS.find((item) => item.key === key);
  if (!factor) {
    throw new Error(`Unknown Scoring Factor: ${key}`);
  }
  return factor;
}

export function anchorForRating(key: FactorKey, rating: number): string {
  const factor = scoringFactor(key);
  const anchor = factor.anchors[rating];
  if (anchor === undefined) {
    throw new RangeError(`Rating must be an integer from 0 to 3 for ${factor.label}.`);
  }
  return anchor;
}

export function thresholdBandLabel(total: number): string {
  const band = TIER_THRESHOLDS.find((threshold) => total >= threshold.min && total <= threshold.max);
  if (!band) {
    throw new RangeError(`No Tier threshold band matches total score ${total}.`);
  }
  return `${band.min}–${band.max} → ${band.label}`;
}

export interface FactorRating {
  key: FactorKey;
  label: string;
  rating: number;
  anchor: string;
}

export function factorRatings(scores: FactorScores): FactorRating[] {
  return SCORING_FACTORS.map((factor) => {
    const rating = scores[factor.key];
    return {
      key: factor.key,
      label: factor.label,
      rating,
      anchor: anchorForRating(factor.key, rating),
    };
  });
}
