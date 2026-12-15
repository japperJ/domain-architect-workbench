import { afterEach, describe, expect, it, vi } from "vitest";

import { fetchAiStatus, normalizeAiStatus } from "@/ui/aiStatus";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("shared AI status normalization", () => {
  it("reports availability only when the server exposes both the flag and a non-empty model", () => {
    expect(normalizeAiStatus({ available: true, model: "architect-1" })).toEqual({
      available: true,
      model: "architect-1",
    });
    expect(normalizeAiStatus({ available: true, model: null })).toEqual({
      available: false,
      model: null,
    });
    expect(normalizeAiStatus({ available: true, model: "" })).toEqual({
      available: false,
      model: null,
    });
    expect(normalizeAiStatus({ available: true, model: "   " })).toEqual({
      available: false,
      model: null,
    });
    expect(normalizeAiStatus({ available: false, model: "architect-1" })).toEqual({
      available: false,
      model: null,
    });
    expect(normalizeAiStatus({ available: "true", model: "architect-1" })).toEqual({
      available: false,
      model: null,
    });
    expect(normalizeAiStatus(null)).toEqual({ available: false, model: null });
    expect(normalizeAiStatus(["available"])).toEqual({ available: false, model: null });
  });

  it("fetches /api/ai/status once and normalizes the response", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ available: true, model: "architect-2" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    await expect(fetchAiStatus()).resolves.toEqual({
      available: true,
      model: "architect-2",
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0]?.[0])).toBe("/api/ai/status");
  });

  it("normalizes network and server failures to unavailable AI", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("Failed to fetch")));
    await expect(fetchAiStatus()).resolves.toEqual({ available: false, model: null });

    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ code: "INTERNAL_ERROR", message: "boom" }), {
          status: 500,
          headers: { "Content-Type": "application/json" },
        }),
      ),
    );
    await expect(fetchAiStatus()).resolves.toEqual({ available: false, model: null });
  });
});
