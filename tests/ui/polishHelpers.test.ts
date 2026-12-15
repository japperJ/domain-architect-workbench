import { describe, expect, it } from "vitest";

import { ApiClientError } from "@/ui/api";
import {
  describeExportFailure,
  exportRequestUrl,
  fallbackExportFilename,
  parseDownloadFilename,
} from "@/ui/exportDownload";
import { describeRevisionViewError } from "@/ui/revisionViewError";

describe("export download helpers", () => {
  it("builds the export URL for the latest stored Revision", () => {
    expect(exportRequestUrl("task-1", "zip")).toBe("/api/tasks/task-1/export?format=zip");
    expect(exportRequestUrl("id/with spaces", "markdown")).toBe(
      "/api/tasks/id%2Fwith%20spaces/export?format=markdown",
    );
  });

  it("reads the quoted or unquoted filename from Content-Disposition and falls back safely", () => {
    expect(
      parseDownloadFilename('attachment; filename="task-slug-quick-change-r2.zip"', "fallback.zip"),
    ).toBe("task-slug-quick-change-r2.zip");
    expect(parseDownloadFilename("attachment; filename=task-slug-r1.md", "fallback.md")).toBe(
      "task-slug-r1.md",
    );
    expect(parseDownloadFilename(null, "fallback.zip")).toBe("fallback.zip");
    expect(parseDownloadFilename("attachment", "fallback.zip")).toBe("fallback.zip");
    expect(parseDownloadFilename('attachment; filename=""', "fallback.zip")).toBe("fallback.zip");
    // A header can never steer the download into another directory.
    expect(parseDownloadFilename('attachment; filename="../../etc/passwd"', "fallback.zip")).toBe(
      "passwd",
    );
  });

  it("derives the fallback filename from the latest Revision's pack Tier", () => {
    const detail = {
      title: "Add delivery-window to click-and-collect confirmation email",
      latestRevisionNumber: 3,
      latestRevision: { packTier: "standard-change" as const },
    };
    expect(fallbackExportFilename(detail, "zip")).toBe(
      "add-delivery-window-to-click-and-collect-confirm-standard-change-r3.zip",
    );
    expect(fallbackExportFilename(detail, "markdown")).toBe(
      "add-delivery-window-to-click-and-collect-confirm-standard-change-r3.md",
    );
  });

  it("turns API and network export failures into retry guidance", () => {
    const apiFailure = describeExportFailure(
      new ApiClientError(404, "NOT_FOUND", 'Task "missing" was not found.'),
      "zip",
    );
    expect(apiFailure).toContain("Could not download the ZIP export");
    expect(apiFailure).toContain('Task "missing" was not found.');
    expect(apiFailure).toContain("Try again from the Export menu");

    const networkFailure = describeExportFailure(new TypeError("Failed to fetch"), "markdown");
    expect(networkFailure).toContain("Could not download the combined Markdown export");
    expect(networkFailure).toContain("local server");
    expect(networkFailure).toContain("try again");
  });
});

describe("revision view error classification", () => {
  it("reports a missing Revision as not found without offering a pointless retry", () => {
    const result = describeRevisionViewError(
      new ApiClientError(404, "NOT_FOUND", 'Revision 1 was not found for Task "t1".'),
      1,
    );
    expect(result.retryable).toBe(false);
    expect(result.title).toBe("Revision 1 was not found");
    expect(result.message).toContain('Revision 1 was not found for Task "t1".');
    expect(result.message).toContain("choose another Revision");
  });

  it("reports server and network failures as retryable with guidance", () => {
    const serverFailure = describeRevisionViewError(
      new ApiClientError(500, "INTERNAL_ERROR", "An unexpected error occurred."),
      2,
    );
    expect(serverFailure.retryable).toBe(true);
    expect(serverFailure.title).toBe("Could not load Revision 2");
    expect(serverFailure.message).toContain("An unexpected error occurred.");
    expect(serverFailure.message).toContain("Try again");

    const networkFailure = describeRevisionViewError(new Error("offline"), 4);
    expect(networkFailure.retryable).toBe(true);
    expect(networkFailure.title).toBe("Could not load Revision 4");
    expect(networkFailure.message).toContain("local server");
  });
});
