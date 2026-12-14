import { describe, expect, it } from "vitest";

import {
  TIERS,
  isTier,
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
