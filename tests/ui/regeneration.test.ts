import { describe, expect, it } from "vitest";

import { ApiClientError } from "@/ui/api";
import { mapRegenerateError } from "@/ui/RegenerateDialog";

describe("Regeneration error mapping", () => {
  it("surfaces the server's stable error message for rejected Regenerations", () => {
    const unavailable = new ApiClientError(
      409,
      "AI_UNAVAILABLE",
      "AI Tailoring is not available because the AI Provider is not configured.",
    );
    expect(mapRegenerateError(unavailable, 2)).toBe(
      "AI Tailoring is not available because the AI Provider is not configured.",
    );

    const missing = new ApiClientError(404, "NOT_FOUND", 'Task "t1" was not found.');
    expect(mapRegenerateError(missing, 2)).toBe('Task "t1" was not found.');

    const server = new ApiClientError(500, "INTERNAL_ERROR", "An unexpected error occurred.");
    expect(mapRegenerateError(server, 2)).toBe("An unexpected error occurred.");
  });

  it("uses retry guidance for non-API failures", () => {
    const message = mapRegenerateError(new TypeError("Failed to fetch"), 3);
    expect(message).toMatch(/Could not regenerate the Output Pack as Revision 3/i);
    expect(message).toMatch(/try again/i);
  });
});
