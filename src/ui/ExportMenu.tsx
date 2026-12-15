"use client";

import { useCallback, useEffect, useId, useRef, useState, type KeyboardEvent } from "react";

import type { ExportFormat } from "@/domain/export";
import { tierLabel } from "@/domain/tier";
import type { TaskDetail } from "@/domain/types";
import { ApiClientError } from "./api";
import { Button } from "./Button";
import {
  describeExportFailure,
  exportRequestUrl,
  fallbackExportFilename,
  parseDownloadFilename,
  type ExportAction,
} from "./exportDownload";
import {
  TASK_REPORT_ACTION_DESCRIPTION,
  TASK_REPORT_ACTION_LABEL,
  describeTaskReportOpenFailure,
  taskReportOpenedMessage,
  taskReportPath,
} from "./taskReport";

export function ExportMenu({
  detail,
  disabled = false,
  onExported,
  onExportFailed,
}: {
  detail: TaskDetail;
  disabled?: boolean;
  onExported(message: string): void;
  onExportFailed(message: string): void;
}) {
  const [open, setOpen] = useState(false);
  const [busyFormat, setBusyFormat] = useState<ExportFormat | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const menuId = useId();
  const revision = detail.latestRevision;
  const artifactCount = revision.artifacts.length;
  const busy = busyFormat !== null;
  // Saving the Artifact editor disables Export; an open menu closes with it.
  const menuOpen = open && !disabled;

  const actions: readonly ExportAction[] = [
    {
      format: "zip",
      label: "Download ZIP",
      description: `ZIP archive with manifest.json and ${artifactCount} Markdown ${artifactCount === 1 ? "Artifact" : "Artifacts"}`,
      confirmation: "ZIP",
    },
    {
      format: "markdown",
      label: "Download combined Markdown",
      description: `Single document with metadata and all ${artifactCount} ${artifactCount === 1 ? "Artifact" : "Artifacts"}`,
      confirmation: "combined Markdown",
    },
  ];

  const close = useCallback((returnFocus = false) => {
    setOpen(false);
    if (returnFocus) {
      triggerRef.current?.focus();
    }
  }, []);

  useEffect(() => {
    if (!menuOpen) {
      return;
    }
    itemRefs.current.find((item) => item && !item.disabled)?.focus();

    function handlePointerDown(event: PointerEvent) {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener("pointerdown", handlePointerDown);
    return () => document.removeEventListener("pointerdown", handlePointerDown);
  }, [menuOpen]);

  function handleMenuKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const items = itemRefs.current.filter(
      (item): item is HTMLButtonElement => item !== null && !item.disabled,
    );
    const currentIndex = items.indexOf(document.activeElement as HTMLButtonElement);
    if (event.key === "Escape") {
      event.preventDefault();
      close(true);
    } else if (event.key === "ArrowDown") {
      event.preventDefault();
      items[(currentIndex + 1) % items.length]?.focus();
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      items[(currentIndex - 1 + items.length) % items.length]?.focus();
    } else if (event.key === "Home") {
      event.preventDefault();
      items[0]?.focus();
    } else if (event.key === "End") {
      event.preventDefault();
      items[items.length - 1]?.focus();
    } else if (event.key === "Tab") {
      setOpen(false);
    }
  }

  function openTaskReport() {
    if (disabled || busy) {
      return;
    }
    close(true);
    // Open synchronously from the click/keyboard activation so the browser
    // treats it as a user gesture and allows the new tab.
    let opened: Window | null = null;
    let failureReason: "blocked" | "error" = "blocked";
    try {
      opened = window.open(taskReportPath(detail.id), "_blank");
    } catch {
      failureReason = "error";
    }
    if (!opened) {
      // Inline role="alert" callout is the single announcement for the failure.
      onExportFailed(describeTaskReportOpenFailure(failureReason));
      return;
    }
    try {
      // Preserve noopener semantics without passing the noopener feature, which
      // makes browsers return null even when the new tab was opened.
      opened.opener = null;
    } catch {
      // The report tab is already open; ignore cross-origin window restrictions.
    }
    onExported(taskReportOpenedMessage(revision.number));
  }

  async function startDownload(action: ExportAction) {
    if (busy) {
      return;
    }
    close(true);
    setBusyFormat(action.format);
    try {
      // Fetch first so a failed export stays inside the app with a visible,
      // retryable error instead of navigating the tab to an error response.
      // The latest stored Revision is always exported, even while an earlier
      // Revision or the editor is shown.
      const response = await fetch(exportRequestUrl(detail.id, action.format), {
        cache: "no-store",
        headers: { Accept: "*/*" },
      });
      if (!response.ok) {
        let message = `The export request failed with status ${response.status}.`;
        try {
          const body: unknown = await response.json();
          if (
            body &&
            typeof body === "object" &&
            "message" in body &&
            typeof (body as { message?: unknown }).message === "string"
          ) {
            message = (body as { message: string }).message;
          }
        } catch {
          // Keep the status-based message when the error body is not JSON.
        }
        throw new ApiClientError(response.status, "EXPORT_FAILED", message);
      }
      const blob = await response.blob();
      const filename = parseDownloadFilename(
        response.headers.get("Content-Disposition"),
        fallbackExportFilename(detail, action.format),
      );
      const objectUrl = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = objectUrl;
      anchor.download = filename;
      anchor.rel = "noopener";
      document.body.append(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
      onExported(
        `Started ${action.confirmation} download for Revision ${revision.number} (${tierLabel(revision.packTier)} pack).`,
      );
    } catch (caught) {
      onExportFailed(describeExportFailure(caught, action.format));
    } finally {
      setBusyFormat(null);
      // The trigger is disabled while the export is prepared, which drops focus
      // to the document body. Return focus to it once it is enabled again so
      // keyboard users stay on the Export control for both confirmation and retry.
      window.requestAnimationFrame(() => {
        const active = document.activeElement;
        if (!active || active === document.body) {
          triggerRef.current?.focus();
        }
      });
    }
  }

  return (
    <div ref={containerRef} className="relative">
      <Button
        ref={triggerRef}
        variant="secondary"
        aria-haspopup="menu"
        aria-expanded={menuOpen}
        aria-controls={menuOpen ? menuId : undefined}
        aria-busy={busy || undefined}
        aria-disabled={busy || undefined}
        disabled={disabled}
        onClick={() => {
          if (busy) {
            return;
          }
          setOpen((current) => !current);
        }}
        onKeyDown={(event) => {
          if ((event.key === "ArrowDown" || event.key === "ArrowUp") && !menuOpen) {
            event.preventDefault();
            if (!busy) {
              setOpen(true);
            }
          }
        }}
        className="aria-disabled:cursor-wait aria-disabled:opacity-70"
      >
        {busy ? (
          <>
            <span
              aria-hidden="true"
              className="draft-spinner h-3.5 w-3.5 rounded-full border-2 border-rule-strong border-t-primary"
            />
            {busyFormat === "zip" ? "Preparing ZIP…" : "Preparing Markdown…"}
          </>
        ) : (
          <>
            Export
            <svg
              aria-hidden="true"
              viewBox="0 0 20 20"
              className="h-3.5 w-3.5"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="m5 7.5 5 5 5-5" />
            </svg>
          </>
        )}
      </Button>

      {menuOpen ? (
        <div
          id={menuId}
          role="menu"
          aria-label="Export latest Revision"
          onKeyDown={handleMenuKeyDown}
          className="absolute right-0 z-50 mt-2 w-96 max-w-[calc(100vw-2rem)] rounded-lg border border-rule bg-surface p-1.5 shadow-xl max-lg:fixed max-lg:inset-x-4 max-lg:top-20 max-lg:mt-0 max-lg:max-h-[calc(100dvh-6rem)] max-lg:w-auto max-lg:max-w-none max-lg:overflow-y-auto"
        >
          <div className="border-b border-rule px-3 pb-2.5 pt-2">
            <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-ink-muted">
              Latest Revision {revision.number} · {tierLabel(revision.packTier)} pack
            </p>
            <p className="mt-1 text-xs leading-relaxed text-ink-muted">
              Exports always use the latest stored Revision, not an earlier Revision or unsaved
              editor text.
            </p>
          </div>
          {actions.map((action, index) => (
            <button
              key={action.format}
              ref={(node) => {
                itemRefs.current[index] = node;
              }}
              type="button"
              role="menuitem"
              disabled={disabled || busy}
              onClick={() => void startDownload(action)}
              className="flex w-full flex-col gap-1 rounded-md px-3 py-2.5 text-left transition-colors hover:bg-surface-muted focus-visible:bg-surface-muted focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-focus disabled:opacity-60"
            >
              <span className="font-serif text-[15px] font-medium leading-snug text-ink">
                {action.label}
              </span>
              <span className="font-mono text-[10px] leading-relaxed text-ink-muted">
                {action.description}
              </span>
            </button>
          ))}
          <button
            ref={(node) => {
              itemRefs.current[actions.length] = node;
            }}
            type="button"
            role="menuitem"
            disabled={disabled || busy}
            onClick={openTaskReport}
            className="flex w-full flex-col gap-1 rounded-md px-3 py-2.5 text-left transition-colors hover:bg-surface-muted focus-visible:bg-surface-muted focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-focus disabled:opacity-60"
          >
            <span className="font-serif text-[15px] font-medium leading-snug text-ink">
              {TASK_REPORT_ACTION_LABEL}
            </span>
            <span className="font-mono text-[10px] leading-relaxed text-ink-muted">
              {TASK_REPORT_ACTION_DESCRIPTION}
            </span>
          </button>
        </div>
      ) : null}
    </div>
  );
}
