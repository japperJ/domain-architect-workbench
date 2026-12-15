import { ApiClientError } from "./api";

export interface RevisionViewErrorState {
  revisionNumber: number;
  title: string;
  message: string;
  /** True when retrying the same Revision can reasonably succeed. */
  retryable: boolean;
}

/**
 * Classifies a failed earlier-Revision fetch into a clear not-found or
 * retryable error state. Unknown Revisions (404) are not worth retrying; the
 * architect should pick another Revision from the list.
 */
export function describeRevisionViewError(
  error: unknown,
  revisionNumber: number,
): RevisionViewErrorState {
  if (error instanceof ApiClientError) {
    if (error.status === 404) {
      return {
        revisionNumber,
        title: `Revision ${revisionNumber} was not found`,
        message: `${error.message} It may be from an outdated link; choose another Revision from the list to view it.`,
        retryable: false,
      };
    }
    return {
      revisionNumber,
      title: `Could not load Revision ${revisionNumber}`,
      message: `${error.message} Try again, or choose another Revision from the list.`,
      retryable: true,
    };
  }
  return {
    revisionNumber,
    title: `Could not load Revision ${revisionNumber}`,
    message:
      "Check that the local server is running, then try again or choose another Revision from the list.",
    retryable: true,
  };
}
