import { ApiError } from "./errors";

export interface ApiErrorBody {
  code: string;
  message: string;
  fields?: Record<string, string>;
}

export const INTERNAL_ERROR_BODY: ApiErrorBody = {
  code: "INTERNAL_ERROR",
  message: "An unexpected error occurred.",
};

/** Builds the stable JSON error body for an ApiError. */
export function apiErrorBody(error: ApiError): ApiErrorBody {
  const body: ApiErrorBody = {
    code: error.code,
    message: error.message,
  };
  if (error.fields) {
    body.fields = error.fields;
  }
  return body;
}

export interface ErrorResponsePayload {
  status: number;
  body: ApiErrorBody;
}

/**
 * Maps an ApiError to its HTTP status and JSON body; returns null for
 * unexpected errors so each route can log and respond with the shared 500 body.
 */
export function toErrorResponse(error: unknown): ErrorResponsePayload | null {
  if (!(error instanceof ApiError)) {
    return null;
  }
  return { status: error.status, body: apiErrorBody(error) };
}
