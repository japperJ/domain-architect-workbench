import { describe, expect, it } from "vitest";

import { exportFileBaseName } from "@/domain/export";
import {
  TASK_REPORT_ACTION_DESCRIPTION,
  TASK_REPORT_ACTION_LABEL,
  allMermaidDiagramsSettled,
  describeTaskReportOpenFailure,
  isTaskReportPath,
  reportDocumentTitle,
  taskReportOpenedMessage,
  taskReportPath,
} from "@/ui/taskReport";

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

describe("Task Report Export menu messaging", () => {
  it("labels the Export menu action and explains that it opens a new-tab report for browser Save as PDF", () => {
    expect(TASK_REPORT_ACTION_LABEL).toBe("Print / Save as PDF");
    expect(TASK_REPORT_ACTION_DESCRIPTION).toContain("Task Report");
    expect(TASK_REPORT_ACTION_DESCRIPTION).toContain("latest Revision");
    expect(TASK_REPORT_ACTION_DESCRIPTION).toContain("new tab");
    expect(TASK_REPORT_ACTION_DESCRIPTION).toContain("Save as PDF");
  });

  it("confirms that the Task Report opened for the latest Revision in a new tab", () => {
    expect(taskReportOpenedMessage(1)).toBe(
      "Opened the Task Report for Revision 1 in a new tab. Use the browser's print dialog to Save as PDF.",
    );
    expect(taskReportOpenedMessage(12)).toContain("Revision 12");
    expect(taskReportOpenedMessage(12)).toContain("new tab");
  });

  it("turns blocked or failed new-tab openings into actionable retry guidance", () => {
    const blocked = describeTaskReportOpenFailure("blocked");
    expect(blocked).toContain("Could not open the Task Report in a new tab");
    expect(blocked).toContain("blocked pop-ups");
    expect(blocked).toContain("Allow pop-ups");
    expect(blocked).toContain("try again from the Export menu");

    const failed = describeTaskReportOpenFailure("error");
    expect(failed).toContain("Could not open the Task Report in a new tab");
    expect(failed).toContain("pop-up settings");
    expect(failed).toContain("try again from the Export menu");
    expect(describeTaskReportOpenFailure()).toBe(blocked);
  });
});

describe("Task Report print readiness", () => {
  it("treats a report without diagrams as settled", () => {
    expect(allMermaidDiagramsSettled([])).toBe(true);
  });

  it("waits while any diagram is still loading", () => {
    expect(allMermaidDiagramsSettled(["ready", "loading"])).toBe(false);
    expect(allMermaidDiagramsSettled(["loading", "error"])).toBe(false);
    expect(allMermaidDiagramsSettled([null])).toBe(false);
  });

  it("is settled once every diagram is rendered or failed", () => {
    expect(allMermaidDiagramsSettled(["ready", "ready"])).toBe(true);
    expect(allMermaidDiagramsSettled(["ready", "error"])).toBe(true);
    expect(allMermaidDiagramsSettled(["error"])).toBe(true);
  });
});
