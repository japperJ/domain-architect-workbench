import { NextResponse } from "next/server";

import { INTERNAL_ERROR_BODY, toErrorResponse } from "@/application/error-response";
import { methodNotAllowedError, validationError } from "@/application/errors";

const NO_STORE_HEADERS = { "Cache-Control": "no-store" };

export function jsonResponse<T>(data: T, status = 200): NextResponse {
  return NextResponse.json(data, { status, headers: NO_STORE_HEADERS });
}

export function errorResponse(error: unknown): NextResponse {
  const payload = toErrorResponse(error);
  if (payload) {
    return NextResponse.json(payload.body, {
      status: payload.status,
      headers: NO_STORE_HEADERS,
    });
  }

  console.error("Unhandled API error", error);
  return NextResponse.json(INTERNAL_ERROR_BODY, {
    status: 500,
    headers: NO_STORE_HEADERS,
  });
}

export function methodNotAllowed(allowed: readonly string[]): NextResponse {
  return errorResponse(methodNotAllowedError(allowed));
}

/**
 * Reads an optional JSON request body. Empty or whitespace-only bodies become
 * an empty object so endpoints with optional fields can apply defaults;
 * malformed JSON still becomes a structured 400 VALIDATION_ERROR.
 */
export async function readOptionalJson(request: Request): Promise<unknown> {
  let text: string;
  try {
    text = await request.text();
  } catch {
    throw validationError("The request body could not be read.", {
      body: "Send the request body as JSON.",
    });
  }
  if (text.trim().length === 0) {
    return {};
  }
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw validationError("The request body must be valid JSON.", {
      body: "Provide a valid JSON request body.",
    });
  }
}

/**
 * Reads and parses a JSON request body. Malformed or empty JSON becomes a
 * structured 400 VALIDATION_ERROR with a body field detail.
 */
export async function readJson(request: Request): Promise<unknown> {
  let text: string;
  try {
    text = await request.text();
  } catch {
    throw validationError("The request body could not be read.", {
      body: "Send the request body as JSON.",
    });
  }
  if (text.trim().length === 0) {
    throw validationError("The request body must be valid JSON.", {
      body: "Provide a JSON request body.",
    });
  }
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw validationError("The request body must be valid JSON.", {
      body: "Provide a valid JSON request body.",
    });
  }
}
