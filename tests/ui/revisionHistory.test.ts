import { describe, expect, it } from "vitest";

import { ApiClientError } from "@/ui/api";
import { aiOutcomeLabel, isAiFallbackOutcome, revisionSourceLabel } from "@/ui/format";
import { mapRestoreError } from "@/ui/RestoreRevisionDialog";

describe("Revision display labels", () => {
  it("labels every Revision source consistently", () => {
    expect(revisionSourceLabel("generated")).toBe("Generated");
    expect(revisionSourceLabel("regenerated")).toBe("Regenerated");
    expect(revisionSourceLabel("edited")).toBe("Edited");
    expect(revisionSourceLabel("restored")).toBe("Restored");
  });

  it("labels every AI Tailoring outcome and keeps unknown outcomes readable", () => {
    expect(aiOutcomeLabel("not_requested")).toBe("Not requested");
    expect(aiOutcomeLabel("applied")).toBe("Applied");
    expect(aiOutcomeLabel("partial_fallback")).toBe("Partially tailored with Fallback");
    expect(aiOutcomeLabel("fallback")).toBe("Fallback to Deterministic Pack");
    expect(aiOutcomeLabel("unexpected")).toBe("unexpected");
  });

  it("shows the persistent fallback notice only for partial_fallback and fallback outcomes", () => {
    expect(isAiFallbackOutcome("partial_fallback")).toBe(true);
    expect(isAiFallbackOutcome("fallback")).toBe(true);
    expect(isAiFallbackOutcome("applied")).toBe(false);
    expect(isAiFallbackOutcome("not_requested")).toBe(false);
    expect(isAiFallbackOutcome("unexpected")).toBe(false);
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
