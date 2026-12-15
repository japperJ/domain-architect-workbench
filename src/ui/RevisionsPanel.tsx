"use client";

import { useEffect, useRef, type ReactNode } from "react";

import type { RevisionSummary, TaskDetail } from "@/domain/types";
import { Button } from "./Button";
import { Callout } from "./Callout";
import { aiOutcomeLabel, formatTimestamp, revisionSourceLabel } from "./format";
import type { RevisionViewErrorState } from "./revisionViewError";
import { TierBadge } from "./TierBadge";

function MetaTerm({ children }: { children: ReactNode }) {
  return (
    <dt className="font-mono text-[10px] uppercase leading-5 tracking-[0.14em] text-ink-muted">
      {children}
    </dt>
  );
}

/**
 * Revisions view: newest-first list of every Revision with its source, pack
 * Tier, AI Tailoring metadata, base Revision where relevant, and View and
 * Restore actions. The latest Revision is clearly marked as current and cannot
 * be restored from the list.
 */
export function RevisionsPanel({
  detail,
  onView,
  onRestore,
  onCompare,
  loadingRevisionNumber,
  error,
  onRetryView,
  focusCompareRevisionNumber = null,
  onFocusCompareHandled,
}: {
  detail: TaskDetail;
  onView(revision: RevisionSummary): void;
  onRestore(revision: RevisionSummary): void;
  onCompare(revision: RevisionSummary): void;
  loadingRevisionNumber: number | null;
  error: RevisionViewErrorState | null;
  onRetryView(revisionNumber: number): void;
  focusCompareRevisionNumber?: number | null;
  onFocusCompareHandled?: () => void;
}) {
  const compareButtonRefs = useRef(new Map<number, HTMLButtonElement>());
  const canCompare = detail.revisions.length >= 2;

  useEffect(() => {
    if (focusCompareRevisionNumber === null) {
      return;
    }
    compareButtonRefs.current.get(focusCompareRevisionNumber)?.focus();
    onFocusCompareHandled?.();
  }, [focusCompareRevisionNumber, onFocusCompareHandled]);

  return (
    <section
      aria-labelledby="revisions-heading"
      className="min-w-0 rounded-lg border border-rule bg-surface shadow-[0_1px_0_var(--rule)]"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-b border-rule bg-surface-muted/50 px-5 py-4">
        <div>
          <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-ink-muted">
            History
          </p>
          <h2
            id="revisions-heading"
            className="mt-1 font-serif text-xl font-semibold text-ink"
          >
            Revisions
          </h2>
        </div>
        <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-ink-muted">
          {detail.revisions.length}{" "}
          {detail.revisions.length === 1 ? "Revision" : "Revisions"} · newest first
        </span>
      </div>

      {error ? (
        <div className="px-5 pt-5 sm:px-6">
          <Callout
            tone="error"
            role="alert"
            className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"
          >
            <div className="min-w-0">
              <p className="font-semibold">{error.title}</p>
              <p className="mt-1">{error.message}</p>
            </div>
            {error.retryable ? (
              <Button
                variant="secondary"
                size="sm"
                onClick={() => onRetryView(error.revisionNumber)}
                disabled={loadingRevisionNumber !== null}
                className="shrink-0 self-start sm:self-auto"
              >
                Try again
              </Button>
            ) : null}
          </Callout>
        </div>
      ) : null}

      {!canCompare ? (
        <p
          id="compare-single-revision-help"
          className="border-b border-rule bg-surface-muted/30 px-5 py-3 text-sm text-ink-muted sm:px-6"
        >
          Compare becomes available once this Task has at least two Revisions.
        </p>
      ) : null}

      <ol aria-label="Revision history" className="divide-y divide-rule">
        {detail.revisions.map((revision) => {
          const isCurrent = revision.number === detail.latestRevisionNumber;
          const headingId = `revision-heading-${revision.number}`;
          const ai = revision.aiTailoring;
          const busyViewing = loadingRevisionNumber === revision.number;
          return (
            <li key={revision.number} className="px-5 py-5 sm:px-6">
              <article aria-labelledby={headingId} className="space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3
                        id={headingId}
                        className="font-serif text-lg font-semibold text-ink"
                      >
                        Revision {revision.number}
                      </h3>
                      {isCurrent ? (
                        <span className="inline-flex items-center gap-1.5 rounded-full border border-primary/40 bg-primary-soft px-2 py-0.5 font-mono text-[10px] font-medium uppercase tracking-[0.12em] text-primary">
                          <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-primary" />
                          Current Revision
                        </span>
                      ) : (
                        <span className="inline-flex items-center rounded-full border border-rule bg-surface-muted px-2 py-0.5 font-mono text-[10px] uppercase tracking-[0.12em] text-ink-muted">
                          Earlier Revision
                        </span>
                      )}
                    </div>
                    <p className="mt-1 font-mono text-[11px] text-ink-muted">
                      <time dateTime={revision.createdAt}>
                        {formatTimestamp(revision.createdAt)}
                      </time>
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      ref={(element) => {
                        if (element) {
                          compareButtonRefs.current.set(revision.number, element);
                        } else {
                          compareButtonRefs.current.delete(revision.number);
                        }
                      }}
                      variant="secondary"
                      size="sm"
                      onClick={() => onCompare(revision)}
                      disabled={!canCompare || loadingRevisionNumber !== null}
                      aria-label={`Compare Revision ${revision.number}`}
                      aria-describedby={!canCompare ? "compare-single-revision-help" : undefined}
                      title={
                        canCompare
                          ? undefined
                          : "Compare requires at least two Revisions."
                      }
                    >
                      Compare
                    </Button>
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => onView(revision)}
                      disabled={loadingRevisionNumber !== null}
                      aria-label={`View Revision ${revision.number}`}
                      aria-busy={busyViewing || undefined}
                    >
                      {busyViewing ? "Loading…" : "View"}
                    </Button>
                    <Button
                      variant={isCurrent ? "secondary" : "primary"}
                      size="sm"
                      onClick={() => onRestore(revision)}
                      disabled={isCurrent || loadingRevisionNumber !== null}
                      aria-label={`Restore Revision ${revision.number}`}
                      title={
                        isCurrent ? "The current Revision cannot be restored." : undefined
                      }
                    >
                      Restore
                    </Button>
                  </div>
                </div>

                <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-[9rem_minmax(0,1fr)]">
                  <MetaTerm>Source</MetaTerm>
                  <dd className="min-w-0 break-words text-ink">
                    {revisionSourceLabel(revision.source)}
                  </dd>

                  <MetaTerm>Pack Tier</MetaTerm>
                  <dd>
                    <TierBadge tier={revision.packTier} />
                  </dd>

                  {revision.baseRevisionNumber !== null ? (
                    <>
                      <MetaTerm>Base Revision</MetaTerm>
                      <dd className="text-ink">Revision {revision.baseRevisionNumber}</dd>
                    </>
                  ) : null}

                  <MetaTerm>AI Tailoring</MetaTerm>
                  <dd className="min-w-0 space-y-1 break-words text-ink">
                    <p>
                      <span className="font-medium">{aiOutcomeLabel(ai.outcome)}</span>
                      {" · "}Model{" "}
                      {ai.model ? (
                        <code className="rounded bg-surface-muted px-1.5 py-0.5 font-mono text-[11px] text-ink ring-1 ring-rule">
                          {ai.model}
                        </code>
                      ) : (
                        <span className="text-ink-muted">Not used</span>
                      )}
                    </p>
                    <p className="text-ink-muted">
                      Tailored Artifacts:{" "}
                      {ai.tailoredKeys.length > 0 ? (
                        <span className="font-mono text-[11px] text-ink">
                          {ai.tailoredKeys.join(", ")}
                        </span>
                      ) : (
                        <span>None</span>
                      )}
                    </p>
                    <p className={ai.fallenBackKeys.length > 0 ? "text-caution" : "text-ink-muted"}>
                      Fallen-back Artifacts:{" "}
                      {ai.fallenBackKeys.length > 0 ? (
                        <span className="font-mono text-[11px]">
                          {ai.fallenBackKeys.join(", ")}
                        </span>
                      ) : (
                        <span>None</span>
                      )}
                    </p>
                    {ai.message ? (
                      <p className="text-xs leading-relaxed text-ink-muted">{ai.message}</p>
                    ) : null}
                  </dd>
                </dl>
              </article>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
