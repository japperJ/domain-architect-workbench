"use client";

import { useEffect, useRef, useState } from "react";

import { tierLabel } from "@/domain/tier";
import type { TaskDetail } from "@/domain/types";
import { ApiClientError, apiFetch } from "./api";
import { Button } from "./Button";
import { Callout } from "./Callout";
import { Dialog } from "./Dialog";
import { revisionSourceLabel } from "./format";
import { OverrideBadge, TierBadge } from "./TierBadge";

interface AiStatusResponse {
  available: boolean;
  model: string | null;
}

type AiStatusState =
  | { status: "loading" }
  | { status: "ready"; available: boolean; model: string | null };

/** Maps a failed Regeneration response to an inline message. */
export function mapRegenerateError(error: unknown, nextRevisionNumber: number): string {
  if (error instanceof ApiClientError) {
    return error.message;
  }
  return `Could not regenerate the Output Pack as Revision ${nextRevisionNumber}. Check that the local server is running and try again.`;
}

/**
 * Accessible confirmation for Regeneration. It explains that a new Revision
 * (latest + 1) is appended from the Task's current Intake and effective Tier,
 * that earlier Revisions are kept intact, and that the Task's Intake and
 * effective Tier are not changed. The AI Tailoring checkbox appears only when
 * AI is available and is unchecked by default. Focus starts on Cancel and
 * returns to the trigger when closed; failures stay inline for retry.
 */
export function RegenerateDialog({
  detail,
  onClose,
  onRegenerated,
}: {
  detail: TaskDetail;
  onClose(): void;
  onRegenerated(updated: TaskDetail): void;
}) {
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [aiStatus, setAiStatus] = useState<AiStatusState>({ status: "loading" });
  const [aiTailoring, setAiTailoring] = useState(false);
  const cancelRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    let cancelled = false;
    apiFetch<AiStatusResponse>("/api/ai/status")
      .then((response) => {
        if (!cancelled) {
          setAiStatus({
            status: "ready",
            available: response.available === true && typeof response.model === "string",
            model: typeof response.model === "string" ? response.model : null,
          });
        }
      })
      .catch(() => {
        if (!cancelled) {
          // If status cannot be read, behave as unavailable: no toggle is shown.
          setAiStatus({ status: "ready", available: false, model: null });
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const latestRevision = detail.latestRevision;
  const nextRevisionNumber = detail.latestRevisionNumber + 1;
  const packTierDiffers = latestRevision.packTier !== detail.effectiveTier;
  const aiAvailable = aiStatus.status === "ready" && aiStatus.available;
  const aiModel = aiStatus.status === "ready" ? aiStatus.model : null;
  const aiRequested = aiAvailable && aiTailoring;

  function requestClose() {
    if (submitting) {
      return;
    }
    onClose();
  }

  async function confirmRegeneration() {
    if (submitting) {
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const updated = await apiFetch<TaskDetail>(
        `/api/tasks/${encodeURIComponent(detail.id)}/revisions`,
        {
          method: "POST",
          body: JSON.stringify({ aiTailoring: aiRequested }),
        },
      );
      setSubmitting(false);
      onRegenerated(updated);
      onClose();
    } catch (caught) {
      // The in-dialog alert is the single announcement for this failure; do not
      // duplicate it in the global live region.
      setSubmitting(false);
      setError(mapRegenerateError(caught, nextRevisionNumber));
    }
  }

  return (
    <Dialog
      open
      onClose={requestClose}
      titleId="regenerate-dialog-title"
      describedById="regenerate-dialog-description"
      initialFocusRef={cancelRef}
      dismissible={!submitting}
      busy={submitting}
      className="sm:max-w-lg"
    >
      <div className="flex items-start justify-between gap-4 border-b border-rule px-5 py-4">
        <div>
          <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-ink-muted">
            Task Workspace · Regeneration
          </p>
          <h2
            id="regenerate-dialog-title"
            className="mt-1 font-serif text-xl font-semibold text-ink"
          >
            Regenerate Revision {nextRevisionNumber}?
          </h2>
        </div>
        <Button variant="ghost" size="sm" onClick={requestClose} disabled={submitting}>
          Close
        </Button>
      </div>

      <div className="space-y-5 overflow-y-auto px-5 py-5">
        <p
          id="regenerate-dialog-description"
          className="text-sm leading-relaxed text-ink-muted"
        >
          Regenerating creates a new Revision,{" "}
          <strong className="font-semibold text-ink">
            Revision {nextRevisionNumber}
          </strong>{" "}
          (source: Regenerated), from the Task&apos;s current Intake and effective Tier:{" "}
          <strong className="font-semibold text-ink">{tierLabel(detail.effectiveTier)}</strong>. It
          rebuilds the complete Deterministic Pack for that Tier. Earlier Revisions are kept
          intact. The Task&apos;s Intake, scoring, Tier Recommendation, and effective Tier
          (including any Tier Override) are not changed.
        </p>

        <dl className="grid gap-x-4 gap-y-1.5 rounded-md border border-rule bg-surface-muted/40 px-4 py-3 text-sm sm:grid-cols-[9rem_minmax(0,1fr)]">
          <dt className="font-mono text-[10px] uppercase leading-5 tracking-[0.14em] text-ink-muted">
            Current Revision
          </dt>
          <dd className="min-w-0 break-words text-ink">
            Revision {latestRevision.number} · {revisionSourceLabel(latestRevision.source)} · Pack
            Tier: {tierLabel(latestRevision.packTier)}
          </dd>

          <dt className="font-mono text-[10px] uppercase leading-5 tracking-[0.14em] text-ink-muted">
            New Revision
          </dt>
          <dd className="text-ink">
            Revision {nextRevisionNumber} · Regenerated
          </dd>

          <dt className="font-mono text-[10px] uppercase leading-5 tracking-[0.14em] text-ink-muted">
            Effective Tier
          </dt>
          <dd>
            <span className="flex flex-wrap items-center gap-2">
              <TierBadge tier={detail.effectiveTier} />
              {detail.tierOverride ? <OverrideBadge /> : null}
            </span>
          </dd>

          <dt className="font-mono text-[10px] uppercase leading-5 tracking-[0.14em] text-ink-muted">
            AI Tailoring
          </dt>
          <dd className="min-w-0 break-words text-ink">
            {aiStatus.status === "loading" ? (
              "Checking AI availability…"
            ) : aiAvailable ? (
              <>
                Optional · Model{" "}
                <code className="rounded bg-surface px-1.5 py-0.5 font-mono text-[11px] text-ink ring-1 ring-rule">
                  {aiModel}
                </code>
              </>
            ) : (
              "Not requested · Deterministic Pack"
            )}
          </dd>
        </dl>

        {aiAvailable ? (
          <div className="rounded-md border border-rule bg-surface-muted/40 px-4 py-3">
            <label className="flex items-start gap-3">
              <input
                type="checkbox"
                checked={aiTailoring}
                onChange={(event) => setAiTailoring(event.target.checked)}
                disabled={submitting}
                aria-labelledby="regenerate-ai-tailoring-label"
                aria-describedby="regenerate-ai-tailoring-hint"
                className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
              />
              <span className="min-w-0">
                <span
                  id="regenerate-ai-tailoring-label"
                  className="block text-sm font-medium text-ink"
                >
                  AI Tailoring
                </span>
                <span
                  id="regenerate-ai-tailoring-hint"
                  className="mt-1 block text-sm leading-relaxed text-ink-muted"
                >
                  Optional. Enrich each Artifact&apos;s narrative content with the AI Provider
                  model{" "}
                  <code className="rounded bg-surface px-1.5 py-0.5 font-mono text-[11px] text-ink ring-1 ring-rule">
                    {aiModel}
                  </code>
                  . Keys, titles, required headings, and catalog order are validated and
                  preserved; any failed Artifact falls back to deterministic content. AI Tailoring
                  can take longer than a deterministic Regeneration.
                </span>
              </span>
            </label>
          </div>
        ) : null}

        {packTierDiffers ? (
          <Callout tone="caution">
            <p className="font-semibold">Pack Tier differs from the effective Tier</p>
            <p className="mt-1">
              Revision {latestRevision.number} uses pack Tier{" "}
              <strong className="font-semibold">{tierLabel(latestRevision.packTier)}</strong>, but
              the effective Tier is{" "}
              <strong className="font-semibold">{tierLabel(detail.effectiveTier)}</strong>.
              Regenerating builds the Output Pack for {tierLabel(detail.effectiveTier)}, so the
              Pack/Tier mismatch notice clears once this Regeneration succeeds.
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
          onClick={() => void confirmRegeneration()}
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
              Regenerating…
            </>
          ) : (
            `Regenerate Revision ${nextRevisionNumber}`
          )}
        </Button>
      </div>
    </Dialog>
  );
}
