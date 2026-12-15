import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { expect, test, type Browser, type BrowserContext, type Page } from "@playwright/test";

import { startDedicatedApp, type DedicatedApp } from "./support/dedicated-app";

const TASK_TITLE = "Restart-persistent delivery window Task";
const SAVED_BRIEF = [
  "# Persisted Brief",
  "",
  "Edited before the restart and expected to survive it intact.",
  "",
  "- [x] Durable content",
  "- [ ] Follow-up after restart",
].join("\n");

const FACTOR_RATINGS: ReadonlyArray<readonly [string, number]> = [
  ["blastRadius", 0],
  ["reversibility", 0],
  ["dataContractImpact", 1],
  ["nfrSecurityCompliance", 0],
  ["uncertaintyNovelty", 0],
  ["dependencyCoordination", 1],
  ["investmentStrategicImpact", 0],
];

async function createTaskThroughUi(page: Page): Promise<void> {
  await page.getByRole("link", { name: "New Task" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "New Task" })).toBeVisible();
  await page.getByLabel("Title", { exact: true }).fill(TASK_TITLE);
  await page
    .getByLabel("Raw Request", { exact: true })
    .fill("Add the delivery window to click-and-collect confirmation emails.");
  await page.getByLabel("Requester", { exact: true }).fill("Retail Operations");
  await page.getByLabel("Add a system or team").fill("Checkout API");
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await page.getByRole("button", { name: "Continue to Right-size" }).click();
  await expect(page.getByRole("heading", { level: 2, name: "Right-size" })).toBeFocused();
  for (const [key, rating] of FACTOR_RATINGS) {
    const radio = page.locator(`input[name="${key}"]`).nth(rating);
    await radio.scrollIntoViewIfNeeded();
    await radio.check({ force: true });
  }
  const summary = page.getByRole("region", { name: "Right-sizing summary" });
  await expect(summary).toContainText("2 / 21");
  await expect(summary).toContainText("Tier Recommendation: Quick Change");
  await page.getByRole("button", { name: "Continue to Review" }).click();
  await expect(page.getByRole("heading", { level: 2, name: "Review & generate" })).toBeFocused();
  await expect(page.getByRole("region", { name: "Artifact Catalog preview" })).toContainText(
    "8 Artifacts",
  );
  await page.getByRole("button", { name: "Create Task" }).click();
  await expect(page).toHaveURL(/\/tasks\/[0-9a-f-]+$/i);
  await expect(page.getByRole("heading", { level: 1, name: TASK_TITLE })).toBeVisible();
}

function taskIdFromUrl(page: Page): string {
  const id = new URL(page.url()).pathname.split("/").filter(Boolean).at(-1);
  if (!id) {
    throw new Error(`Could not read the Task id from ${page.url()}`);
  }
  return id;
}

async function fetchJson<T>(context: BrowserContext, url: string): Promise<T> {
  const response = await context.request.get(url);
  expect(response.status(), url).toBe(200);
  return (await response.json()) as T;
}

test.describe("Persistence across an app restart", () => {
  test("Task, Revisions with Artifacts, AI Tailoring metadata, and Audit Trail survive stopping and restarting the server against the same SQLite file", async ({
    browser,
  }: {
    browser: Browser;
  }) => {
    test.setTimeout(120_000);
    const directory = mkdtempSync(join(tmpdir(), "daw-persistence-"));
    const databasePath = join(directory, "workbench.sqlite");
    const logDirectory = join(directory, "logs");
    mkdirSync(logDirectory, { recursive: true });

    let firstApp: DedicatedApp | null = null;
    let secondApp: DedicatedApp | null = null;
    let context: BrowserContext | null = null;

    try {
      firstApp = await startDedicatedApp({ name: "first", databasePath, logDirectory });
      context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
      const page = await context.newPage();

      // 1. Create a Task through the full wizard on the dedicated server.
      await page.goto(`${firstApp.url}/`);
      await expect(page.getByRole("heading", { level: 1, name: "Tasks" })).toBeVisible();
      await createTaskThroughUi(page);
      const taskId = taskIdFromUrl(page);
      const status = page.getByRole("group", { name: "Task status" });
      await expect(status).toContainText("Quick Change");
      await expect(status).toContainText("Revision 1 · Generated");

      // 2. Edit the Task Brief through the UI so Revision 2 holds distinct, durable content.
      const pane = page.getByRole("region", { name: /^Artifact: / });
      await pane.getByRole("button", { name: "Edit", exact: true }).click();
      const textarea = pane.getByLabel("Markdown");
      await expect(textarea).toBeFocused();
      await textarea.fill(SAVED_BRIEF);
      await pane.getByRole("button", { name: "Save changes" }).click();
      await expect(page.getByText("Revision 2 · Edited").first()).toBeVisible();
      await expect(page.getByRole("note").filter({ hasText: "Artifact saved as Revision 2" })).toBeVisible();

      // 3. Override the Tier after creation (no Revision) and Regenerate for the new pack Tier (Revision 3).
      await page.getByRole("tab", { name: "Overview" }).click();
      await page.getByRole("button", { name: "Change tier" }).click();
      const tierDialog = page.getByRole("dialog", { name: "Change tier" });
      await expect(tierDialog).toBeVisible();
      await tierDialog.getByLabel("Tier", { exact: true }).selectOption("standard-change");
      await tierDialog
        .getByLabel("Justification", { exact: true })
        .fill("Persisting a Tier Override across the restart.");
      await tierDialog.getByRole("button", { name: "Save tier" }).click();
      await expect(tierDialog).toHaveCount(0);
      await expect(page.getByRole("status", { name: "Output Pack Tier mismatch" })).toBeVisible();
      await expect(status).toContainText("Standard Change");
      await expect(status).toContainText("Tier Override");
      await expect(status).toContainText("Revision 2 · Edited");

      await page.getByRole("button", { name: "Regenerate", exact: true }).click();
      const regenerateDialog = page.getByRole("dialog", { name: /Regenerate Revision 3/ });
      await expect(regenerateDialog).toBeVisible();
      await regenerateDialog.getByRole("button", { name: "Regenerate Revision 3" }).click();
      await expect(regenerateDialog).toHaveCount(0);
      await expect(status).toContainText("Revision 3 · Regenerated");
      await expect(status).toContainText("Pack Tier: Standard Change");
      await expect(page.getByRole("status", { name: "Output Pack Tier mismatch" })).toHaveCount(0);
      await page.getByRole("tab", { name: "Output Pack" }).click();
      const navigator = page.getByRole("navigation", { name: "Artifact navigator" });
      await expect(navigator.getByRole("button")).toHaveCount(17);
      await navigator.getByRole("button", { name: /As-Is \/ To-Be View/ }).click();
      await expect(
        pane.getByRole("heading", { level: 1, name: "As-Is / To-Be View" }),
      ).toBeVisible();
      // The Standard Change pack's two Mermaid diagrams render in the regenerated Revision 3.
      const diagrams = pane.locator("[data-mermaid-diagram]");
      await expect(diagrams).toHaveCount(2);
      for (let index = 0; index < 2; index += 1) {
        await expect(diagrams.nth(index)).toHaveAttribute("data-mermaid-status", "ready", {
          timeout: 20_000,
        });
      }

      // 4. Capture every persisted fact before stopping the app.
      const before = await fetchJson<Record<string, unknown>>(
        context,
        `${firstApp.url}/api/tasks/${taskId}`,
      );
      const beforeList = await fetchJson<unknown[]>(context, `${firstApp.url}/api/tasks`);
      const beforeRevision1 = await fetchJson<Record<string, unknown>>(
        context,
        `${firstApp.url}/api/tasks/${taskId}/revisions/1`,
      );
      const beforeRevision2 = await fetchJson<Record<string, unknown>>(
        context,
        `${firstApp.url}/api/tasks/${taskId}/revisions/2`,
      );
      const beforeRevision3 = await fetchJson<Record<string, unknown>>(
        context,
        `${firstApp.url}/api/tasks/${taskId}/revisions/3`,
      );

      type Artifact = { key: string; markdown: string };
      type RevisionSnapshot = {
        number: number;
        source: string;
        packTier: string;
        artifacts: Artifact[];
        aiTailoring: {
          requested: boolean;
          outcome: string;
          model: string | null;
          tailoredKeys: string[];
          fallenBackKeys: string[];
          message: string | null;
        };
      };
      type TaskSnapshot = {
        id: string;
        title: string;
        effectiveTier: string;
        latestRevisionNumber: number;
        packTierMismatch: boolean;
        tierOverride: { tier: string; justification: string } | null;
        latestRevision: RevisionSnapshot;
        revisions: Array<{ number: number; source: string; aiTailoring: RevisionSnapshot["aiTailoring"] }>;
        auditTrail: Array<{ type: string }>;
      };
      const snapshot = before as unknown as TaskSnapshot;
      expect(snapshot.id).toBe(taskId);
      expect(snapshot.title).toBe(TASK_TITLE);
      expect(snapshot.effectiveTier).toBe("standard-change");
      expect(snapshot.tierOverride).toMatchObject({
        tier: "standard-change",
        justification: "Persisting a Tier Override across the restart.",
      });
      expect(snapshot.latestRevisionNumber).toBe(3);
      expect(snapshot.packTierMismatch).toBe(false);
      expect(snapshot.revisions.map((revision) => [revision.number, revision.source])).toEqual([
        [3, "regenerated"],
        [2, "edited"],
        [1, "generated"],
      ]);
      expect(snapshot.auditTrail.map((event) => event.type)).toEqual([
        "task_created",
        "pack_generated",
        "artifact_edited",
        "tier_overridden",
        "pack_generated",
      ]);

      // AI Tailoring metadata: not requested on every Revision (deterministic instance).
      const deterministicMetadata = {
        requested: false,
        outcome: "not_requested",
        model: null,
        tailoredKeys: [],
        fallenBackKeys: [],
        message: null,
      };
      expect(snapshot.latestRevision.aiTailoring).toEqual(deterministicMetadata);
      for (const revision of snapshot.revisions) {
        expect(revision.aiTailoring).toEqual(deterministicMetadata);
      }

      // Artifacts: 8 in Revisions 1 and 2, 17 in the regenerated Revision 3.
      const revision1 = beforeRevision1 as unknown as RevisionSnapshot;
      const revision2 = beforeRevision2 as unknown as RevisionSnapshot;
      const revision3 = beforeRevision3 as unknown as RevisionSnapshot;
      expect(revision1.artifacts).toHaveLength(8);
      expect(revision2.artifacts).toHaveLength(8);
      expect(revision3.artifacts).toHaveLength(17);
      const brief1 = revision1.artifacts.find((artifact) => artifact.key === "task-brief")!;
      const brief2 = revision2.artifacts.find((artifact) => artifact.key === "task-brief")!;
      const brief3 = revision3.artifacts.find((artifact) => artifact.key === "task-brief")!;
      expect(brief2.markdown).toBe(SAVED_BRIEF);
      expect(brief1.markdown).not.toBe(SAVED_BRIEF);
      expect(brief3.markdown).toBe(brief1.markdown);
      // The other Artifacts in the edited Revision 2 are carried over unchanged from Revision 1.
      for (const artifact of revision1.artifacts.filter((entry) => entry.key !== "task-brief")) {
        expect(
          revision2.artifacts.find((entry) => entry.key === artifact.key)!.markdown,
        ).toBe(artifact.markdown);
      }

      // 5. Stop the app process completely and close the browser context.
      const firstUrl = firstApp.url;
      await context.close();
      context = null;
      await firstApp.stop();
      firstApp = null;
      // The stopped server no longer answers on its old port.
      await expect
        .poll(async () => {
          try {
            await fetch(`${firstUrl}/api/ai/status`, { signal: AbortSignal.timeout(300) });
            return "reachable";
          } catch {
            return "closed";
          }
        })
        .toBe("closed");

      // 6. Start a brand-new app process against the SAME SQLite file on a new port.
      secondApp = await startDedicatedApp({ name: "restarted", databasePath, logDirectory });
      context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
      const page2 = await context.newPage();
      const pageErrors: string[] = [];
      page2.on("pageerror", (error) => pageErrors.push(error.message));

      // Dashboard lists the Task with its effective Tier, Override, and latest Revision.
      await page2.goto(`${secondApp.url}/`);
      await expect(page2.getByRole("heading", { level: 1, name: "Tasks" })).toBeVisible();
      const taskRow = page2.getByRole("link", { name: new RegExp(TASK_TITLE) });
      await expect(taskRow).toBeVisible();
      await expect(taskRow).toContainText("Standard Change");
      await expect(taskRow).toContainText("Tier Override");
      await expect(taskRow).toContainText("Revision 3");

      // The workspace renders the intact Task, Tier Override, and Revision 3 Output Pack.
      await taskRow.click();
      await expect(page2).toHaveURL(new RegExp(`/tasks/${taskId}$`));
      await expect(page2.getByRole("heading", { level: 1, name: TASK_TITLE })).toBeVisible();
      const status2 = page2.getByRole("group", { name: "Task status" });
      await expect(status2).toContainText("Standard Change");
      await expect(status2).toContainText("Tier Override");
      await expect(status2).toContainText("Revision 3 · Regenerated");
      await expect(status2).toContainText("Pack Tier: Standard Change");
      await expect(page2.getByRole("status", { name: "Output Pack Tier mismatch" })).toHaveCount(0);
      await expect(page2.getByRole("navigation", { name: "Artifact navigator" }).getByRole("button")).toHaveCount(17);
      const pane2 = page2.getByRole("region", { name: /^Artifact: / });
      await expect(pane2.getByRole("heading", { level: 1, name: "Task Brief" })).toBeVisible();
      await expect(
        pane2.getByText("Add the delivery window to click-and-collect confirmation emails.", {
          exact: false,
        }),
      ).toBeVisible();

      // Revisions list shows all three Revisions newest first; the edited Revision 2 content is intact read-only.
      await page2.getByRole("tab", { name: "Revisions" }).click();
      const revisionItems = page2.locator('ol[aria-label="Revision history"] > li');
      await expect(revisionItems).toHaveCount(3);
      await expect(revisionItems.nth(0)).toContainText("Revision 3");
      await expect(revisionItems.nth(0)).toContainText("Regenerated");
      await expect(revisionItems.nth(0)).toContainText("Standard Change");
      await expect(revisionItems.nth(0)).toContainText("Not requested");
      await expect(revisionItems.nth(1)).toContainText("Revision 2");
      await expect(revisionItems.nth(1)).toContainText("Edited");
      await expect(revisionItems.nth(1)).toContainText("Base Revision");
      await expect(revisionItems.nth(1)).toContainText("Revision 1");
      await expect(revisionItems.nth(2)).toContainText("Revision 1");
      await expect(revisionItems.nth(2)).toContainText("Generated");

      await page2.getByRole("button", { name: "View Revision 2" }).click();
      const readOnlyBanner = page2.getByRole("region", { name: "Read-only Revision" });
      await expect(readOnlyBanner).toContainText("Read-only · Viewing Revision 2");
      await expect(pane2.getByRole("heading", { level: 1, name: "Persisted Brief" })).toBeVisible();
      await expect(pane2.getByText("Edited before the restart and expected to survive it intact.")).toBeVisible();
      await expect(pane2.getByRole("checkbox").first()).toBeChecked();

      // Audit Trail is intact in the Overview.
      await page2.getByRole("tab", { name: "Overview" }).click();
      const auditItems = page2
        .getByRole("region", { name: "Audit Trail" })
        .getByRole("listitem");
      await expect(auditItems).toHaveCount(5);
      await expect(auditItems.nth(0)).toContainText("task_created");
      await expect(auditItems.nth(1)).toContainText("pack_generated");
      await expect(auditItems.nth(2)).toContainText("artifact_edited");
      await expect(auditItems.nth(3)).toContainText("tier_overridden");
      await expect(auditItems.nth(4)).toContainText("pack_generated");

      // 7. API responses are byte-for-byte equivalent to the pre-restart snapshot:
      // Task, Intake, scoring, all Revisions with their Artifacts, AI metadata, and Audit Trail.
      const after = await fetchJson<Record<string, unknown>>(
        context,
        `${secondApp.url}/api/tasks/${taskId}`,
      );
      const afterList = await fetchJson<unknown[]>(context, `${secondApp.url}/api/tasks`);
      const afterRevision1 = await fetchJson<Record<string, unknown>>(
        context,
        `${secondApp.url}/api/tasks/${taskId}/revisions/1`,
      );
      const afterRevision2 = await fetchJson<Record<string, unknown>>(
        context,
        `${secondApp.url}/api/tasks/${taskId}/revisions/2`,
      );
      const afterRevision3 = await fetchJson<Record<string, unknown>>(
        context,
        `${secondApp.url}/api/tasks/${taskId}/revisions/3`,
      );
      expect(after).toEqual(before);
      expect(afterList).toEqual(beforeList);
      expect(afterRevision1).toEqual(beforeRevision1);
      expect(afterRevision2).toEqual(beforeRevision2);
      expect(afterRevision3).toEqual(beforeRevision3);
      expect(pageErrors).toEqual([]);
    } catch (error) {
      const logs = [firstApp?.logTail(), secondApp?.logTail()].filter(Boolean).join("\n---\n");
      if (logs) {
        console.error(`Dedicated server logs:\n${logs}`);
      }
      throw error;
    } finally {
      await context?.close().catch(() => undefined);
      await firstApp?.stop().catch(() => undefined);
      await secondApp?.stop().catch(() => undefined);
      rmSync(directory, { recursive: true, force: true });
    }
  });
});
