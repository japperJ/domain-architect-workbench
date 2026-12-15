"use client";

import type { ReactNode } from "react";

import { MAX_TOTAL_SCORE, factorRatings, thresholdBandLabel } from "@/domain/scoring";
import { tierLabel } from "@/domain/tier";
import type { TaskDetail } from "@/domain/types";
import { auditEventDetails, auditEventLabel } from "./audit";
import { Button } from "./Button";
import { formatTimestamp } from "./format";
import { OverrideBadge, TierBadge } from "./TierBadge";
import { cn } from "./cn";

function SummaryRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid gap-1 sm:grid-cols-[10rem_minmax(0,1fr)] sm:gap-4">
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

function TaskDetailsPanel({ detail }: { detail: TaskDetail }) {
  const affectedSystems = detail.affectedSystems;
  return (
    <section
      aria-labelledby="overview-details-heading"
      className="min-w-0 rounded-lg border border-rule bg-surface shadow-[0_1px_0_var(--rule)]"
    >
      <div className="border-b border-rule bg-surface-muted/50 px-5 py-4">
        <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-ink-muted">Intake</p>
        <h2 id="overview-details-heading" className="mt-1 font-serif text-xl font-semibold text-ink">
          Task details
        </h2>
      </div>
      <dl className="space-y-4 px-5 py-5">
        <SummaryRow label="Title">{detail.title}</SummaryRow>
        <SummaryRow label="Raw Request">
          <p className="whitespace-pre-wrap break-words">{detail.rawRequest}</p>
        </SummaryRow>
        <SummaryRow label="Desired Outcome">
          {detail.desiredOutcome ? (
            <p className="whitespace-pre-wrap break-words">{detail.desiredOutcome}</p>
          ) : (
            <NotProvided />
          )}
        </SummaryRow>
        <SummaryRow label="Requester">
          {detail.requester ? detail.requester : <NotProvided />}
        </SummaryRow>
        <SummaryRow label="Affected Systems & Teams">
          {affectedSystems.length > 0 ? (
            <ul className="list-disc space-y-1 pl-5">
              {affectedSystems.map((entry, index) => (
                <li key={`${entry}-${index}`} className="break-words">
                  {entry}
                </li>
              ))}
            </ul>
          ) : (
            <NotProvided />
          )}
        </SummaryRow>
        <SummaryRow label="Known Constraints">
          {detail.constraints ? (
            <p className="whitespace-pre-wrap break-words">{detail.constraints}</p>
          ) : (
            <NotProvided />
          )}
        </SummaryRow>
      </dl>
      <div className="flex flex-wrap gap-x-6 gap-y-1 border-t border-rule px-5 py-3 font-mono text-[11px] text-ink-muted">
        <span>
          Created{" "}
          <time dateTime={detail.createdAt}>{formatTimestamp(detail.createdAt)}</time>
        </span>
        <span>
          Last updated{" "}
          <time dateTime={detail.updatedAt}>{formatTimestamp(detail.updatedAt)}</time>
        </span>
      </div>
    </section>
  );
}

function ScoringPanel({ detail, onChangeTier }: { detail: TaskDetail; onChangeTier(): void }) {
  const ratings = factorRatings(detail.factorScores);
  const band = thresholdBandLabel(detail.totalScore);

  return (
    <section
      aria-labelledby="overview-sizing-heading"
      className="min-w-0 rounded-lg border border-rule bg-surface shadow-[0_1px_0_var(--rule)]"
    >
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-rule bg-surface-muted/50 px-5 py-4">
        <div className="min-w-0">
          <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-ink-muted">
            Tier Scoring Model
          </p>
          <h2 id="overview-sizing-heading" className="mt-1 font-serif text-xl font-semibold text-ink">
            Right-sizing
          </h2>
        </div>
        <Button
          variant="primary"
          size="sm"
          onClick={onChangeTier}
          aria-haspopup="dialog"
          className="shrink-0"
        >
          Change tier
        </Button>
      </div>

      <div className="space-y-5 px-5 py-5">
        <div>
          <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-ink-muted">
            Total score
          </p>
          <p className="mt-1 font-serif text-4xl font-semibold tabular-nums text-ink">
            {detail.totalScore}{" "}
            <span className="font-sans text-lg font-medium text-ink-muted">
              / {MAX_TOTAL_SCORE}
            </span>
          </p>
          <p className="mt-1 text-sm text-ink-muted">
            <span className="font-mono text-[10px] uppercase tracking-[0.14em]">
              Threshold band:
            </span>{" "}
            <span className="font-medium text-ink">{band}</span>
          </p>
        </div>

        <dl className="space-y-4 border-t border-rule pt-4">
          <SummaryRow label="Tier Recommendation">
            <TierBadge tier={detail.tierRecommendation} />
          </SummaryRow>
          <SummaryRow label="Effective Tier">
            <span className="flex flex-wrap items-center gap-2">
              <TierBadge tier={detail.effectiveTier} />
              {detail.tierOverride ? <OverrideBadge /> : null}
            </span>
          </SummaryRow>
          <SummaryRow label="Tier Override">
            {detail.tierOverride ? (
              <div className="space-y-1.5">
                <p className="font-medium text-ink">
                  Active — {tierLabel(detail.tierOverride.tier)}
                </p>
                <p>
                  <span className="font-medium text-ink">Justification:</span>{" "}
                  {detail.tierOverride.justification}
                </p>
                <p className="text-xs text-ink-muted">
                  Decided{" "}
                  <time dateTime={detail.tierOverride.decidedAt}>
                    {formatTimestamp(detail.tierOverride.decidedAt)}
                  </time>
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
          <h3 className="font-mono text-[10px] uppercase tracking-[0.16em] text-ink-muted">
            Scoring Factors
          </h3>
          <ul aria-label="Scoring Factors" className="mt-3 space-y-3">
            {ratings.map((factor, index) => (
              <li key={factor.key} className="border-b border-rule pb-3 last:border-b-0 last:pb-0">
                <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                  <div className="flex min-w-0 items-baseline gap-2">
                    <span
                      aria-hidden="true"
                      className="font-mono text-[11px] tabular-nums text-ink-muted"
                    >
                      {String(index + 1).padStart(2, "0")}
                    </span>
                    <span className="font-serif text-[15px] font-medium leading-snug text-ink">
                      {factor.label}
                    </span>
                  </div>
                  <span className="shrink-0 font-mono text-xs tabular-nums text-ink">
                    {factor.rating} / 3
                  </span>
                </div>
                <div aria-hidden="true" className="mt-2 grid grid-cols-3 gap-1.5">
                  {[0, 1, 2].map((segment) => (
                    <span
                      key={segment}
                      className={cn(
                        "h-1.5 rounded-full",
                        segment < factor.rating
                          ? "bg-primary"
                          : "bg-surface-muted ring-1 ring-inset ring-rule",
                      )}
                    />
                  ))}
                </div>
                <p className="mt-1.5 text-sm leading-snug text-ink-muted">{factor.anchor}</p>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}

function AuditTrailPanel({ detail }: { detail: TaskDetail }) {
  return (
    <section
      aria-labelledby="overview-audit-heading"
      className="min-w-0 rounded-lg border border-rule bg-surface shadow-[0_1px_0_var(--rule)] lg:col-span-2"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-b border-rule bg-surface-muted/50 px-5 py-4">
        <div>
          <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-ink-muted">
            History
          </p>
          <h2 id="overview-audit-heading" className="mt-1 font-serif text-xl font-semibold text-ink">
            Audit Trail
          </h2>
        </div>
        <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-ink-muted">
          {detail.auditTrail.length} {detail.auditTrail.length === 1 ? "event" : "events"} ·
          chronological
        </span>
      </div>
      <div className="px-5 py-5 sm:px-6">
        <ol aria-label="Audit Trail timeline" className="relative space-y-5 border-l border-rule pl-5">
          {detail.auditTrail.map((event) => (
            <li key={event.id} className="relative min-w-0">
              <span
                aria-hidden="true"
                className="absolute -left-[25px] top-1.5 h-2.5 w-2.5 rounded-full border-2 border-surface bg-primary ring-1 ring-rule-strong"
              />
              <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
                <code className="rounded bg-surface-muted px-1.5 py-0.5 font-mono text-[11px] text-ink ring-1 ring-rule">
                  {event.type}
                </code>
                <span className="text-sm font-medium text-ink">
                  {auditEventLabel(event.type)}
                </span>
                <time
                  dateTime={event.timestamp}
                  className="font-mono text-[11px] text-ink-muted sm:ml-auto"
                >
                  {formatTimestamp(event.timestamp)}
                </time>
              </div>
              <div className="mt-1.5 space-y-1 text-sm leading-relaxed text-ink-muted">
                {auditEventDetails(event).map((line, index) => (
                  <p key={index} className="break-words">
                    {line.label ? (
                      <>
                        <span className="font-medium text-ink">{line.label}:</span> {line.text}
                      </>
                    ) : (
                      line.text
                    )}
                  </p>
                ))}
              </div>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

export function TaskOverview({
  detail,
  onChangeTier,
}: {
  detail: TaskDetail;
  onChangeTier(): void;
}) {
  return (
    <div className="grid items-start gap-6 lg:grid-cols-2">
      <TaskDetailsPanel detail={detail} />
      <ScoringPanel detail={detail} onChangeTier={onChangeTier} />
      <AuditTrailPanel detail={detail} />
    </div>
  );
}
