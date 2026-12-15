import {
  isTier,
  planTierChange,
  validateTierOverride,
  type Tier,
  type TierOverride,
} from "@/domain/tier";

export interface ChangeTierFieldErrors {
  tier?: string;
  justification?: string;
}

export interface ChangeTierState {
  effectiveTier: Tier;
  tierRecommendation: Tier;
  tierOverride: TierOverride | null;
}

/**
 * Client-side Change tier validation delegated to the domain Tier rules. The
 * dialog maps the resulting fields straight back to its inline errors.
 */
export function validateChangeTier(
  state: ChangeTierState,
  candidate: { tier: string; justification: string },
): ChangeTierFieldErrors {
  if (!isTier(candidate.tier)) {
    const validation = validateTierOverride(candidate, state.tierRecommendation);
    if (validation.ok) {
      return {};
    }
    return {
      ...(validation.fields.tier ? { tier: validation.fields.tier } : {}),
      ...(validation.fields.justification
        ? { justification: validation.fields.justification }
        : {}),
    };
  }

  const plan = planTierChange(state, {
    tier: candidate.tier,
    justification: candidate.justification,
  });
  if (plan.kind !== "invalid") {
    return {};
  }
  return {
    ...(plan.fields.tier ? { tier: plan.fields.tier } : {}),
    ...(plan.fields.justification ? { justification: plan.fields.justification } : {}),
  };
}
