import { exportFilename, type ExportFormat } from "@/domain/export";
import type { Tier } from "@/domain/tier";
import { ApiClientError } from "./api";

export interface ExportAction {
  format: ExportFormat;
  label: string;
  description: string;
  confirmation: string;
}

/** Export endpoint for the latest stored Revision of a Task. */
export function exportRequestUrl(taskId: string, format: ExportFormat): string {
  return `/api/tasks/${encodeURIComponent(taskId)}/export?format=${format}`;
}

/**
 * Reads the authoritative attachment filename from Content-Disposition, falling
 * back to the locally derived filename if the header is absent or malformed.
 */
export function parseDownloadFilename(disposition: string | null, fallback: string): string {
  if (!disposition) {
    return fallback;
  }
  const quoted = /filename\s*=\s*"([^"]*)"/i.exec(disposition);
  const bare = quoted ? null : /filename\s*=\s*([^;]+)/i.exec(disposition);
  const candidate = (quoted?.[1] ?? bare?.[1] ?? "").trim().replace(/^"|"$/g, "");
  if (!candidate) {
    return fallback;
  }
  // Keep the browser download inside a single path segment.
  const safe = candidate.split(/[\\/]/).pop()?.trim() ?? "";
  return safe.length > 0 ? safe : fallback;
}

export function fallbackExportFilename(
  detail: {
    title: string;
    latestRevisionNumber: number;
    latestRevision: { packTier: Tier };
  },
  format: ExportFormat,
): string {
  return exportFilename(
    detail.title,
    { number: detail.latestRevisionNumber, packTier: detail.latestRevision.packTier },
    format,
  );
}

/** Maps a failed export download to an actionable inline message. */
export function describeExportFailure(error: unknown, format: ExportFormat): string {
  const label = format === "zip" ? "ZIP" : "combined Markdown";
  if (error instanceof ApiClientError) {
    return `Could not download the ${label} export: ${error.message} Try again from the Export menu.`;
  }
  return `Could not download the ${label} export. Check that the local server is running and try again from the Export menu.`;
}
