"use client";

import { useRef, useState } from "react";

import { hasPackTierMismatch, tierLabel } from "@/domain/tier";
import type { RevisionSummary, TaskDetail } from "@/domain/types";
import { ApiClientError, apiFetch } from "./api";
import { Button } from "./Button";
import { Callout } from "./Callout";
import { Dialog } from "./Dialog";
import { aiOutcomeLabel, formatTimestamp, revisionSourceLabel } from "./format";

/** Maps a failed Restore response to an inline message. */
export function mapRestoreError(error: unknown, revisionNumber: number): string {
  if (error instanceof ApiClientError) {
    return error.message;
  }
  return `Could not restore Revision ${revisionNumber}. Check that the local server is running and try again.`;
}

/**
 * Accessible confirmation for restoring an earlier Revision. It explains that
 * Restore appends a new Revision, keeps earlier Revisions intact, and leaves
 * the Task's Intake and effective Tier unchanged. Focus starts on Cancel and
 * returns to the trigger when closed; failures stay inline for retry.
 */
export function RestoreRevisionDialog({
  detail,
  revision,
  onClose,
  onRestored,
}: {
  detail: TaskDetail;
  revision: RevisionSummary;
  onClose(): void;
  onRestored(updated: TaskDetail, sourceRevisionNumber: number): void;
}) {
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);

  const nextRevisionNumber = detail.latestRevisionNumber + 1;
  const packTierDiffers = hasPackTierMismatch(detail.effectiveTier, revision.packTier);

  function requestClose() {
    if (submitting) {
      return;
    }
    onClose();
  }

  async function confirmRestore() {
    if (submitting) {
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const updated = await apiFetch<TaskDetail>(
        `/api/tasks/${encodeURIComponent(detail.id)}/revisions/${revision.number}/restore`,
        { method: "POST" },
      );
      setSubmitting(false);
      onRestored(updated, revision.number);
      onClose();
    } catch (caught) {
      // The in-dialog alert is the single announcement for this failure; do not
      // duplicate it in the global live region.
      setSubmitting(false);
      setError(mapRestoreError(caught, revision.number));
    }
  }

  return (
    <Dialog
      open
      onClose={requestClose}
      titleId="restore-revision-dialog-title"
      describedById="restore-revision-dialog-description"
      initialFocusRef={cancelRef}
      dismissible={!submitting}
      busy={submitting}
      className="sm:max-w-lg"
    >
      <div className="flex items-start justify-between gap-4 border-b border-rule px-5 py-4">
        <div>
          <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-ink-muted">
            Revision history · Restore
          </p>
          <h2
            id="restore-revision-dialog-title"
            className="mt-1 font-serif text-xl font-semibold text-ink"
          >
            Restore Revision {revision.number}?
          </h2>
        </div>
        <Button variant="ghost" size="sm" onClick={requestClose} disabled={submitting}>
          Close
        </Button>
      </div>

      <div className="space-y-5 overflow-y-auto px-5 py-5">
        <p
          id="restore-revision-dialog-description"
          className="text-sm leading-relaxed text-ink-muted"
        >
          Restoring Revision {revision.number} creates a new Revision,{" "}
          <strong className="font-semibold text-ink">Revision {nextRevisionNumber}</strong> (source:
          Restored, Base Revision {revision.number}). It copies every Artifact from Revision{" "}
          {revision.number}, along with its pack Tier and AI Tailoring metadata. Earlier Revisions
          are kept intact. The Task&apos;s Intake, scoring, and effective Tier (including any Tier
          Override) are not changed.
        </p>

        <dl className="grid gap-x-4 gap-y-1.5 rounded-md border border-rule bg-surface-muted/40 px-4 py-3 text-sm sm:grid-cols-[8rem_minmax(0,1fr)]">
          <dt className="font-mono text-[10px] uppercase leading-5 tracking-[0.14em] text-ink-muted">
            Source Revision
          </dt>
          <dd className="text-ink">
            Revision {revision.number} · {revisionSourceLabel(revision.source)}
          </dd>

          <dt className="font-mono text-[10px] uppercase leading-5 tracking-[0.14em] text-ink-muted">
            Created
          </dt>
          <dd className="text-ink">
            <time dateTime={revision.createdAt}>{formatTimestamp(revision.createdAt)}</time>
          </dd>

          <dt className="font-mono text-[10px] uppercase leading-5 tracking-[0.14em] text-ink-muted">
            Pack Tier
          </dt>
          <dd className="text-ink">{tierLabel(revision.packTier)}</dd>

          {revision.baseRevisionNumber !== null ? (
            <>
              <dt className="font-mono text-[10px] uppercase leading-5 tracking-[0.14em] text-ink-muted">
                Base Revision
              </dt>
              <dd className="text-ink">Revision {revision.baseRevisionNumber}</dd>
            </>
          ) : null}

          <dt className="font-mono text-[10px] uppercase leading-5 tracking-[0.14em] text-ink-muted">
            AI Tailoring
          </dt>
          <dd className="min-w-0 space-y-0.5 break-words text-ink">
            <p>
              {aiOutcomeLabel(revision.aiTailoring.outcome)}
              {" · "}Model {revision.aiTailoring.model ?? "Not used"}
            </p>
            <p className="text-xs text-ink-muted">
              Tailored Artifacts:{" "}
              <span className="font-mono text-[11px] text-ink">
                {revision.aiTailoring.tailoredKeys.join(", ") || "None"}
              </span>
            </p>
            <p className="text-xs text-ink-muted">
              Fallen-back Artifacts:{" "}
              <span className="font-mono text-[11px] text-ink">
                {revision.aiTailoring.fallenBackKeys.join(", ") || "None"}
              </span>
            </p>
          </dd>
        </dl>

        {packTierDiffers ? (
          <Callout tone="caution">
            <p className="font-semibold">Pack Tier differs from the effective Tier</p>
            <p className="mt-1">
              Revision {revision.number} uses pack Tier{" "}
              <strong className="font-semibold">{tierLabel(revision.packTier)}</strong>, but the
              effective Tier is{" "}
              <strong className="font-semibold">{tierLabel(detail.effectiveTier)}</strong>. The
              restored Revision keeps the copied pack Tier, so the Output Pack Tier mismatch
              notice remains until a later Revision&apos;s pack Tier matches the effective Tier.
            </p>
          </Callout>
        ) : null}

        {error ? (
          <Callout tone="error" role="alert">
            {error}
          </Callout>
        ) : null}
      </div>

      <div className="flex flex-col-reverse gap-3 border-t border-rule px-5 py-4 sm:flex-row sm:items-center sm:justify-end">
        <Button
          ref={cancelRef}
          variant="ghost"
          onClick={requestClose}
          disabled={submitting}
          className="self-start sm:self-auto"
        >
          Cancel
        </Button>
        <Button
          variant="primary"
          onClick={() => void confirmRestore()}
          disabled={submitting}
          aria-busy={submitting || undefined}
          className="w-full sm:w-auto"
        >
          {submitting ? (
            <>
              <span
                aria-hidden="true"
                className="draft-spinner h-3.5 w-3.5 rounded-full border-2 border-primary-ink/40 border-t-primary-ink"
              />
              Restoring…
            </>
          ) : (
            `Restore Revision ${revision.number}`
          )}
        </Button>
      </div>
    </Dialog>
  );
}
