import type { ReactNode } from "react";

import {
  MAX_TOTAL_SCORE,
  factorRatings,
} from "@/domain/scoring";
import { tierLabel } from "@/domain/tier";
import {
  artifactGroupLabel,
  type ArtifactSnapshot,
  type TaskDetail,
} from "@/domain/types";
import { ArtifactPreview } from "../ArtifactPreview";
import { Callout } from "../Callout";
import { aiOutcomeLabel, formatTimestamp, revisionSourceLabel } from "../format";
import { OverrideBadge, TierBadge } from "../TierBadge";

function DetailRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid gap-1 sm:grid-cols-[12rem_minmax(0,1fr)] sm:gap-4">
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

function KeyList({ keys }: { keys: readonly string[] }) {
  if (keys.length === 0) {
    return <span className="text-ink-muted">None</span>;
  }
  return (
    <span className="space-x-1 font-mono text-[12px] text-ink">
      {keys.map((key) => (
        <code
          key={key}
          className="rounded bg-surface-muted px-1.5 py-0.5 ring-1 ring-rule"
        >
          {key}
        </code>
      ))}
    </span>
  );
}

function orderedArtifacts(artifacts: readonly ArtifactSnapshot[]): ArtifactSnapshot[] {
  return [...artifacts].sort((left, right) => left.position - right.position);
}

export function TaskReportDocument({
  detail,
  exportedAt,
  toolbar,
}: {
  detail: TaskDetail;
  exportedAt: string;
  toolbar?: ReactNode;
}) {
  const revision = detail.latestRevision;
  const artifacts = orderedArtifacts(revision.artifacts);
  const ratings = factorRatings(detail.factorScores);
  const ai = revision.aiTailoring;
  const mismatch = revision.packTier !== detail.effectiveTier;

  return (
    <div className="report-shell min-h-screen bg-paper text-ink" data-report-shell>
      {toolbar}
      <main className="report-document mx-auto w-full max-w-[210mm] px-5 py-8 sm:px-8 sm:py-10">
        <section
          aria-labelledby="report-cover-heading"
          className="report-cover rounded-lg border border-rule bg-surface p-6 shadow-[0_1px_0_var(--rule)] sm:p-8"
        >
          <p className="font-mono text-[10px] font-medium uppercase tracking-[0.2em] text-primary">
            Task Report
          </p>
          <h1
            id="report-cover-heading"
            className="mt-2 font-serif text-3xl font-semibold leading-tight tracking-tight text-ink sm:text-4xl"
          >
            {detail.title}
          </h1>

          <dl className="mt-6 space-y-3 border-t border-rule pt-5">
            <DetailRow label="Requester">
              {detail.requester ? detail.requester : <NotProvided />}
            </DetailRow>
            <DetailRow label="Effective Tier">
              <span className="flex flex-wrap items-center gap-2">
                <TierBadge tier={detail.effectiveTier} />
                <code className="rounded bg-surface-muted px-1.5 py-0.5 font-mono text-[11px] text-ink-muted ring-1 ring-rule">
                  {detail.effectiveTier}
                </code>
                {detail.tierOverride ? <OverrideBadge /> : null}
              </span>
            </DetailRow>
            <DetailRow label="Pack Tier">
              <span className="flex flex-wrap items-center gap-2">
                <TierBadge tier={revision.packTier} />
                <code className="rounded bg-surface-muted px-1.5 py-0.5 font-mono text-[11px] text-ink-muted ring-1 ring-rule">
                  {revision.packTier}
                </code>
              </span>
            </DetailRow>
            <DetailRow label="Revision">Revision {revision.number}</DetailRow>
            <DetailRow label="Revision source">
              {revisionSourceLabel(revision.source)}{" "}
              <code className="rounded bg-surface-muted px-1.5 py-0.5 font-mono text-[11px] text-ink-muted ring-1 ring-rule">
                {revision.source}
              </code>
            </DetailRow>
            <DetailRow label="Revision created">
              <time dateTime={revision.createdAt}>{formatTimestamp(revision.createdAt)}</time>
            </DetailRow>
            <DetailRow label="AI Tailoring requested">
              {ai.requested ? "Yes" : "No"}
            </DetailRow>
            <DetailRow label="AI Tailoring">
              {aiOutcomeLabel(ai.outcome)}{" "}
              <code className="rounded bg-surface-muted px-1.5 py-0.5 font-mono text-[11px] text-ink-muted ring-1 ring-rule">
                {ai.outcome}
              </code>
            </DetailRow>
            <DetailRow label="AI Tailoring model">
              {ai.model !== null ? (
                <code className="rounded bg-surface-muted px-1.5 py-0.5 font-mono text-[11px] text-ink ring-1 ring-rule">
                  {ai.model}
                </code>
              ) : (
                <span className="text-ink-muted">None</span>
              )}
            </DetailRow>
            <DetailRow label={`AI tailored Artifacts (${ai.tailoredKeys.length})`}>
              <KeyList keys={ai.tailoredKeys} />
            </DetailRow>
            <DetailRow label={`AI fallen-back Artifacts (${ai.fallenBackKeys.length})`}>
              <KeyList keys={ai.fallenBackKeys} />
            </DetailRow>
            {ai.message !== null ? (
              <DetailRow label="AI Tailoring note">{ai.message}</DetailRow>
            ) : null}
            <DetailRow label="Exported">
              <time dateTime={exportedAt}>{formatTimestamp(exportedAt)}</time>
            </DetailRow>
          </dl>
        </section>

        <section
          aria-labelledby="report-intake-heading"
          className="report-section mt-8"
        >
          <h2
            id="report-intake-heading"
            className="font-serif text-2xl font-semibold text-ink"
          >
            Intake
          </h2>
          <dl className="mt-4 space-y-4 border-t border-rule pt-4">
            <DetailRow label="Raw Request">
              <p className="whitespace-pre-wrap break-words">{detail.rawRequest}</p>
            </DetailRow>
            <DetailRow label="Desired Outcome">
              {detail.desiredOutcome ? (
                <p className="whitespace-pre-wrap break-words">{detail.desiredOutcome}</p>
              ) : (
                <NotProvided />
              )}
            </DetailRow>
            <DetailRow label="Requester">
              {detail.requester ? detail.requester : <NotProvided />}
            </DetailRow>
            <DetailRow label="Affected Systems">
              {detail.affectedSystems.length > 0 ? (
                <ul className="list-disc space-y-1 pl-5">
                  {detail.affectedSystems.map((entry, index) => (
                    <li key={`${entry}-${index}`} className="break-words">
                      {entry}
                    </li>
                  ))}
                </ul>
              ) : (
                <NotProvided />
              )}
            </DetailRow>
            <DetailRow label="Known Constraints">
              {detail.constraints ? (
                <p className="whitespace-pre-wrap break-words">{detail.constraints}</p>
              ) : (
                <NotProvided />
              )}
            </DetailRow>
            <DetailRow label="Task created">
              <time dateTime={detail.createdAt}>{formatTimestamp(detail.createdAt)}</time>
            </DetailRow>
          </dl>
        </section>

        {mismatch ? (
          <Callout
            tone="caution"
            role="status"
            ariaLabel="Output Pack Tier mismatch"
            className="report-mismatch mt-6"
          >
            <p className="font-semibold">Pack/Tier mismatch</p>
            <p className="mt-1">
              This Output Pack (Revision {revision.number}) was generated for{" "}
              <strong className="font-semibold">{tierLabel(revision.packTier)}</strong> (
              <code className="font-mono text-[11px]">{revision.packTier}</code>), while the
              Task&apos;s effective Tier is{" "}
              <strong className="font-semibold">{tierLabel(detail.effectiveTier)}</strong> (
              <code className="font-mono text-[11px]">{detail.effectiveTier}</code>). The report
              still contains the complete Revision {revision.number} Output Pack.
            </p>
          </Callout>
        ) : null}

        <section
          aria-labelledby="report-sizing-heading"
          className="report-section mt-8"
        >
          <h2
            id="report-sizing-heading"
            className="font-serif text-2xl font-semibold text-ink"
          >
            Sizing
          </h2>
          <div className="report-table-scroll mt-4 overflow-x-auto">
            <table className="report-table w-full min-w-[36rem] border-collapse text-left font-sans text-sm leading-relaxed">
              <caption className="sr-only">Scoring Factors</caption>
              <thead>
                <tr>
                  <th scope="col" className="border border-rule bg-surface-muted px-3 py-2 font-semibold text-ink">
                    Scoring Factor
                  </th>
                  <th scope="col" className="border border-rule bg-surface-muted px-3 py-2 font-semibold text-ink">
                    Rating
                  </th>
                  <th scope="col" className="border border-rule bg-surface-muted px-3 py-2 font-semibold text-ink">
                    Anchor
                  </th>
                </tr>
              </thead>
              <tbody>
                {ratings.map((factor) => (
                  <tr key={factor.key} className="align-top">
                    <th
                      scope="row"
                      className="border border-rule px-3 py-2 font-medium text-ink"
                    >
                      {factor.label}
                    </th>
                    <td className="border border-rule px-3 py-2 font-mono text-[13px] tabular-nums text-ink">
                      {factor.rating} / 3
                    </td>
                    <td className="border border-rule px-3 py-2 text-ink">
                      {factor.anchor}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <dl className="mt-5 space-y-4 border-t border-rule pt-4">
            <DetailRow label="Total score">
              <span className="font-serif text-xl font-semibold tabular-nums text-ink">
                {detail.totalScore}{" "}
                <span className="font-sans text-sm font-medium text-ink-muted">
                  / {MAX_TOTAL_SCORE}
                </span>
              </span>
            </DetailRow>
            <DetailRow label="Tier Recommendation">
              <TierBadge tier={detail.tierRecommendation} />
            </DetailRow>
            <DetailRow label="Tier Override">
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
            </DetailRow>
          </dl>
        </section>

        <section
          aria-labelledby="report-toc-heading"
          className="report-section mt-8"
        >
          <h2
            id="report-toc-heading"
            className="font-serif text-2xl font-semibold text-ink"
          >
            Table of Contents
          </h2>
          <ol
            aria-labelledby="report-toc-heading"
            className="mt-4 list-decimal space-y-1.5 border-t border-rule pt-4 pl-6 text-[15px] leading-relaxed text-ink marker:text-ink-muted"
          >
            {artifacts.map((artifact) => (
              <li key={artifact.key} className="break-words">
                <span>{artifact.title}</span> (
                <code className="rounded bg-surface-muted px-1.5 py-0.5 font-mono text-[11px] text-ink ring-1 ring-rule">
                  {artifact.key}
                </code>
                )
              </li>
            ))}
          </ol>
        </section>

        <div className="report-artifacts">
          {artifacts.map((artifact) => (
            <section
              key={artifact.key}
              aria-label={`Artifact: ${artifact.title}`}
              className="report-artifact mt-8 rounded-lg border border-rule bg-surface p-6 shadow-[0_1px_0_var(--rule)] sm:p-8"
            >
              <header className="mb-5 flex flex-wrap items-center gap-x-2.5 gap-y-1.5 border-b border-rule pb-3 font-mono text-[10px] uppercase tracking-[0.14em] text-ink-muted">
                <span>Artifact {String(artifact.position).padStart(2, "0")}</span>
                <span aria-hidden="true" className="text-rule-strong">
                  /
                </span>
                <span>{artifactGroupLabel(artifact.group)}</span>
                <span aria-hidden="true" className="text-rule-strong">
                  /
                </span>
                <span>Key</span>
                <code className="rounded bg-surface-muted px-1.5 py-0.5 normal-case tracking-normal text-ink ring-1 ring-rule">
                  {artifact.key}
                </code>
              </header>
              <ArtifactPreview markdown={artifact.markdown} />
            </section>
          ))}
        </div>
      </main>
    </div>
  );
}
