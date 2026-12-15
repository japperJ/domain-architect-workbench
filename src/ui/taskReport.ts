import { exportFileBaseName, type ExportFilenameDetail } from "@/domain/export";
import type { MermaidStatus } from "./mermaidStatus";

export {
  TASK_REPORT_PATH_SOURCE,
  isTaskReportPath,
  taskReportPath,
} from "./taskReportRoute";

/**
 * Browser document title for a Task Report, reusing the Export base filename
 * convention so Save as PDF defaults to `<base>.pdf`.
 */
export function reportDocumentTitle(detail: ExportFilenameDetail): string {
  return exportFileBaseName(detail.title, {
    number: detail.latestRevisionNumber,
    packTier: detail.latestRevision.packTier,
  });
}

/** Label and description for the Task Report action in the Task Workspace Export menu. */
export const TASK_REPORT_ACTION_LABEL = "Print / Save as PDF";
export const TASK_REPORT_ACTION_DESCRIPTION =
  "Print-ready Task Report for the latest Revision in a new tab, using your browser's Save as PDF";

/** Confirmation announced in the Task Workspace after the Task Report tab opens. */
export function taskReportOpenedMessage(revisionNumber: number): string {
  return `Opened the Task Report for Revision ${revisionNumber} in a new tab. Use the browser's print dialog to Save as PDF.`;
}

export type TaskReportOpenFailureReason = "blocked" | "error";

/** Maps a blocked or failed new-tab opening to actionable inline retry guidance. */
export function describeTaskReportOpenFailure(
  reason: TaskReportOpenFailureReason = "blocked",
): string {
  if (reason === "blocked") {
    return "Could not open the Task Report in a new tab because the browser blocked pop-ups. Allow pop-ups for this site, then try again from the Export menu.";
  }
  return "Could not open the Task Report in a new tab. Check your browser's pop-up settings, then try again from the Export menu.";
}

/**
 * True once every Mermaid diagram in the report has finished rendering or
 * failed. A report with no diagrams is settled immediately.
 */
export function allMermaidDiagramsSettled(
  statuses: ReadonlyArray<MermaidStatus | null>,
): boolean {
  return statuses.every((status) => status === "ready" || status === "error");
}
