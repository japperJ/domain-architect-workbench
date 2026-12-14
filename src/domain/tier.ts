export const TIERS = [
  { slug: "quick-change", label: "Quick Change" },
  { slug: "standard-change", label: "Standard Change" },
  { slug: "major-implementation", label: "Major Implementation" },
] as const;

export type Tier = (typeof TIERS)[number]["slug"];

export const TIER_SLUGS = TIERS.map((tier) => tier.slug) as readonly Tier[];

const TIER_LABELS: Record<Tier, string> = {
  "quick-change": "Quick Change",
  "standard-change": "Standard Change",
  "major-implementation": "Major Implementation",
};

export interface TierOverride {
  tier: Tier;
  justification: string;
  decidedAt: string;
}

export interface TierOverrideInput {
  tier: Tier;
  justification: string;
}

export function isTier(value: unknown): value is Tier {
  return typeof value === "string" && (TIER_SLUGS as readonly string[]).includes(value);
}

export function tierLabel(tier: Tier): string {
  return TIER_LABELS[tier];
}

export function resolveEffectiveTier(
  tierRecommendation: Tier,
  tierOverride: TierOverride | null,
): Tier {
  return tierOverride ? tierOverride.tier : tierRecommendation;
}

export type TierOverrideValidation =
  | { ok: true; override: TierOverrideInput }
  | { ok: false; fields: Record<string, string> };

/**
 * Validates a Tier Override against the Tier Recommendation: the override must
 * name a different Tier and carry a justification that is non-empty after trim.
 */
export function validateTierOverride(input: unknown, tierRecommendation: Tier): TierOverrideValidation {
  const fields: Record<string, string> = {};
  const candidate =
    typeof input === "object" && input !== null && !Array.isArray(input)
      ? (input as Record<string, unknown>)
      : {};

  const tier = candidate.tier;
  let validTier: Tier | null = null;
  if (!isTier(tier)) {
    fields.tier = "Select a valid Tier for the Tier Override.";
  } else if (tier === tierRecommendation) {
    fields.tier = "A Tier Override must select a Tier different from the Tier Recommendation.";
  } else {
    validTier = tier;
  }

  const justification = typeof candidate.justification === "string" ? candidate.justification.trim() : "";
  if (justification.length === 0) {
    fields.justification = "Enter a justification for the Tier Override.";
  }

  if (validTier === null || Object.keys(fields).length > 0) {
    return { ok: false, fields };
  }

  return { ok: true, override: { tier: validTier, justification } };
}
