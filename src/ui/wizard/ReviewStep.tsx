"use client";

import type { ReactNode, RefObject } from "react";

import { artifactsForTier } from "@/domain/artifacts/catalog";
import { MAX_TOTAL_SCORE, SCORING_FACTORS, anchorForRating } from "@/domain/scoring";
import { tierLabel } from "@/domain/tier";
import { artifactGroupLabel } from "@/domain/types";
import { Button } from "../Button";
import { Callout } from "../Callout";
import { OverrideBadge, TierBadge } from "../TierBadge";
import { errorFieldLabel, type SizingSnapshot, type WizardDraft } from "./model";

function SummaryRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid gap-1 sm:grid-cols-[9.5rem_minmax(0,1fr)] sm:gap-4">
      <dt className="font-mono text-[10px] uppercase leading-5 tracking-[0.14em] text-ink-muted">
        {label}
      </dt>
      <dd className="min-w-0 break-words text-sm leading-relaxed text-ink">{children}</dd>
    </div>
  );
}

function NotProvided() {
  return <span className="text-ink-muted">Not provided</span>;
}

export interface ReviewStepProps {
  draft: WizardDraft;
  sizing: SizingSnapshot;
  unrenderedErrors: Array<{ key: string; message: string }>;
  generalError: string | null;
  submitting: boolean;
  headingRef: RefObject<HTMLHeadingElement | null>;
  onBack(): void;
  onCreate(): void;
}

export function ReviewStep({
  draft,
  sizing,
  unrenderedErrors,
  generalError,
  submitting,
  headingRef,
  onBack,
  onCreate,
}: ReviewStepProps) {
  const artifacts = artifactsForTier(sizing.effectiveTier);
  const desiredOutcome = draft.desiredOutcome.trim();
  const requester = draft.requester.trim();
  const constraints = draft.constraints.trim();
  const affectedSystems = draft.affectedSystems
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);

  return (
    <form
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        onCreate();
      }}
      className="space-y-6"
    >
      <div>
        <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-ink-muted">
          Step 3 of 3 · Review &amp; generate
        </p>
        <h2
          ref={headingRef}
          tabIndex={-1}
          className="mt-1 font-serif text-2xl font-semibold tracking-tight text-ink focus:outline-none"
        >
          Review &amp; generate
        </h2>
        <p className="mt-2 max-w-2xl text-sm leading-relaxed text-ink-muted">
          Confirm the Intake, the effective Tier, and the Artifacts that will be generated before
          creating the Task. Creating the Task writes Revision 1 with the complete Deterministic
          Pack for the effective Tier.
        </p>
      </div>

      {generalError ? (
        <Callout tone="error" role="alert">
          {generalError}
        </Callout>
      ) : null}

      {unrenderedErrors.length > 0 ? (
        <Callout tone="error" role="alert">
          <p className="font-semibold">The Task could not be created. Check these fields:</p>
          <ul className="mt-1.5 space-y-1">
            {unrenderedErrors.map((entry) => (
              <li key={entry.key}>
                <span className="font-semibold">{errorFieldLabel(entry.key)}:</span> {entry.message}
              </li>
            ))}
          </ul>
        </Callout>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-2">
        <section
          aria-labelledby="review-task-heading"
          className="min-w-0 rounded-lg border border-rule bg-surface shadow-[0_1px_0_var(--rule)]"
        >
          <div className="border-b border-rule bg-surface-muted/50 px-5 py-4">
            <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-ink-muted">
              Task
            </p>
            <h3 id="review-task-heading" className="mt-1 font-serif text-xl font-semibold text-ink">
              Task and Intake
            </h3>
          </div>
          <dl className="space-y-4 px-5 py-5">
            <SummaryRow label="Title">{draft.title.trim()}</SummaryRow>
            <SummaryRow label="Raw Request">
              <p className="whitespace-pre-wrap">{draft.rawRequest.trim()}</p>
            </SummaryRow>
            <SummaryRow label="Desired Outcome">
              {desiredOutcome.length > 0 ? (
                <p className="whitespace-pre-wrap">{desiredOutcome}</p>
              ) : (
                <NotProvided />
              )}
            </SummaryRow>
            <SummaryRow label="Requester">
              {requester.length > 0 ? requester : <NotProvided />}
            </SummaryRow>
            <SummaryRow label="Affected Systems & Teams">
              {affectedSystems.length > 0 ? (
                <ul className="list-disc space-y-1 pl-5">
                  {affectedSystems.map((entry, index) => (
                    <li key={`${entry}-${index}`}>{entry}</li>
                  ))}
                </ul>
              ) : (
                <NotProvided />
              )}
            </SummaryRow>
            <SummaryRow label="Known Constraints">
              {constraints.length > 0 ? (
                <p className="whitespace-pre-wrap">{constraints}</p>
              ) : (
                <NotProvided />
              )}
            </SummaryRow>
          </dl>
        </section>

        <section
          aria-labelledby="review-sizing-heading"
          className="min-w-0 rounded-lg border border-rule bg-surface shadow-[0_1px_0_var(--rule)]"
        >
          <div className="border-b border-rule bg-surface-muted/50 px-5 py-4">
            <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-ink-muted">
              Tier Scoring Model
            </p>
            <h3 id="review-sizing-heading" className="mt-1 font-serif text-xl font-semibold text-ink">
              Right-sizing
            </h3>
          </div>
          <div className="space-y-5 px-5 py-5">
            <dl className="space-y-4">
              <SummaryRow label="Total score">
                <span className="font-serif text-2xl font-semibold tabular-nums text-ink">
                  {sizing.totalScore} <span className="font-sans text-base font-medium text-ink-muted">/ {MAX_TOTAL_SCORE}</span>
                </span>
              </SummaryRow>
              <SummaryRow label="Tier Recommendation">
                <TierBadge tier={sizing.tierRecommendation} />
              </SummaryRow>
              <SummaryRow label="Effective Tier">
                <span className="flex flex-wrap items-center gap-2">
                  <TierBadge tier={sizing.effectiveTier} />
                  {sizing.override ? <OverrideBadge /> : null}
                </span>
              </SummaryRow>
              <SummaryRow label="Tier Override">
                {sizing.override ? (
                  <div>
                    <p className="font-medium text-ink">
                      {tierLabel(sizing.override.tier)}
                    </p>
                    <p className="mt-1 text-ink">
                      <span className="font-medium">Justification:</span>{" "}
                      {sizing.override.justification}
                    </p>
                  </div>
                ) : (
                  <span className="text-ink-muted">
                    None — the effective Tier follows the Tier Recommendation.
                  </span>
                )}
              </SummaryRow>
            </dl>

            <div className="border-t border-rule pt-4">
              <h4 className="font-mono text-[10px] uppercase tracking-[0.16em] text-ink-muted">
                Scoring Factors
              </h4>
              <ul className="mt-3 space-y-2.5">
                {SCORING_FACTORS.map((factor) => {
                  const rating = draft.ratings[factor.key];
                  const anchor = rating !== undefined ? anchorForRating(factor.key, rating) : "Not rated";
                  return (
                    <li
                      key={factor.key}
                      className="border-b border-rule pb-2.5 last:border-b-0 last:pb-0"
                    >
                      <div className="flex items-baseline justify-between gap-3">
                        <span className="text-sm font-medium text-ink">{factor.label}</span>
                        <span className="shrink-0 font-mono text-xs tabular-nums text-ink">
                          {rating ?? "—"} / 3
                        </span>
                      </div>
                      <p className="mt-0.5 text-sm leading-snug text-ink-muted">{anchor}</p>
                    </li>
                  );
                })}
              </ul>
            </div>
          </div>
        </section>
      </div>

      <section
        aria-labelledby="review-catalog-heading"
        className="min-w-0 rounded-lg border border-rule bg-surface shadow-[0_1px_0_var(--rule)]"
      >
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-2 border-b border-rule bg-surface-muted/50 px-5 py-4">
          <div>
            <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-ink-muted">
              Output Pack · Revision 1
            </p>
            <h3
              id="review-catalog-heading"
              className="mt-1 font-serif text-xl font-semibold text-ink"
            >
              Artifact Catalog preview
            </h3>
          </div>
          <span className="inline-flex items-center rounded-full border border-rule-strong bg-surface px-3 py-1 font-mono text-[11px] font-medium text-ink">
            {artifacts.length} Artifacts
          </span>
        </div>
        <div className="px-5 py-5">
          <p className="text-sm leading-relaxed text-ink-muted">
            The <strong className="font-medium text-ink">{tierLabel(sizing.effectiveTier)}</strong>{" "}
            Output Pack includes the following Artifacts in Artifact Catalog order.
          </p>
          {sizing.override ? (
            <p className="mt-2 text-sm leading-relaxed text-caution">
              Generated for {tierLabel(sizing.override.tier)} because of the Tier Override. Tier
              Recommendation: {tierLabel(sizing.tierRecommendation)}.
            </p>
          ) : null}
          <ol className="mt-4 divide-y divide-rule overflow-hidden rounded-md border border-rule">
            {artifacts.map((artifact) => (
              <li
                key={artifact.key}
                className="flex flex-wrap items-baseline gap-x-3 gap-y-1 px-3 py-2.5 sm:flex-nowrap"
              >
                <span
                  aria-hidden="true"
                  className="font-mono text-[11px] tabular-nums text-ink-muted"
                >
                  {String(artifact.position).padStart(2, "0")}
                </span>
                <span className="min-w-0 flex-1 font-serif text-[15px] font-medium leading-snug text-ink">
                  {artifact.title}
                </span>
                <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-ink-muted">
                  {artifactGroupLabel(artifact.group)}
                </span>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <div className="flex flex-col-reverse gap-3 border-t border-rule pt-5 sm:flex-row sm:items-center sm:justify-between">
        <Button
          variant="ghost"
          onClick={onBack}
          disabled={submitting}
          className="self-start sm:self-auto"
        >
          Back to Right-size
        </Button>
        <Button
          type="submit"
          variant="primary"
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
              Creating Task…
            </>
          ) : (
            "Create Task"
          )}
        </Button>
      </div>
    </form>
  );
}
