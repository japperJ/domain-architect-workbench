export type ApiErrorCode =
  | "VALIDATION_ERROR"
  | "NOT_FOUND"
  | "AI_UNAVAILABLE"
  | "REVISION_IS_CURRENT"
  | "TASK_CHANGED"
  | "METHOD_NOT_ALLOWED"
  | "INTERNAL_ERROR";

export class ApiError extends Error {
  readonly status: number;
  readonly code: ApiErrorCode;
  readonly fields?: Record<string, string>;

  constructor(status: number, code: ApiErrorCode, message: string, fields?: Record<string, string>) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    if (fields && Object.keys(fields).length > 0) {
      this.fields = fields;
    }
  }
}

export function validationError(
  message = "The request is invalid.",
  fields?: Record<string, string>,
): ApiError {
  return new ApiError(400, "VALIDATION_ERROR", message, fields);
}

export function notFoundError(message: string): ApiError {
  return new ApiError(404, "NOT_FOUND", message);
}

export function aiUnavailableError(
  message = "AI Tailoring is not available because the AI Provider is not configured.",
): ApiError {
  return new ApiError(409, "AI_UNAVAILABLE", message);
}

export function revisionIsCurrentError(
  message = "The latest Revision cannot be restored.",
): ApiError {
  return new ApiError(409, "REVISION_IS_CURRENT", message);
}

export function methodNotAllowedError(allowed: readonly string[]): ApiError {
  return new ApiError(405, "METHOD_NOT_ALLOWED", `Method not allowed. Use ${allowed.join(", ")}.`);
}

export function taskChangedError(
  message = "The Task changed while it was being processed. Try again.",
): ApiError {
  return new ApiError(409, "TASK_CHANGED", message);
}
