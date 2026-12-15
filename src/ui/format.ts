import { aiOutcomeLabel, revisionSourceLabel } from "@/domain/revisionLabels";
import type { AiOutcome, RevisionSource } from "@/domain/types";

export { aiOutcomeLabel, revisionSourceLabel };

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

/** True when AI Tailoring was requested and at least one Artifact fell back. */
export function isAiFallbackOutcome(outcome: AiOutcome): boolean {
  return outcome === "partial_fallback" || outcome === "fallback";
}
