import { expect, type Locator, type Page } from "@playwright/test";

export function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export async function loadSeedFromMenu(page: Page, title: string): Promise<void> {
  await page.goto("/");
  await page.getByRole("button", { name: "Load example" }).click();
  await page.getByRole("menuitem", { name: new RegExp(escapeRegExp(title)) }).click();
  await expect(page).toHaveURL(/\/tasks\/[0-9a-f-]+$/i);
  await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
}

export function taskIdFromUrl(page: Page): string {
  const id = new URL(page.url()).pathname.split("/").filter(Boolean).at(-1);
  if (!id) {
    throw new Error(`Could not read the Task id from ${page.url()}`);
  }
  return id;
}

export function taskStatus(page: Page): Locator {
  return page.getByRole("group", { name: "Task status" });
}

export function mismatchBanner(page: Page): Locator {
  return page.getByRole("status", { name: "Output Pack Tier mismatch" });
}

export function fallbackNotice(page: Page): Locator {
  return page.getByRole("status", { name: "AI Tailoring fallback" });
}

export function liveAnnouncement(page: Page): Locator {
  return page.locator('[role="status"][aria-live="polite"]');
}

export function artifactNavigator(page: Page): Locator {
  return page.getByRole("navigation", { name: "Artifact navigator" });
}

export function pane(page: Page): Locator {
  return page.getByRole("region", { name: /^Artifact: / });
}

export function editor(page: Page): Locator {
  return pane(page).getByLabel("Markdown");
}

export function livePreview(page: Page): Locator {
  return pane(page).getByRole("region", { name: "Live preview" });
}

export function editButton(page: Page): Locator {
  return pane(page).getByRole("button", { name: "Edit", exact: true });
}

export function saveButton(page: Page): Locator {
  return pane(page).getByRole("button", { name: "Save changes" });
}

export function discardButton(page: Page): Locator {
  return pane(page).getByRole("button", { name: "Discard", exact: true });
}

export function discardDialog(page: Page): Locator {
  return page.getByRole("dialog", { name: "Discard unsaved changes?" });
}

export function readOnlyBanner(page: Page): Locator {
  return page.getByRole("region", { name: "Read-only Revision" });
}

export function regenerateTrigger(page: Page): Locator {
  return page.getByRole("button", { name: "Regenerate", exact: true });
}

export function regenerateDialog(page: Page): Locator {
  return page.getByRole("dialog", { name: /Regenerate Revision \d+\?/ });
}

export function restoreDialog(page: Page): Locator {
  return page.getByRole("dialog", { name: /Restore Revision \d+\?/ });
}

export function revisionsPanel(page: Page): Locator {
  return page.getByRole("region", { name: "Revisions" });
}

export function revisionItems(page: Page): Locator {
  return revisionsPanel(page)
    .getByRole("list", { name: "Revision history" })
    .getByRole("listitem");
}

export function revisionComparison(page: Page): Locator {
  return page.getByRole("region", { name: "Revision Comparison" });
}
