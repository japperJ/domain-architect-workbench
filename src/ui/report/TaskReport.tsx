"use client";

import Link from "next/link";
import { useEffect } from "react";

import { Button, buttonClasses } from "../Button";
import { ErrorState, LoadingState } from "../states";
import { reportDocumentTitle } from "../taskReport";
import { ReportShell } from "./ReportShell";
import { TaskReportDocument } from "./TaskReportDocument";
import { useReportPrint } from "./useReportPrint";
import { useTaskReport } from "./useTaskReport";

function BackToDashboard() {
  return (
    <Link
      href="/"
      className="inline-flex items-center gap-1.5 rounded-sm text-sm font-medium text-ink-muted transition-colors hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-focus"
    >
      Back to dashboard
    </Link>
  );
}

function ReportToolbar({ onPrint }: { onPrint: () => void }) {
  return (
    <div
      role="toolbar"
      aria-label="Task Report actions"
      data-report-toolbar
      className="report-toolbar sticky top-0 z-10 border-b border-rule bg-surface/95 backdrop-blur"
    >
      <div className="mx-auto flex w-full max-w-[210mm] items-center justify-between gap-3 px-5 py-3 sm:px-8">
        <p className="font-mono text-[10px] font-medium uppercase tracking-[0.2em] text-primary">
          Task Report
        </p>
        <Button variant="primary" size="md" onClick={onPrint}>
          Print / Save as PDF
        </Button>
      </div>
    </div>
  );
}

export function TaskReport({ taskId }: { taskId: string }) {
  const { state, retryLoad } = useTaskReport(taskId);
  const loadKey =
    state.status === "ready" ? `${state.detail.id}:${state.exportedAt}` : null;
  const { printReport } = useReportPrint(loadKey);

  useEffect(() => {
    if (state.status === "ready") {
      // Save as PDF defaults to the browser document title, so reuse the
      // Export base filename convention for the exported Revision.
      document.title = reportDocumentTitle(state.detail);
    }
  }, [state]);

  if (state.status === "loading") {
    return (
      <ReportShell layout="state">
        <LoadingState label="Loading Task Report…" />
      </ReportShell>
    );
  }

  if (state.status === "not-found") {
    return (
      <ReportShell layout="state">
        <div className="rounded-lg border border-rule bg-surface p-8 sm:p-12">
          <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-ink-muted">
            Task Report
          </p>
          <h1 className="mt-3 font-serif text-3xl font-semibold text-ink">Task not found</h1>
          <p className="mt-3 max-w-lg text-[15px] leading-relaxed text-ink-muted">
            No Task exists for this address. It may have been opened from an outdated link.
          </p>
          <Link href="/" className={buttonClasses("primary", "md", "mt-6")}>
            Back to dashboard
          </Link>
        </div>
      </ReportShell>
    );
  }

  if (state.status === "error") {
    return (
      <ReportShell layout="state">
        <div className="space-y-4">
          <ErrorState
            title="Could not load this Task Report"
            message={state.message}
            onRetry={retryLoad}
          />
          <BackToDashboard />
        </div>
      </ReportShell>
    );
  }

  return (
    <TaskReportDocument
      detail={state.detail}
      exportedAt={state.exportedAt}
      toolbar={<ReportToolbar onPrint={printReport} />}
    />
  );
}
