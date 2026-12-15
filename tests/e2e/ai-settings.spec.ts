import { expect, test, type APIRequestContext, type Page } from "@playwright/test";

import { getFakeAiRequests, resetFakeAi } from "./support/ai-control";
import { resetAiE2eDatabase, resetE2eDatabase } from "./support/database";
import { e2eRuntime } from "./support/runtime";
import {
  fallbackNotice,
  loadSeedFromMenu,
  pane,
  regenerateDialog,
  regenerateTrigger,
  taskIdFromUrl,
  taskStatus,
} from "./support/workspace";

const runtime = e2eRuntime();
const QUICK_TITLE = "Add delivery-window to click-and-collect confirmation email";
const MANUAL_KEY = "fake-manual-settings-secret";
const MANUAL_MODEL = "manual-e2e-model";
const OVERRIDE_MODEL = "settings-override-model";

async function openSettings(page: Page): Promise<void> {
  await page.goto("/");
  await page.getByRole("link", { name: "Settings" }).click();
  await expect(page).toHaveURL(/\/settings$/);
  await expect(page.getByRole("heading", { level: 1, name: "Settings" })).toBeVisible();
  await expect(page.getByRole("heading", { level: 2, name: "AI status" })).toBeVisible();
}

function statusSection(page: Page) {
  return page.getByRole("region", { name: "AI status" });
}

async function fetchJson<T>(request: APIRequestContext, path: string): Promise<T> {
  const response = await request.get(path);
  expect(response.status(), path).toBe(200);
  return (await response.json()) as T;
}

test.describe("AI settings with OpenCode on the no-AI app instance", () => {
  test.use({ baseURL: runtime.noAiBaseUrl });

  test.beforeEach(async () => {
    resetE2eDatabase();
    await resetFakeAi();
  });

  test("saves an OpenCode model from the header Settings page, uses the CLI credential and session header for AI Tailoring, and clears back to unavailable", async ({
    page,
    request,
  }) => {
    test.setTimeout(120_000);
    await openSettings(page);
    await expect(statusSection(page)).toContainText("Not configured");
    await expect(page.getByText("AI unavailable")).toBeVisible();

    // Choose OpenCode and save a model while the fake CLI supplies the credential.
    await page.getByRole("radio", { name: /OpenCode \(local login\)/ }).check();
    await expect(
      page.getByRole("definition").filter({ hasText: "Connected · OpenCode Go" }),
    ).toBeVisible();
    await expect(page.getByText(/Model suggestions from the local CLI/)).toBeVisible();
    const modelInput = page.getByLabel("Model", { exact: true });
    await expect(modelInput).toBeVisible();
    await modelInput.fill(runtime.opencodeModel);
    await page.getByRole("button", { name: "Save settings" }).click();
    await expect(page.getByRole("status").filter({ hasText: "AI settings saved." })).toBeVisible();
    await expect(statusSection(page)).toContainText("Saved settings");
    await expect(statusSection(page)).toContainText("OpenCode (local login)");
    await expect(statusSection(page)).toContainText(runtime.opencodeModel);
    await expect(
      page.locator(`header [aria-label="AI available: ${runtime.opencodeModel}"]`),
    ).toBeVisible();
    await expect(page.locator('input[type="password"]')).toHaveCount(0);

    const status = await fetchJson<{ available: boolean; model: string | null }>(
      request,
      "/api/ai/status",
    );
    expect(status).toEqual({ available: true, model: runtime.opencodeModel });
    const settings = await fetchJson<Record<string, unknown>>(request, "/api/ai/settings");
    expect(settings).toMatchObject({
      provider: "opencode",
      source: "settings",
      available: true,
      model: runtime.opencodeModel,
      baseUrl: null,
      hasApiKey: false,
      savedOverridesEnv: true,
      opencode: { cliAvailable: true, connected: true, label: "OpenCode Go" },
    });
    expect(JSON.stringify(settings)).not.toContain(runtime.opencodeKey);
    expect(JSON.stringify(status)).not.toContain(runtime.opencodeKey);

    // Use the saved OpenCode settings for a real AI-tailored Regeneration.
    await loadSeedFromMenu(page, QUICK_TITLE);
    const taskId = taskIdFromUrl(page);
    await regenerateTrigger(page).click();
    const dialog = regenerateDialog(page);
    await expect(dialog).toBeVisible();
    const checkbox = dialog.getByRole("checkbox", { name: /AI Tailoring/i });
    await expect(checkbox).toBeVisible();
    await expect(dialog).toContainText(runtime.opencodeModel);
    await checkbox.check();
    await dialog.getByRole("button", { name: "Regenerate Revision 2" }).click();
    await expect(dialog).toHaveCount(0);
    await expect(fallbackNotice(page)).toHaveCount(0);
    await expect(taskStatus(page)).toContainText("Revision 2 · Regenerated");
    await expect(pane(page)).toContainText("AI-tailored narrative for task-brief");

    const detail = await fetchJson<{
      latestRevision: { aiTailoring: { outcome: string; model: string | null } };
    }>(request, `/api/tasks/${taskId}`);
    expect(detail.latestRevision.aiTailoring).toMatchObject({
      outcome: "applied",
      model: runtime.opencodeModel,
    });
    const providerRequests = await getFakeAiRequests();
    expect(providerRequests).toHaveLength(8);
    const sessionIds = new Set<string>();
    for (const providerRequest of providerRequests) {
      expect(providerRequest.headers.authorization).toBe(`Bearer ${runtime.opencodeKey}`);
      expect(providerRequest.body.model).toBe(runtime.opencodeModel);
      const session = providerRequest.headers["x-opencode-session"];
      expect(typeof session).toBe("string");
      sessionIds.add(String(session));
    }
    expect(sessionIds.size).toBe(1);
    expect([...sessionIds][0]).toMatch(/^ses_[0-9a-f-]{36}$/);

    // Reopen Settings: the saved model is shown, but the credential never is.
    await openSettings(page);
    await expect(page.getByRole("radio", { name: /OpenCode \(local login\)/ })).toBeChecked();
    await expect(page.getByLabel("Model", { exact: true })).toHaveValue(runtime.opencodeModel);
    await expect(statusSection(page)).toContainText("Saved settings");
    const settingsHtml = await page.content();
    expect(settingsHtml).not.toContain(runtime.opencodeKey);
    expect(settingsHtml).not.toContain(runtime.aiApiKey);

    // Clear saved settings: AI is unavailable again on the env-empty instance.
    await page.getByRole("button", { name: "Clear saved settings" }).click();
    await expect(
      page.getByRole("status").filter({ hasText: "AI is unavailable until a provider is configured." }),
    ).toBeVisible();
    await expect(
      page.locator('header [aria-label="AI unavailable"]'),
    ).toBeVisible();
    await expect(statusSection(page)).toContainText("Not configured");
    expect(
      await fetchJson<{ available: boolean; model: string | null }>(request, "/api/ai/status"),
    ).toEqual({ available: false, model: null });
    expect(await fetchJson<Record<string, unknown>>(request, "/api/ai/settings")).toMatchObject({
      provider: null,
      source: "none",
      available: false,
      model: null,
      savedOverridesEnv: false,
    });
    await expect(page.getByRole("button", { name: "Clear saved settings" })).toBeDisabled();
  });
});

test.describe("AI settings with a manual provider on the no-AI app instance", () => {
  test.use({ baseURL: runtime.noAiBaseUrl });

  test.beforeEach(async () => {
    resetE2eDatabase();
    await resetFakeAi();
  });

  test("validates manual fields, masks a saved key, keeps it on a blank edit, and uses it for AI Tailoring", async ({
    page,
    request,
  }) => {
    test.setTimeout(120_000);
    await openSettings(page);
    await expect(page.getByRole("radio", { name: /OpenAI-compatible endpoint/ })).toBeChecked();

    // Inline validation from the server, with no orphaned success notices.
    await page.getByRole("button", { name: "Save settings" }).click();
    await expect(page.getByText("Base URL is required.")).toBeVisible();
    await expect(page.getByText("Model is required.")).toBeVisible();
    await expect(page.getByText("API key is required.")).toBeVisible();
    await expect(
      page.getByRole("alert").filter({ hasText: "The AI settings contain invalid or missing fields." }),
    ).toBeVisible();

    await page.getByLabel("Base URL", { exact: true }).fill("not a url");
    await page.getByLabel("Model", { exact: true }).fill(MANUAL_MODEL);
    await page.getByLabel("API key", { exact: true }).fill(MANUAL_KEY);
    await page.getByRole("button", { name: "Save settings" }).click();
    await expect(page.getByText("Base URL must start with http:// or https://.")).toBeVisible();

    await page.getByLabel("Base URL", { exact: true }).fill(`${runtime.fakeAiBaseUrl}/v1///`);
    await page.getByRole("button", { name: "Save settings" }).click();
    await expect(page.getByRole("status").filter({ hasText: "AI settings saved." })).toBeVisible();
    await expect(statusSection(page)).toContainText("Saved settings");
    await expect(statusSection(page)).toContainText("OpenAI-compatible endpoint");
    await expect(statusSection(page)).toContainText(MANUAL_MODEL);
    await expect(
      page.locator(`header [aria-label="AI available: ${MANUAL_MODEL}"]`),
    ).toBeVisible();

    const settings = await fetchJson<Record<string, unknown>>(request, "/api/ai/settings");
    expect(settings).toMatchObject({
      provider: "openai-compatible",
      source: "settings",
      available: true,
      model: MANUAL_MODEL,
      baseUrl: `${runtime.fakeAiBaseUrl}/v1`,
      hasApiKey: true,
      savedOverridesEnv: true,
    });
    expect(JSON.stringify(settings)).not.toContain(MANUAL_KEY);
    const apiKeyInput = page.getByLabel("API key", { exact: true });
    await expect(apiKeyInput).toHaveAttribute("type", "password");
    await expect(apiKeyInput).toHaveValue("");
    await expect(apiKeyInput).toHaveAttribute("placeholder", "Leave blank to keep the saved key");
    await expect(page.getByText("A key is saved for this endpoint.", { exact: true })).toBeVisible();
    expect(await page.content()).not.toContain(MANUAL_KEY);

    // The key stays masked after a reload and is kept when only the model changes.
    await page.reload();
    await expect(page.getByRole("heading", { level: 1, name: "Settings" })).toBeVisible();
    await expect(page.getByLabel("API key", { exact: true })).toHaveValue("");
    await expect(page.getByText("A key is saved for this endpoint.", { exact: true })).toBeVisible();
    expect(await page.content()).not.toContain(MANUAL_KEY);
    await page.getByLabel("Model", { exact: true }).fill(`${MANUAL_MODEL}-2`);
    await page.getByRole("button", { name: "Save settings" }).click();
    await expect(page.getByRole("status").filter({ hasText: "AI settings saved." })).toBeVisible();
    await expect(
      page.locator(`header [aria-label="AI available: ${MANUAL_MODEL}-2"]`),
    ).toBeVisible();

    await loadSeedFromMenu(page, QUICK_TITLE);
    const taskId = taskIdFromUrl(page);
    await regenerateTrigger(page).click();
    const dialog = regenerateDialog(page);
    await expect(dialog).toContainText(`${MANUAL_MODEL}-2`);
    await dialog.getByRole("checkbox", { name: /AI Tailoring/i }).check();
    await dialog.getByRole("button", { name: "Regenerate Revision 2" }).click();
    await expect(dialog).toHaveCount(0);
    const detail = await fetchJson<{
      latestRevision: { aiTailoring: { outcome: string; model: string | null } };
    }>(request, `/api/tasks/${taskId}`);
    expect(detail.latestRevision.aiTailoring).toMatchObject({
      outcome: "applied",
      model: `${MANUAL_MODEL}-2`,
    });
    const providerRequests = await getFakeAiRequests();
    expect(providerRequests).toHaveLength(8);
    for (const providerRequest of providerRequests) {
      expect(providerRequest.headers.authorization).toBe(`Bearer ${MANUAL_KEY}`);
      expect(providerRequest.headers["x-opencode-session"]).toBeUndefined();
      expect(providerRequest.body.model).toBe(`${MANUAL_MODEL}-2`);
    }

    // Clear saved settings and return to unavailable on this env-empty instance.
    await openSettings(page);
    await page.getByRole("button", { name: "Clear saved settings" }).click();
    await expect(
      page.locator('header [aria-label="AI unavailable"]'),
    ).toBeVisible();
    expect(await fetchJson<Record<string, unknown>>(request, "/api/ai/settings")).toMatchObject({
      source: "none",
      provider: null,
      savedOverridesEnv: false,
    });
    expect(await page.content()).not.toContain(MANUAL_KEY);
  });
});

test.describe("AI settings precedence over environment on the AI app instance", () => {
  test.use({ baseURL: runtime.aiBaseUrl });

  test.beforeEach(async () => {
    resetAiE2eDatabase();
    await resetFakeAi();
  });

  test("shows the environment fallback, lets saved settings override it without a restart, and falls back after clearing", async ({
    page,
    request,
  }) => {
    await openSettings(page);
    await expect(statusSection(page)).toContainText("Environment");
    await expect(statusSection(page)).toContainText(runtime.aiModel);
    await expect(page.getByText("Set", { exact: true })).toHaveCount(3);
    await expect(page.getByText("CLI not found")).toBeVisible();
    await expect(
      page.locator(`header [aria-label="AI available: ${runtime.aiModel}"]`),
    ).toBeVisible();

    await page.getByRole("radio", { name: /OpenAI-compatible endpoint/ }).check();
    await page.getByLabel("Base URL", { exact: true }).fill(`${runtime.fakeAiBaseUrl}/v1`);
    await page.getByLabel("Model", { exact: true }).fill(OVERRIDE_MODEL);
    await page.getByLabel("API key", { exact: true }).fill("fake-override-secret");
    await page.getByRole("button", { name: "Save settings" }).click();
    await expect(page.getByRole("status").filter({ hasText: "AI settings saved." })).toBeVisible();
    await expect(statusSection(page)).toContainText("Saved settings");
    await expect(statusSection(page)).toContainText(OVERRIDE_MODEL);
    await expect(
      page.locator(`header [aria-label="AI available: ${OVERRIDE_MODEL}"]`),
    ).toBeVisible();
    expect(await fetchJson<{ available: boolean; model: string | null }>(request, "/api/ai/status")).toEqual({
      available: true,
      model: OVERRIDE_MODEL,
    });
    expect(await page.content()).not.toContain("fake-override-secret");

    await page.getByRole("button", { name: "Clear saved settings" }).click();
    await expect(page.getByRole("status").filter({ hasText: "environment fallback" })).toBeVisible();
    await expect(statusSection(page)).toContainText("Environment");
    await expect(statusSection(page)).toContainText(runtime.aiModel);
    await expect(
      page.locator(`header [aria-label="AI available: ${runtime.aiModel}"]`),
    ).toBeVisible();
    expect(await fetchJson<{ available: boolean; model: string | null }>(request, "/api/ai/status")).toEqual({
      available: true,
      model: runtime.aiModel,
    });
  });
});
