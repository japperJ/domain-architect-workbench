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

/** True when an Output Pack's pack Tier differs from the Task's effective Tier. */
export function hasPackTierMismatch(effectiveTier: Tier, packTier: Tier): boolean {
  return packTier !== effectiveTier;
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

export interface TierChangeState {
  effectiveTier: Tier;
  tierRecommendation: Tier;
  tierOverride: TierOverride | null;
}

export interface TierChangeRequest {
  tier: Tier;
  justification?: string;
}

/**
 * Decides what a post-creation Tier change does to the Task. Selecting the Tier
 * Recommendation clears any Tier Override (or is a no-op when none exists);
 * another Tier requires a non-whitespace justification; re-sending the current
 * override state is a no-op.
 */
export type TierChangePlan =
  | { kind: "noop" }
  | { kind: "clear"; fromTier: Tier; toTier: Tier }
  | { kind: "set"; fromTier: Tier; toTier: Tier; tier: Tier; justification: string }
  | { kind: "invalid"; fields: Record<string, string> };

export function planTierChange(state: TierChangeState, request: TierChangeRequest): TierChangePlan {
  if (request.tier === state.tierRecommendation) {
    if (state.tierOverride === null) {
      return { kind: "noop" };
    }
    return { kind: "clear", fromTier: state.effectiveTier, toTier: state.tierRecommendation };
  }

  const validation = validateTierOverride(
    { tier: request.tier, justification: request.justification },
    state.tierRecommendation,
  );
  if (!validation.ok) {
    return { kind: "invalid", fields: validation.fields };
  }

  const override = validation.override;
  if (
    state.tierOverride !== null &&
    state.tierOverride.tier === override.tier &&
    state.tierOverride.justification === override.justification
  ) {
    return { kind: "noop" };
  }

  return {
    kind: "set",
    fromTier: state.effectiveTier,
    toTier: override.tier,
    tier: override.tier,
    justification: override.justification,
  };
}
