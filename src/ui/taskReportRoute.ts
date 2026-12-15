/** Route pattern for the read-only Task Report of one Task. */
export const TASK_REPORT_PATH_SOURCE = "^\\/tasks\\/[^/]+\\/report\\/?$";

const TASK_REPORT_PATH = new RegExp(TASK_REPORT_PATH_SOURCE);

/** Stable route for the read-only Task Report of one Task. */
export function taskReportPath(taskId: string): string {
  return `/tasks/${encodeURIComponent(taskId)}/report`;
}

/** True when the pathname is the Task Report route, which has no app chrome and is always light. */
export function isTaskReportPath(pathname: string | null): boolean {
  return pathname !== null && TASK_REPORT_PATH.test(pathname);
}
