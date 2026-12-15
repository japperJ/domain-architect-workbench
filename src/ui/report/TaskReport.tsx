"use client";

import Link from "next/link";
import { useEffect } from "react";

import { buttonClasses } from "../Button";
import { ErrorState, LoadingState } from "../states";
import { reportDocumentTitle } from "../taskReport";
import { TaskReportDocument } from "./TaskReportDocument";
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

export function TaskReport({ taskId }: { taskId: string }) {
  const { state, retryLoad } = useTaskReport(taskId);

  useEffect(() => {
    if (state.status === "ready") {
      // Save as PDF defaults to the browser document title, so reuse the
      // Export base filename convention for the exported Revision.
      document.title = reportDocumentTitle(state.detail);
    }
  }, [state]);

  if (state.status === "loading") {
    return (
      <div className="report-shell min-h-screen bg-paper text-ink" data-report-shell>
        <main className="mx-auto w-full max-w-3xl px-4 py-16 sm:px-6 lg:px-8">
          <LoadingState label="Loading Task Report…" />
        </main>
      </div>
    );
  }

  if (state.status === "not-found") {
    return (
      <div className="report-shell min-h-screen bg-paper text-ink" data-report-shell>
        <main className="mx-auto w-full max-w-3xl px-4 py-16 sm:px-6 lg:px-8">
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
        </main>
      </div>
    );
  }

  if (state.status === "error") {
    return (
      <div className="report-shell min-h-screen bg-paper text-ink" data-report-shell>
        <main className="mx-auto w-full max-w-3xl px-4 py-16 sm:px-6 lg:px-8">
          <div className="space-y-4">
            <ErrorState
              title="Could not load this Task Report"
              message={state.message}
              onRetry={retryLoad}
            />
            <BackToDashboard />
          </div>
        </main>
      </div>
    );
  }

  return <TaskReportDocument detail={state.detail} exportedAt={state.exportedAt} />;
}
