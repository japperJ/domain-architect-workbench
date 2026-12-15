import { expect, test } from "@playwright/test";

import { resetE2eDatabase } from "./support/database";
import { e2eRuntime } from "./support/runtime";

const QUICK_TITLE = "Add delivery-window to click-and-collect confirmation email";
const runtime = e2eRuntime();

test.beforeEach(() => {
  resetE2eDatabase();
});

/**
 * Default Playwright baseURL points at the app instance started with all AI_*
 * environment variables empty, so AI Tailoring must be unavailable there.
 */
test.describe("AI Tailoring on the no-AI app instance", () => {
  test("shows AI unavailable in the header and status, hides AI toggles and model in Regenerate, and rejects aiTailoring requests without writes", async ({
    page,
    request,
  }) => {
    const statusResponse = await request.get("/api/ai/status");
    expect(statusResponse.status()).toBe(200);
    const status = await statusResponse.json();
    expect(status).toEqual({ available: false, model: null });
    expect(Object.keys(status).sort()).toEqual(["available", "model"]);
    expect(JSON.stringify(status)).not.toContain(runtime.aiModel);
    expect(JSON.stringify(status)).not.toContain(runtime.aiApiKey);
    expect(JSON.stringify(status)).not.toContain(runtime.fakeAiBaseUrl);

    await page.goto("/");
    await expect(page.getByText("AI unavailable")).toBeVisible();
    await expect(page.locator('[aria-label^="AI available"]')).toHaveCount(0);
    await expect(page.getByText(runtime.aiModel)).toHaveCount(0);
    const html = await page.content();
    expect(html).not.toContain(runtime.aiModel);
    expect(html).not.toContain(runtime.aiApiKey);
    expect(html).not.toContain(runtime.fakeAiBaseUrl);

    await page.getByRole("button", { name: "Load example" }).click();
    await page.getByRole("menuitem", { name: new RegExp(QUICK_TITLE) }).click();
    await expect(page).toHaveURL(/\/tasks\/[0-9a-f-]+$/i);
    const taskId = new URL(page.url()).pathname.split("/").filter(Boolean).at(-1) ?? "";
    expect(taskId).toMatch(/[0-9a-f-]+/i);

    await expect(page.getByText("AI unavailable")).toBeVisible();
    await page.getByRole("button", { name: "Regenerate", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: /Regenerate Revision \d+\?/ });
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText("Not requested · Deterministic Pack");
    await expect(dialog.getByRole("checkbox")).toHaveCount(0);
    await expect(dialog).not.toContainText("Optional · Model");
    await expect(dialog).not.toContainText(runtime.aiModel);

    // A direct API request for AI Tailoring is still guarded with 409 and writes nothing.
    const before = await (await request.get(`/api/tasks/${taskId}`)).json();
    const rejected = await request.post(`/api/tasks/${taskId}/revisions`, {
      data: { aiTailoring: true },
    });
    expect(rejected.status()).toBe(409);
    expect(await rejected.json()).toEqual({
      code: "AI_UNAVAILABLE",
      message: expect.any(String),
    });
    expect(await (await request.get(`/api/tasks/${taskId}`)).json()).toEqual(before);

    // Confirming without any toggle sends aiTailoring false and performs deterministic Regeneration.
    await dialog.getByRole("button", { name: "Regenerate Revision 2" }).click();
    await expect(dialog).toHaveCount(0);
    const after = await (await request.get(`/api/tasks/${taskId}`)).json();
    expect(after.latestRevisionNumber).toBe(2);
    expect(after.latestRevision.aiTailoring).toEqual({
      requested: false,
      outcome: "not_requested",
      model: null,
      tailoredKeys: [],
      fallenBackKeys: [],
      message: null,
    });
    await expect(page.getByRole("status", { name: "AI Tailoring fallback" })).toHaveCount(0);
  });
});
