import { describe, expect, it } from "vitest";

import { scoreIntake, validateFactorScores } from "@/domain/scoring";
import { planTierChange, validateTierOverride } from "@/domain/tier";
import { validateChangeTier } from "@/ui/tierChange";
import {
  buildCreateTaskPayload,
  computeSizing,
  createEmptyDraft,
  validateRightSizeStep,
  type WizardDraft,
} from "@/ui/wizard/model";

function ratedDraft(overrides: Partial<WizardDraft> = {}): WizardDraft {
  return {
    ...createEmptyDraft(),
    title: "Task",
    rawRequest: "Raw Request",
    ratings: {
      blastRadius: 1,
      reversibility: 1,
      dataContractImpact: 1,
      nfrSecurityCompliance: 1,
      uncertaintyNovelty: 1,
      dependencyCoordination: 1,
      investmentStrategicImpact: 0,
    },
    ...overrides,
  };
}

describe("New Task wizard sizing delegates to domain scoring and Tier rules", () => {
  it("matches scoreIntake and validateTierOverride for valid and invalid overrides", () => {
    const draft = ratedDraft({
      overrideEnabled: true,
      overrideTier: "quick-change",
      overrideJustification: "  Reversible local change.  ",
    });
    const sizing = computeSizing(draft);
    const scoring = scoreIntake(draft.ratings as Parameters<typeof scoreIntake>[0]);
    expect(sizing.totalScore).toBe(scoring.totalScore);
    expect(sizing.tierRecommendation).toBe(scoring.tierRecommendation);
    expect(sizing.effectiveTier).toBe("quick-change");
    expect(sizing.override).toEqual(
      validateTierOverride(
        { tier: draft.overrideTier, justification: draft.overrideJustification },
        scoring.tierRecommendation,
      ).ok
        ? { tier: "quick-change", justification: "Reversible local change." }
        : null,
    );

    const invalid = ratedDraft({
      overrideEnabled: true,
      overrideTier: "standard-change",
      overrideJustification: "   ",
    });
    const invalidSizing = computeSizing(invalid);
    expect(invalidSizing.override).toBeNull();
    expect(invalidSizing.effectiveTier).toBe(invalidSizing.tierRecommendation);
    expect(validateRightSizeStep(invalid)).toEqual({
      "override.tier": "A Tier Override must select a Tier different from the Tier Recommendation.",
      "override.justification": "Enter a justification for the Tier Override.",
    });
  });

  it("uses the domain Scoring Factor validation messages for missing and invalid ratings", () => {
    const missing = ratedDraft({ ratings: { blastRadius: 1 } });
    const expected = validateFactorScores(missing.ratings);
    expect(expected.ok).toBe(false);
    if (!expected.ok) {
      expect(validateRightSizeStep(missing)).toEqual(expected.fields);
    }

    const invalid = ratedDraft({ ratings: { ...ratedDraft().ratings, blastRadius: 4 } });
    const expectedInvalid = validateFactorScores(invalid.ratings);
    expect(expectedInvalid.ok).toBe(false);
    if (!expectedInvalid.ok) {
      expect(validateRightSizeStep(invalid)).toEqual(expectedInvalid.fields);
    }
  });

  it("builds override payloads from the same validated override as the domain", () => {
    const draft = ratedDraft({
      overrideEnabled: true,
      overrideTier: "major-implementation",
      overrideJustification: "  Cross-domain scope.  ",
    });
    expect(buildCreateTaskPayload(draft).override).toEqual({
      tier: "major-implementation",
      justification: "Cross-domain scope.",
    });
    expect(
      buildCreateTaskPayload({
        ...draft,
        overrideTier: "standard-change",
      }).override,
    ).toBeUndefined();
  });
});

describe("Change tier dialog validation delegates to domain planTierChange", () => {
  const state = {
    effectiveTier: "quick-change" as const,
    tierRecommendation: "quick-change" as const,
    tierOverride: null,
  };

  it("accepts the Tier Recommendation and requires a non-whitespace justification for another Tier", () => {
    expect(validateChangeTier(state, { tier: "quick-change", justification: "" })).toEqual({});

    const invalid = validateChangeTier(state, {
      tier: "standard-change",
      justification: "  ",
    });
    expect(invalid).toEqual(
      planTierChange(state, { tier: "standard-change", justification: "  " }).kind === "invalid"
        ? { justification: "Enter a justification for the Tier Override." }
        : {},
    );
    expect(invalid).toEqual({ justification: "Enter a justification for the Tier Override." });
  });

  it("uses domain messages for an invalid Tier and accepts a justified override", () => {
    expect(validateChangeTier(state, { tier: "enterprise", justification: "Scope." })).toEqual({
      tier: "Select a valid Tier for the Tier Override.",
    });
    expect(
      validateChangeTier(state, {
        tier: "major-implementation",
        justification: "Regulated scope.",
      }),
    ).toEqual({});
  });
});
