"use client";

import { useCallback, useEffect, useId, useRef, useState, type KeyboardEvent } from "react";

import type { ExportFormat } from "@/domain/export";
import { tierLabel } from "@/domain/tier";
import type { TaskDetail } from "@/domain/types";
import { Button } from "./Button";

interface ExportAction {
  format: ExportFormat;
  label: string;
  description: string;
  confirmation: string;
}

export function ExportMenu({
  detail,
  disabled = false,
  onExported,
}: {
  detail: TaskDetail;
  disabled?: boolean;
  onExported(message: string): void;
}) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const menuId = useId();
  const revision = detail.latestRevision;
  const artifactCount = revision.artifacts.length;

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
    if (!open) {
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
  }, [open]);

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

  function startDownload(action: ExportAction) {
    close(true);
    onExported(
      `Started ${action.confirmation} download for Revision ${revision.number} (${tierLabel(revision.packTier)} pack).`,
    );
    // A same-origin GET attachment download. The latest stored Revision is
    // always exported, even while an earlier Revision or the editor is shown.
    // A programmatic anchor keeps the download out of the router while the
    // server's Content-Disposition filename remains authoritative.
    const anchor = document.createElement("a");
    anchor.href = `/api/tasks/${encodeURIComponent(detail.id)}/export?format=${action.format}`;
    anchor.rel = "noopener";
    document.body.append(anchor);
    anchor.click();
    anchor.remove();
  }

  return (
    <div ref={containerRef} className="relative">
      <Button
        ref={triggerRef}
        variant="secondary"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        disabled={disabled}
        onClick={() => setOpen((current) => !current)}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown" && !open) {
            event.preventDefault();
            setOpen(true);
          }
        }}
      >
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
      </Button>

      {open ? (
        <div
          id={menuId}
          role="menu"
          aria-label="Export latest Revision"
          onKeyDown={handleMenuKeyDown}
          className="absolute right-0 z-50 mt-2 w-96 max-w-[calc(100vw-2rem)] rounded-lg border border-rule bg-surface p-1.5 shadow-xl"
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
              disabled={disabled}
              onClick={() => startDownload(action)}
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
        </div>
      ) : null}
    </div>
  );
}
