import { describe, expect, it } from "vitest";

import { notRequestedAiTailoring, type RevisionSummary } from "@/domain/types";
import { ApiClientError } from "@/ui/api";
import {
  baseChoices,
  describeRevisionComparisonError,
  initialComparisonPair,
  isAllChangesPair,
  isValidComparisonPair,
  targetChoices,
} from "@/ui/workspace/revisionComparisonState";

function summary(number: number): RevisionSummary {
  return {
    number,
    source: number === 1 ? "generated" : "edited",
    baseRevisionNumber: number === 1 ? null : number - 1,
    packTier: "quick-change",
    createdAt: `2026-01-0${number}T00:00:00.000Z`,
    aiTailoring: notRequestedAiTailoring(),
  };
}

describe("Revision Comparison pair selection", () => {
  it("opens previous → selected for later Revisions and Revision 1 → latest for Revision 1", () => {
    expect(initialComparisonPair(1, 1)).toBeNull();
    expect(initialComparisonPair(1, 4)).toEqual({ base: 1, target: 4 });
    expect(initialComparisonPair(2, 4)).toEqual({ base: 1, target: 2 });
    expect(initialComparisonPair(4, 4)).toEqual({ base: 3, target: 4 });
  });

  it("recognises the all-changes pair only when Revision 1 is compared with the latest Revision", () => {
    expect(isAllChangesPair({ base: 1, target: 4 }, 4)).toBe(true);
    expect(isAllChangesPair({ base: 1, target: 3 }, 4)).toBe(false);
    expect(isAllChangesPair({ base: 2, target: 4 }, 4)).toBe(false);
    expect(isAllChangesPair({ base: 1, target: 1 }, 1)).toBe(false);
  });

  it("offers only valid base and target choices, oldest first regardless of list order", () => {
    const revisions = [summary(4), summary(2), summary(1), summary(3)];
    expect(baseChoices(revisions, 4).map((revision) => revision.number)).toEqual([1, 2, 3]);
    expect(baseChoices(revisions, 1)).toEqual([]);
    expect(targetChoices(revisions, 2).map((revision) => revision.number)).toEqual([3, 4]);
    expect(targetChoices(revisions, 4)).toEqual([]);
  });

  it("rejects same-Revision and unknown-Revision pairs", () => {
    const revisions = [summary(1), summary(2), summary(3)];
    expect(isValidComparisonPair({ base: 1, target: 3 }, revisions)).toBe(true);
    expect(isValidComparisonPair({ base: 2, target: 2 }, revisions)).toBe(false);
    expect(isValidComparisonPair({ base: 3, target: 1 }, revisions)).toBe(false);
    expect(isValidComparisonPair({ base: 1, target: 9 }, revisions)).toBe(false);
  });
});

describe("Revision Comparison error mapping", () => {
  it("surfaces server messages with retry guidance", () => {
    const server = new ApiClientError(500, "INTERNAL_ERROR", "An unexpected error occurred.");
    expect(describeRevisionComparisonError(server, 2)).toEqual({
      revisionNumber: 2,
      title: "Could not load Revision 2 for comparison",
      message: "An unexpected error occurred. Try again, or choose another Revision pair.",
    });
  });

  it("surfaces an unknown Revision with retry guidance", () => {
    const missing = new ApiClientError(
      404,
      "NOT_FOUND",
      'Revision 9 was not found for Task "t1".',
    );
    expect(describeRevisionComparisonError(missing, 9)).toEqual({
      revisionNumber: 9,
      title: "Revision 9 was not found",
      message:
        'Revision 9 was not found for Task "t1". Try again, or choose another Revision pair.',
    });
  });

  it("uses retry guidance for non-API failures", () => {
    const mapped = describeRevisionComparisonError(new TypeError("Failed to fetch"), 3);
    expect(mapped.message).toMatch(/local server/i);
    expect(mapped.message).toMatch(/try again/i);
  });
});
