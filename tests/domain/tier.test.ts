import { describe, expect, it } from "vitest";

import {
  TIERS,
  isTier,
  planTierChange,
  resolveEffectiveTier,
  tierLabel,
  validateTierOverride,
} from "@/domain/tier";

describe("Tier vocabulary", () => {
  it("defines the three Tiers in order with API slugs and display labels", () => {
    expect(TIERS).toEqual([
      { slug: "quick-change", label: "Quick Change" },
      { slug: "standard-change", label: "Standard Change" },
      { slug: "major-implementation", label: "Major Implementation" },
    ]);
    expect(tierLabel("quick-change")).toBe("Quick Change");
    expect(isTier("standard-change")).toBe(true);
    expect(isTier("enterprise")).toBe(false);
  });
});

describe("Tier Override validation", () => {
  it("requires a Tier different from the Tier Recommendation", () => {
    const result = validateTierOverride(
      { tier: "quick-change", justification: "Small change." },
      "quick-change",
    );
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.fields.tier).toBeTruthy();
    }
  });

  it("requires a non-empty justification after trimming whitespace", () => {
    const result = validateTierOverride(
      { tier: "standard-change", justification: "   \n\t " },
      "quick-change",
    );
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.fields.justification).toBeTruthy();
      expect(result.fields.tier).toBeUndefined();
    }
  });

  it("rejects an unknown Tier and missing justification", () => {
    const result = validateTierOverride({ tier: "huge", justification: "" }, "quick-change");
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.fields.tier).toBeTruthy();
      expect(result.fields.justification).toBeTruthy();
    }
  });

  it("accepts a different Tier with a trimmed justification", () => {
    const result = validateTierOverride(
      { tier: "major-implementation", justification: "  Regulatory deadline and multi-quarter scope.  " },
      "standard-change",
    );
    expect(result).toEqual({
      ok: true,
      override: {
        tier: "major-implementation",
        justification: "Regulatory deadline and multi-quarter scope.",
      },
    });
  });
});

describe("planning a Tier change after creation", () => {
  const override = (tier: "quick-change" | "standard-change" | "major-implementation", justification: string) => ({
    tier,
    justification,
    decidedAt: "2026-01-01T00:00:00.000Z",
  });

  it("is a no-op when the Tier Recommendation is selected and there is no Tier Override", () => {
    expect(
      planTierChange(
        { effectiveTier: "quick-change", tierRecommendation: "quick-change", tierOverride: null },
        { tier: "quick-change" },
      ),
    ).toEqual({ kind: "noop" });
  });

  it("clears an existing Tier Override when the Tier Recommendation is selected", () => {
    expect(
      planTierChange(
        {
          effectiveTier: "major-implementation",
          tierRecommendation: "standard-change",
          tierOverride: override("major-implementation", "Regulatory scope."),
        },
        { tier: "standard-change", justification: "ignored" },
      ),
    ).toEqual({ kind: "clear", fromTier: "major-implementation", toTier: "standard-change" });
  });

  it("sets a Tier Override with a trimmed justification for a different Tier", () => {
    expect(
      planTierChange(
        { effectiveTier: "standard-change", tierRecommendation: "standard-change", tierOverride: null },
        { tier: "major-implementation", justification: "  Multi-quarter regulatory scope.  " },
      ),
    ).toEqual({
      kind: "set",
      fromTier: "standard-change",
      toTier: "major-implementation",
      tier: "major-implementation",
      justification: "Multi-quarter regulatory scope.",
    });
  });

  it("rejects a missing or whitespace-only justification for a different Tier", () => {
    const state = { effectiveTier: "quick-change" as const, tierRecommendation: "quick-change" as const, tierOverride: null };
    for (const request of [
      { tier: "standard-change" as const },
      { tier: "standard-change" as const, justification: "   \n\t " },
    ]) {
      const plan = planTierChange(state, request);
      expect(plan.kind).toBe("invalid");
      if (plan.kind === "invalid") {
        expect(Object.keys(plan.fields)).toEqual(["justification"]);
        expect(plan.fields.justification).toBeTruthy();
      }
    }
  });

  it("treats re-sending the identical Tier Override state as a no-op after trimming", () => {
    expect(
      planTierChange(
        {
          effectiveTier: "major-implementation",
          tierRecommendation: "standard-change",
          tierOverride: override("major-implementation", "Regulatory scope."),
        },
        { tier: "major-implementation", justification: "  Regulatory scope.  " },
      ),
    ).toEqual({ kind: "noop" });
  });

  it("updates the justification when the same override Tier is sent with a different justification", () => {
    expect(
      planTierChange(
        {
          effectiveTier: "major-implementation",
          tierRecommendation: "standard-change",
          tierOverride: override("major-implementation", "Regulatory scope."),
        },
        { tier: "major-implementation", justification: "Additional governance needed." },
      ),
    ).toEqual({
      kind: "set",
      fromTier: "major-implementation",
      toTier: "major-implementation",
      tier: "major-implementation",
      justification: "Additional governance needed.",
    });
  });

  it("reports the current effective Tier as fromTier when switching between override Tiers", () => {
    expect(
      planTierChange(
        {
          effectiveTier: "major-implementation",
          tierRecommendation: "quick-change",
          tierOverride: override("major-implementation", "Regulatory scope."),
        },
        { tier: "standard-change", justification: "Cross-team design is enough." },
      ),
    ).toEqual({
      kind: "set",
      fromTier: "major-implementation",
      toTier: "standard-change",
      tier: "standard-change",
      justification: "Cross-team design is enough.",
    });
  });

  it("rejects an unknown Tier even though request parsing normally catches it", () => {
    const plan = planTierChange(
      { effectiveTier: "quick-change", tierRecommendation: "quick-change", tierOverride: null },
      { tier: "enterprise" as unknown as "standard-change", justification: "Scope." },
    );
    expect(plan.kind).toBe("invalid");
    if (plan.kind === "invalid") {
      expect(Object.keys(plan.fields)).toEqual(["tier"]);
    }
  });
});

describe("effective Tier", () => {
  it("is the Tier Override when present, otherwise the Tier Recommendation", () => {
    expect(resolveEffectiveTier("quick-change", null)).toBe("quick-change");
    expect(
      resolveEffectiveTier("quick-change", {
        tier: "standard-change",
        justification: "Cross-team contract.",
        decidedAt: "2026-01-01T00:00:00.000Z",
      } satisfies import("@/domain/tier").TierOverride),
    ).toBe("standard-change");
  });
});
