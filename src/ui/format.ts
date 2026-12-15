import type { AiOutcome, RevisionSource } from "@/domain/types";

const timestampFormatter = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

export function formatTimestamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso;
  }
  return timestampFormatter.format(date);
}

const REVISION_SOURCES: readonly RevisionSource[] = [
  "generated",
  "regenerated",
  "edited",
  "restored",
];

const AI_OUTCOMES: readonly AiOutcome[] = [
  "not_requested",
  "applied",
  "partial_fallback",
  "fallback",
];

export function isRevisionSource(value: unknown): value is RevisionSource {
  return (
    typeof value === "string" && (REVISION_SOURCES as readonly string[]).includes(value)
  );
}

export function isAiOutcome(value: unknown): value is AiOutcome {
  return typeof value === "string" && (AI_OUTCOMES as readonly string[]).includes(value);
}

const REVISION_SOURCE_LABELS: Record<RevisionSource, string> = {
  generated: "Generated",
  regenerated: "Regenerated",
  edited: "Edited",
  restored: "Restored",
};

const AI_OUTCOME_LABELS: Record<AiOutcome, string> = {
  not_requested: "Not requested",
  applied: "Applied",
  partial_fallback: "Partially tailored with Fallback",
  fallback: "Fallback to Deterministic Pack",
};

export function revisionSourceLabel(source: RevisionSource): string {
  return REVISION_SOURCE_LABELS[source];
}

export function aiOutcomeLabel(outcome: AiOutcome): string {
  return AI_OUTCOME_LABELS[outcome];
}

/** True when AI Tailoring was requested and at least one Artifact fell back. */
export function isAiFallbackOutcome(outcome: AiOutcome): boolean {
  return outcome === "partial_fallback" || outcome === "fallback";
}
