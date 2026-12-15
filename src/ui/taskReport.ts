import { exportFileBaseName } from "@/domain/export";
import type { Tier } from "@/domain/tier";

const TASK_REPORT_PATH = /^\/tasks\/[^/]+\/report\/?$/;

/** Stable route for the read-only Task Report of one Task. */
export function taskReportPath(taskId: string): string {
  return `/tasks/${encodeURIComponent(taskId)}/report`;
}

/** True when the pathname is the Task Report route, which has no app chrome and is always light. */
export function isTaskReportPath(pathname: string | null): boolean {
  return pathname !== null && TASK_REPORT_PATH.test(pathname);
}

export interface ReportTitleDetail {
  title: string;
  latestRevisionNumber: number;
  latestRevision: { packTier: Tier };
}

/**
 * Browser document title for a Task Report, reusing the Export base filename
 * convention so Save as PDF defaults to `<base>.pdf`.
 */
export function reportDocumentTitle(detail: ReportTitleDetail): string {
  return exportFileBaseName(detail.title, {
    number: detail.latestRevisionNumber,
    packTier: detail.latestRevision.packTier,
  });
}

/**
 * True once every Mermaid diagram in the report has finished rendering or
 * failed. A report with no diagrams is settled immediately.
 */
export function allMermaidDiagramsSettled(
  statuses: ReadonlyArray<string | null>,
): boolean {
  return statuses.every((status) => status === "ready" || status === "error");
}
