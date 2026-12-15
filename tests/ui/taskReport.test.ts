import { runInNewContext } from "node:vm";

import { describe, expect, it } from "vitest";

import { exportFileBaseName } from "@/domain/export";
import { parseMermaidStatus } from "@/ui/mermaidStatus";
import { THEME_INIT_SCRIPT } from "@/ui/theme-script";
import {
  TASK_REPORT_ACTION_DESCRIPTION,
  TASK_REPORT_ACTION_LABEL,
  TASK_REPORT_PATH_SOURCE,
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

  it("derives the document title through the Export base filename helper for the exported Revision", () => {
    const quickDetail = {
      title: "Add delivery-window to click-and-collect confirmation email",
      latestRevisionNumber: 2,
      latestRevision: { packTier: "quick-change" as const },
    };
    expect(reportDocumentTitle(quickDetail)).toBe(
      exportFileBaseName(quickDetail.title, { number: 2, packTier: "quick-change" }),
    );

    const majorDetail = {
      title: "Launch usage-based subscription billing in a new region",
      latestRevisionNumber: 12,
      latestRevision: { packTier: "major-implementation" as const },
    };
    expect(reportDocumentTitle(majorDetail)).toBe(
      exportFileBaseName(majorDetail.title, { number: 12, packTier: "major-implementation" }),
    );
    expect(reportDocumentTitle(majorDetail)).not.toBe(reportDocumentTitle(quickDetail));
  });
});

describe("Task Report pre-paint theme script", () => {
  function runThemeScript(pathname: string, storedTheme: string | null) {
    const classes = new Set<string>();
    const storage = new Map<string, string>();
    if (storedTheme !== null) {
      storage.set("daw-theme", storedTheme);
    }
    const documentElement = {
      classList: {
        remove: (name: string) => classes.delete(name),
        toggle: (name: string, enabled: boolean) => {
          if (enabled) {
            classes.add(name);
          } else {
            classes.delete(name);
          }
        },
        contains: (name: string) => classes.has(name),
      },
      style: { colorScheme: "" },
    };
    const window = {
      location: { pathname },
      localStorage: { getItem: (key: string) => storage.get(key) ?? null },
      matchMedia: () => ({ matches: false }),
    };
    runInNewContext(THEME_INIT_SCRIPT, {
      window,
      document: { documentElement },
    });
    return {
      dark: classes.has("dark"),
      colorScheme: documentElement.style.colorScheme,
      storedTheme: storage.get("daw-theme") ?? null,
    };
  }

  it("shares the report path rule with the in-app route check", () => {
    expect(THEME_INIT_SCRIPT).toContain(JSON.stringify(TASK_REPORT_PATH_SOURCE));
  });

  it("pins report routes to the light palette without changing the stored theme", () => {
    expect(runThemeScript("/tasks/abc/report", "dark")).toEqual({
      dark: false,
      colorScheme: "light",
      storedTheme: "dark",
    });
    expect(runThemeScript("/tasks/abc/report/", "dark")).toEqual({
      dark: false,
      colorScheme: "light",
      storedTheme: "dark",
    });
  });

  it("applies the stored or system theme on non-report routes", () => {
    expect(runThemeScript("/", "dark")).toEqual({
      dark: true,
      colorScheme: "dark",
      storedTheme: "dark",
    });
    expect(runThemeScript("/tasks/abc", "light")).toEqual({
      dark: false,
      colorScheme: "light",
      storedTheme: "light",
    });
  });
});

describe("Task Report Export menu messaging", () => {
  it("labels the Export menu action and explains the new-tab browser print flow", () => {
    expect(TASK_REPORT_ACTION_LABEL).toContain("Print");
    expect(TASK_REPORT_ACTION_LABEL).toContain("Save as PDF");
    expect(TASK_REPORT_ACTION_DESCRIPTION).toContain("Task Report");
    expect(TASK_REPORT_ACTION_DESCRIPTION).toContain("latest Revision");
    expect(TASK_REPORT_ACTION_DESCRIPTION).toContain("new tab");
    expect(TASK_REPORT_ACTION_DESCRIPTION).toContain("Save as PDF");
  });

  it("confirms that the Task Report opened for the latest Revision in a new tab", () => {
    const message = taskReportOpenedMessage(12);
    expect(message).toContain("Task Report");
    expect(message).toContain("Revision 12");
    expect(message).toContain("new tab");
    expect(message).toContain("Save as PDF");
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
  it("narrows diagram status attribute values to the MermaidStatus union", () => {
    expect(parseMermaidStatus("loading")).toBe("loading");
    expect(parseMermaidStatus("ready")).toBe("ready");
    expect(parseMermaidStatus("error")).toBe("error");
    expect(parseMermaidStatus("unknown")).toBeNull();
    expect(parseMermaidStatus(null)).toBeNull();
  });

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
