"use client";

import { useEffect, useRef, useState } from "react";

import type { ComparisonLine, ComparedArtifact, RevisionComparison } from "@/domain/revision-comparison";
import {
  artifactGroupLabel,
  type RevisionDetail,
  type TaskDetail,
} from "@/domain/types";
import { Button } from "./Button";
import { Callout } from "./Callout";
import { cn } from "./cn";
import { controlClasses } from "./Field";
import { aiOutcomeLabel, formatTimestamp, revisionSourceLabel } from "./format";
import { ErrorState, LoadingState } from "./states";
import { TierBadge } from "./TierBadge";
import {
  baseChoices,
  isAllChangesPair,
  targetChoices,
  type RevisionComparisonErrorState,
  type RevisionPair,
} from "./workspace/revisionComparisonState";

const STATUS_LABELS: Record<ComparedArtifact["status"], string> = {
  changed: "Changed",
  added: "Added",
  removed: "Removed",
  unchanged: "Unchanged",
};

const STATUS_CLASSES: Record<ComparedArtifact["status"], string> = {
  changed: "border-primary/40 bg-primary-soft text-primary",
  added: "border-success/40 bg-success-surface text-success",
  removed: "border-danger/40 bg-danger-surface text-danger",
  unchanged: "border-rule bg-surface-muted text-ink-muted",
};

export interface RevisionComparisonPanelProps {
  detail: TaskDetail;
  pair: RevisionPair;
  status: "loading" | "ready" | "error";
  comparison: RevisionComparison | null;
  baseRevision: RevisionDetail | null;
  targetRevision: RevisionDetail | null;
  error: RevisionComparisonErrorState | null;
  onBaseChange(revisionNumber: number): void;
  onTargetChange(revisionNumber: number): void;
  onAllChanges(): void;
  onBack(): void;
  onRetry(): void;
}

function RevisionContextCard({
  label,
  revision,
}: {
  label: string;
  revision: RevisionDetail;
}) {
  return (
    <div className="rounded-md border border-rule bg-surface-muted/40 px-4 py-3">
      <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-ink-muted">
        {label}
      </p>
      <p className="mt-1 font-serif text-lg font-semibold text-ink">
        Revision {revision.number}
      </p>
      <p className="mt-1 text-sm text-ink-muted">
        {revisionSourceLabel(revision.source)} ·{" "}
        <time dateTime={revision.createdAt}>{formatTimestamp(revision.createdAt)}</time>
        {revision.baseRevisionNumber !== null
          ? ` · Base Revision ${revision.baseRevisionNumber}`
          : null}
      </p>
      <p className="mt-2 flex flex-wrap items-center gap-2 text-sm text-ink-muted">
        <span>Pack Tier:</span>
        <TierBadge tier={revision.packTier} />
      </p>
      <p className="mt-1.5 break-words text-sm text-ink-muted">
        AI Tailoring:{" "}
        <span className="text-ink">{aiOutcomeLabel(revision.aiTailoring.outcome)}</span>
        {" · "}Model{" "}
        {revision.aiTailoring.model ? (
          <code className="rounded bg-surface px-1.5 py-0.5 font-mono text-[11px] text-ink ring-1 ring-rule">
            {revision.aiTailoring.model}
          </code>
        ) : (
          <span className="text-ink-muted">Not used</span>
        )}
      </p>
    </div>
  );
}

function DiffLines({ lines, title }: { lines: readonly ComparisonLine[]; title: string }) {
  return (
    <div
      role="group"
      aria-label={`Line changes for ${title}`}
      tabIndex={0}
      className="overflow-x-auto rounded-md border border-rule bg-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
    >
      <ol className="min-w-max font-mono text-xs leading-6">
        {lines.map((line, index) => {
          if (line.kind === "omitted") {
            return (
              <li
                key={`omitted-${index}`}
                className="border-y border-rule bg-surface-muted px-3 py-1.5 text-ink-muted"
              >
                … {line.count} unchanged {line.count === 1 ? "line" : "lines"} omitted
              </li>
            );
          }
          const prefix = line.kind === "added" ? "+" : line.kind === "removed" ? "−" : " ";
          const screenReaderLabel =
            line.kind === "added"
              ? "Added line: "
              : line.kind === "removed"
                ? "Removed line: "
                : null;
          return (
            <li
              key={`${line.kind}-${index}`}
              className={cn(
                "flex gap-2 px-3 py-0.5",
                line.kind === "added"
                  ? "bg-success-surface text-success"
                  : line.kind === "removed"
                    ? "bg-danger-surface text-danger"
                    : "text-ink",
              )}
            >
              {screenReaderLabel ? (
                <span className="sr-only">{screenReaderLabel}</span>
              ) : null}
              <span
                aria-hidden="true"
                className="w-4 shrink-0 select-none text-right font-semibold"
              >
                {prefix}
              </span>
              <span className="whitespace-pre">{line.text.length > 0 ? line.text : " "}</span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

function ComparisonArtifactItem({ entry }: { entry: ComparedArtifact }) {
  const [expanded, setExpanded] = useState(entry.status !== "unchanged");
  const snapshot = entry.target ?? entry.base;
  if (!snapshot) {
    return null;
  }
  const title = snapshot.title;
  const panelId = `comparison-artifact-panel-${entry.key}`;
  const headingId = `comparison-artifact-heading-${entry.key}`;
  const metadataRows: Array<{ label: string; before: string; after: string }> = [];
  if (entry.metadataChanges.title) {
    metadataRows.push({
      label: "Title",
      before: entry.metadataChanges.title.before,
      after: entry.metadataChanges.title.after,
    });
  }
  if (entry.metadataChanges.group) {
    metadataRows.push({
      label: "Group",
      before: artifactGroupLabel(entry.metadataChanges.group.before),
      after: artifactGroupLabel(entry.metadataChanges.group.after),
    });
  }
  if (entry.metadataChanges.position) {
    metadataRows.push({
      label: "Position",
      before: String(entry.metadataChanges.position.before),
      after: String(entry.metadataChanges.position.after),
    });
  }
  const showLineCounts =
    entry.status !== "unchanged" && (entry.additions > 0 || entry.deletions > 0);

  return (
    <li className="overflow-hidden rounded-md border border-rule bg-surface">
      <h3 id={headingId} className="min-w-0">
        <button
          type="button"
          aria-expanded={expanded}
          aria-controls={panelId}
          onClick={() => setExpanded((current) => !current)}
          className="flex w-full flex-wrap items-start justify-between gap-x-4 gap-y-2 bg-surface-muted/30 px-4 py-3 text-left transition-colors hover:bg-surface-muted/60 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-focus"
        >
          <span className="min-w-0">
            <span className="block font-serif text-lg font-semibold text-ink">{title}</span>
            <span className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 font-mono text-[11px] text-ink-muted">
              <code className="rounded bg-surface px-1.5 py-0.5 text-ink ring-1 ring-rule">
                {entry.key}
              </code>
              <span aria-hidden="true">·</span>
              <span>{artifactGroupLabel(snapshot.group)}</span>
              <span aria-hidden="true">·</span>
              <span>Position {snapshot.position}</span>
            </span>
          </span>
          <span className="flex shrink-0 flex-wrap items-center justify-end gap-2">
            <span
              className={cn(
                "inline-flex items-center rounded-full border px-2 py-0.5 font-mono text-[10px] font-medium uppercase tracking-[0.12em]",
                STATUS_CLASSES[entry.status],
              )}
            >
              {STATUS_LABELS[entry.status]}
            </span>
            {showLineCounts ? (
              <span className="font-mono text-[11px] text-ink-muted">
                +{entry.additions} −{entry.deletions}
              </span>
            ) : entry.status === "changed" ? (
              <span className="font-mono text-[10px] uppercase tracking-[0.12em] text-ink-muted">
                Metadata only
              </span>
            ) : null}
            <svg
              aria-hidden="true"
              viewBox="0 0 20 20"
              className={cn(
                "h-4 w-4 text-ink-muted transition-transform",
                expanded ? "rotate-180" : "",
              )}
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="m5 7.5 5 5 5-5" />
            </svg>
          </span>
        </button>
      </h3>
      {expanded ? (
        <div id={panelId} className="space-y-4 border-t border-rule px-4 py-4">
          {metadataRows.length > 0 ? (
            <div>
              <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-ink-muted">
                Artifact metadata changes
              </p>
              <dl className="mt-2 grid gap-x-4 gap-y-1 text-sm sm:grid-cols-[6rem_minmax(0,1fr)]">
                {metadataRows.map((row) => (
                  <div key={row.label} className="contents">
                    <dt className="text-ink-muted">{row.label}</dt>
                    <dd className="min-w-0 break-words text-ink">
                      <span>{row.before}</span>
                      <span aria-hidden="true"> → </span>
                      <span className="sr-only"> to </span>
                      <span>{row.after}</span>
                    </dd>
                  </div>
                ))}
              </dl>
            </div>
          ) : null}

          {entry.status === "unchanged" ? (
            <p className="text-sm text-ink-muted">No changes in this Artifact.</p>
          ) : null}

          {entry.status === "changed" && !entry.markdownChanged ? (
            <p className="text-sm text-ink-muted">
              No Markdown changes; only Artifact metadata changed.
            </p>
          ) : null}

          {entry.status === "added" && entry.lines.length === 0 ? (
            <p className="text-sm text-ink-muted">This added Artifact has no Markdown content.</p>
          ) : null}

          {entry.status === "removed" && entry.lines.length === 0 ? (
            <p className="text-sm text-ink-muted">This removed Artifact had no Markdown content.</p>
          ) : null}

          {entry.status !== "unchanged" && entry.lines.length > 0 ? (
            <DiffLines lines={entry.lines} title={title} />
          ) : null}
        </div>
      ) : null}
    </li>
  );
}

function ComparisonResults({
  comparison,
  baseRevision,
  targetRevision,
}: {
  comparison: RevisionComparison;
  baseRevision: RevisionDetail;
  targetRevision: RevisionDetail;
}) {
  const entries = [...comparison.differences, ...comparison.unchanged];

  return (
    <div className="space-y-5">
      <div className="grid gap-3 md:grid-cols-2">
        <RevisionContextCard label="Base Revision" revision={baseRevision} />
        <RevisionContextCard label="Target Revision" revision={targetRevision} />
      </div>

      <div className="rounded-md border border-rule bg-surface-muted/40 px-4 py-3">
        <dl className="grid gap-4 sm:grid-cols-[minmax(0,1.6fr)_repeat(3,minmax(0,1fr))]">
          <div>
            <dt className="font-mono text-[10px] uppercase tracking-[0.14em] text-ink-muted">
              Pack Tier
            </dt>
            <dd className="mt-1.5 flex flex-wrap items-center gap-2">
              <span className="sr-only">Before: </span>
              <TierBadge tier={comparison.basePackTier} />
              <span aria-hidden="true" className="text-ink-muted">
                →
              </span>
              <span className="sr-only">After: </span>
              <TierBadge tier={comparison.targetPackTier} />
              {comparison.tierChanged ? (
                <span className="font-mono text-[10px] font-medium uppercase tracking-[0.12em] text-caution">
                  Tier changed
                </span>
              ) : null}
            </dd>
          </div>
          <div>
            <dt className="font-mono text-[10px] uppercase tracking-[0.14em] text-ink-muted">
              Changed Artifacts
            </dt>
            <dd className="mt-1 font-serif text-2xl font-semibold text-ink">
              {comparison.counts.changed}
            </dd>
          </div>
          <div>
            <dt className="font-mono text-[10px] uppercase tracking-[0.14em] text-ink-muted">
              Added Artifacts
            </dt>
            <dd className="mt-1 font-serif text-2xl font-semibold text-ink">
              {comparison.counts.added}
            </dd>
          </div>
          <div>
            <dt className="font-mono text-[10px] uppercase tracking-[0.14em] text-ink-muted">
              Removed Artifacts
            </dt>
            <dd className="mt-1 font-serif text-2xl font-semibold text-ink">
              {comparison.counts.removed}
            </dd>
          </div>
        </dl>
      </div>

      {!comparison.hasChanges ? (
        <Callout tone="success" role="status">
          <p className="font-semibold">No changes to the Output Pack</p>
          <p className="mt-1">
            Revision {comparison.baseRevisionNumber} and Revision{" "}
            {comparison.targetRevisionNumber} have the same pack Tier and identical Artifacts.
          </p>
        </Callout>
      ) : null}

      {comparison.hasChanges && comparison.differences.length === 0 ? (
        <p className="text-sm text-ink-muted">
          No Artifacts were added, removed, or changed; only the pack Tier differs.
        </p>
      ) : null}

      <ol aria-label="Compared Artifacts" className="space-y-3">
        {entries.map((entry) => (
          <ComparisonArtifactItem key={entry.key} entry={entry} />
        ))}
      </ol>
    </div>
  );
}

/**
 * Read-only Revision Comparison mode shown inside the Revisions tab. It lets
 * the architect pick a valid older base and later target Revision, or jump to
 * the all-changes pair, and renders the cumulative net difference.
 */
export function RevisionComparisonPanel({
  detail,
  pair,
  status,
  comparison,
  baseRevision,
  targetRevision,
  error,
  onBaseChange,
  onTargetChange,
  onAllChanges,
  onBack,
  onRetry,
}: RevisionComparisonPanelProps) {
  const headingRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    headingRef.current?.focus();
  }, []);

  const bases = baseChoices(detail.revisions, pair.target);
  const targets = targetChoices(detail.revisions, pair.base);
  const allChanges = isAllChangesPair(pair, detail.latestRevisionNumber);

  return (
    <section
      aria-labelledby="revision-comparison-heading"
      className="min-w-0 rounded-lg border border-rule bg-surface shadow-[0_1px_0_var(--rule)]"
    >
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-rule bg-surface-muted/50 px-5 py-4 sm:px-6">
        <div className="min-w-0">
          <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-ink-muted">
            History
          </p>
          <h2
            id="revision-comparison-heading"
            ref={headingRef}
            tabIndex={-1}
            className="mt-1 font-serif text-xl font-semibold text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
          >
            Revision Comparison
          </h2>
          <p className="mt-1 text-sm text-ink-muted">
            Cumulative net changes from the base Revision to the target Revision.
          </p>
        </div>
        <Button variant="secondary" size="sm" onClick={onBack}>
          Back to revisions
        </Button>
      </div>

      <div className="flex flex-wrap items-end gap-3 border-b border-rule px-5 py-4 sm:px-6">
        <div className="min-w-48">
          <label
            htmlFor="comparison-base-revision"
            className="text-sm font-medium text-ink"
          >
            Base Revision
          </label>
          <select
            id="comparison-base-revision"
            value={pair.base}
            onChange={(event) => onBaseChange(Number(event.target.value))}
            className={controlClasses(false, "mt-1.5")}
          >
            {bases.map((revision) => (
              <option key={revision.number} value={revision.number}>
                Revision {revision.number} · {revisionSourceLabel(revision.source)}
              </option>
            ))}
          </select>
        </div>
        <span aria-hidden="true" className="pb-2 text-lg text-ink-muted">
          →
        </span>
        <div className="min-w-48">
          <label
            htmlFor="comparison-target-revision"
            className="text-sm font-medium text-ink"
          >
            Target Revision
          </label>
          <select
            id="comparison-target-revision"
            value={pair.target}
            onChange={(event) => onTargetChange(Number(event.target.value))}
            className={controlClasses(false, "mt-1.5")}
          >
            {targets.map((revision) => (
              <option key={revision.number} value={revision.number}>
                Revision {revision.number} · {revisionSourceLabel(revision.source)}
              </option>
            ))}
          </select>
        </div>
        <Button
          variant="secondary"
          size="sm"
          onClick={onAllChanges}
          disabled={allChanges}
          className="mb-0.5"
        >
          All changes
        </Button>
      </div>

      <div className="px-5 py-5 sm:px-6">
        {status === "loading" ? <LoadingState label="Loading Revision Comparison…" /> : null}
        {status === "error" && error ? (
          <ErrorState
            title={error.title}
            message={error.message}
            onRetry={error.retryable ? onRetry : undefined}
          />
        ) : null}
        {status === "ready" && comparison && baseRevision && targetRevision ? (
          <ComparisonResults
            key={`${comparison.baseRevisionNumber}-${comparison.targetRevisionNumber}`}
            comparison={comparison}
            baseRevision={baseRevision}
            targetRevision={targetRevision}
          />
        ) : null}
      </div>
    </section>
  );
}
