import type { ReactNode } from "react";

import { cn } from "../cn";

/**
 * Shared light, print-scoped shell for every Task Report state. The report
 * route renders no app chrome, and the document layout is sized for A4.
 */
export function ReportShell({
  toolbar,
  layout = "document",
  children,
}: {
  toolbar?: ReactNode;
  layout?: "document" | "state";
  children: ReactNode;
}) {
  const mainClassName =
    layout === "state"
      ? "mx-auto w-full max-w-3xl px-4 py-16 sm:px-6 lg:px-8"
      : "report-document mx-auto w-full max-w-[210mm] bg-paper px-5 py-8 sm:px-8 sm:py-10";

  return (
    <div className="report-shell min-h-screen bg-paper text-ink" data-report-shell>
      {toolbar}
      <main className={cn(mainClassName)}>{children}</main>
    </div>
  );
}
