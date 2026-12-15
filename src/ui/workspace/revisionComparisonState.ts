import type { RevisionSummary } from "@/domain/types";
import { ApiClientError } from "../api";

export interface RevisionPair {
  base: number;
  target: number;
}

export interface RevisionComparisonErrorState {
  revisionNumber: number;
  title: string;
  message: string;
  /** True when retrying the same Revision pair can reasonably succeed. */
  retryable: boolean;
}

/**
 * The pair opened by a Revision's Compare action. Revision 1 jumps to the
 * latest Revision (the all-changes view); later Revisions compare with their
 * previous Revision. A Task with one Revision has no pair to compare.
 */
export function initialComparisonPair(
  selectedRevisionNumber: number,
  latestRevisionNumber: number,
): RevisionPair | null {
  if (latestRevisionNumber < 2) {
    return null;
  }
  if (selectedRevisionNumber <= 1) {
    return { base: 1, target: latestRevisionNumber };
  }
  return { base: selectedRevisionNumber - 1, target: selectedRevisionNumber };
}

export function isAllChangesPair(pair: RevisionPair, latestRevisionNumber: number): boolean {
  return latestRevisionNumber >= 2 && pair.base === 1 && pair.target === latestRevisionNumber;
}

/** Revisions eligible as a base for the given target, oldest first. */
export function baseChoices(
  revisions: readonly RevisionSummary[],
  targetRevisionNumber: number,
): RevisionSummary[] {
  return revisions
    .filter((revision) => revision.number < targetRevisionNumber)
    .sort((left, right) => left.number - right.number);
}

/** Revisions eligible as a target for the given base, oldest first. */
export function targetChoices(
  revisions: readonly RevisionSummary[],
  baseRevisionNumber: number,
): RevisionSummary[] {
  return revisions
    .filter((revision) => revision.number > baseRevisionNumber)
    .sort((left, right) => left.number - right.number);
}

export function isValidComparisonPair(
  pair: RevisionPair,
  revisions: readonly RevisionSummary[],
): boolean {
  if (pair.base >= pair.target) {
    return false;
  }
  return (
    revisions.some((revision) => revision.number === pair.base) &&
    revisions.some((revision) => revision.number === pair.target)
  );
}

export function describeRevisionComparisonError(
  error: unknown,
  revisionNumber: number,
): RevisionComparisonErrorState {
  if (error instanceof ApiClientError) {
    if (error.status === 404) {
      return {
        revisionNumber,
        title: `Revision ${revisionNumber} was not found`,
        message: `${error.message} It may be from an outdated link; choose another Revision pair to compare.`,
        retryable: false,
      };
    }
    return {
      revisionNumber,
      title: `Could not load Revision ${revisionNumber} for comparison`,
      message: `${error.message} Try again, or choose another Revision pair.`,
      retryable: true,
    };
  }
  return {
    revisionNumber,
    title: "Could not load Revisions for comparison",
    message:
      "Check that the local server is running, then try again or choose another Revision pair.",
    retryable: true,
  };
}
