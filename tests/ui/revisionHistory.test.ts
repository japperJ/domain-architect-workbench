import { describe, expect, it } from "vitest";

import { ApiClientError } from "@/ui/api";
import { auditEventDetails } from "@/ui/audit";
import {
  aiOutcomeLabel,
  isAiFallbackOutcome,
  isAiOutcome,
  isRevisionSource,
  revisionSourceLabel,
} from "@/ui/format";
import { mapRestoreError } from "@/ui/RestoreRevisionDialog";

describe("Revision display labels", () => {
  it("labels every Revision source consistently and guards unknown source details", () => {
    expect(revisionSourceLabel("generated")).toBe("Generated");
    expect(revisionSourceLabel("regenerated")).toBe("Regenerated");
    expect(revisionSourceLabel("edited")).toBe("Edited");
    expect(revisionSourceLabel("restored")).toBe("Restored");
    expect(isRevisionSource("edited")).toBe(true);
    expect(isRevisionSource("unexpected")).toBe(false);
    expect(isRevisionSource(42)).toBe(false);
  });

  it("labels every AI Tailoring outcome from the shared label map and guards unknown details", () => {
    expect(aiOutcomeLabel("not_requested")).toBe("Not requested");
    expect(aiOutcomeLabel("applied")).toBe("Applied");
    expect(aiOutcomeLabel("partial_fallback")).toBe("Partially tailored with Fallback");
    expect(aiOutcomeLabel("fallback")).toBe("Fallback to Deterministic Pack");
    expect(isAiOutcome("partial_fallback")).toBe(true);
    expect(isAiOutcome("unexpected")).toBe(false);
    expect(isAiOutcome(null)).toBe(false);

    // Audit Trail details reuse the same labels and keep unknown values readable.
    const known = auditEventDetails({
      id: 1,
      taskId: "t1",
      type: "pack_generated",
      timestamp: "2026-01-01T00:00:00.000Z",
      revisionNumber: 2,
      details: {
        revisionNumber: 2,
        packTier: "quick-change",
        source: "regenerated",
        aiOutcome: "partial_fallback",
      },
    });
    expect(known).toEqual([
      { text: "Revision 2 · Pack Tier: Quick Change · Source: Regenerated" },
      { label: "AI Tailoring", text: "Partially tailored with Fallback" },
    ]);
    const unknown = auditEventDetails({
      id: 2,
      taskId: "t1",
      type: "pack_generated",
      timestamp: "2026-01-01T00:00:00.000Z",
      revisionNumber: 3,
      details: {
        revisionNumber: 3,
        source: "unexpected-source",
        aiOutcome: "unexpected-outcome",
      },
    });
    expect(unknown).toEqual([
      { text: "Revision 3 · Source: unexpected-source" },
      { label: "AI Tailoring", text: "unexpected-outcome" },
    ]);
  });

  it("shows the persistent fallback notice only for partial_fallback and fallback outcomes", () => {
    expect(isAiFallbackOutcome("partial_fallback")).toBe(true);
    expect(isAiFallbackOutcome("fallback")).toBe(true);
    expect(isAiFallbackOutcome("applied")).toBe(false);
    expect(isAiFallbackOutcome("not_requested")).toBe(false);
  });
});

describe("Restore error mapping", () => {
  it("surfaces the server's stable error message for rejected Restores", () => {
    const conflict = new ApiClientError(
      409,
      "REVISION_IS_CURRENT",
      "The latest Revision cannot be restored.",
    );
    expect(mapRestoreError(conflict, 2)).toBe("The latest Revision cannot be restored.");

    const missing = new ApiClientError(404, "NOT_FOUND", 'Revision 9 was not found for Task "t1".');
    expect(mapRestoreError(missing, 9)).toBe('Revision 9 was not found for Task "t1".');

    const server = new ApiClientError(500, "INTERNAL_ERROR", "An unexpected error occurred.");
    expect(mapRestoreError(server, 1)).toBe("An unexpected error occurred.");
  });

  it("uses retry guidance for non-API failures", () => {
    const message = mapRestoreError(new TypeError("Failed to fetch"), 3);
    expect(message).toMatch(/Could not restore Revision 3/i);
    expect(message).toMatch(/try again/i);
  });
});
