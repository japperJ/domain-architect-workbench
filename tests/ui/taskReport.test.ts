import { describe, expect, it } from "vitest";

import { exportFileBaseName } from "@/domain/export";
import { isTaskReportPath, reportDocumentTitle, taskReportPath } from "@/ui/taskReport";

describe("Task Report URL and document title helpers", () => {
  it("builds the Task Report URL for a Task id, encoding path characters", () => {
    expect(taskReportPath("task-1")).toBe("/tasks/task-1/report");
    expect(taskReportPath("id/with spaces")).toBe("/tasks/id%2Fwith%20spaces/report");
  });

  it("recognises Task Report paths for chrome and theme scoping", () => {
    expect(isTaskReportPath("/tasks/abc/report")).toBe(true);
    expect(isTaskReportPath("/tasks/abc/report/")).toBe(true);
    expect(isTaskReportPath("/tasks/abc")).toBe(false);
    expect(isTaskReportPath("/tasks/abc/report/extra")).toBe(false);
    expect(isTaskReportPath("/")).toBe(false);
    expect(isTaskReportPath(null)).toBe(false);
  });

  it("derives the document title from the Export base filename using the exported Revision's pack Tier and number", () => {
    const detail = {
      title: "Add delivery-window to click-and-collect confirmation email",
      latestRevisionNumber: 2,
      latestRevision: { packTier: "quick-change" as const },
    };
    expect(reportDocumentTitle(detail)).toBe(
      exportFileBaseName(detail.title, { number: 2, packTier: "quick-change" }),
    );
    expect(reportDocumentTitle(detail)).toBe(
      "add-delivery-window-to-click-and-collect-confirm-quick-change-r2",
    );
    expect(
      reportDocumentTitle({
        title: "Launch usage-based subscription billing in a new region",
        latestRevisionNumber: 12,
        latestRevision: { packTier: "major-implementation" },
      }),
    ).toBe(
      "launch-usage-based-subscription-billing-in-a-new-major-implementation-r12",
    );
  });
});
