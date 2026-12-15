import type { AiOutcome, RevisionSource } from "./types";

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

/** Shared display label for a Revision source, used by exports and the UI. */
export function revisionSourceLabel(source: RevisionSource): string {
  return REVISION_SOURCE_LABELS[source];
}

/** Shared display label for an AI Tailoring outcome, used by exports and the UI. */
export function aiOutcomeLabel(outcome: AiOutcome): string {
  return AI_OUTCOME_LABELS[outcome];
}
