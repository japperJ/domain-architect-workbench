import { NextResponse } from "next/server";

import { ApiError, methodNotAllowedError } from "@/application/errors";

const NO_STORE_HEADERS = { "Cache-Control": "no-store" };

export function jsonResponse<T>(data: T, status = 200): NextResponse {
  return NextResponse.json(data, { status, headers: NO_STORE_HEADERS });
}

export function errorResponse(error: unknown): NextResponse {
  if (error instanceof ApiError) {
    const body: { code: string; message: string; fields?: Record<string, string> } = {
      code: error.code,
      message: error.message,
    };
    if (error.fields) {
      body.fields = error.fields;
    }
    return NextResponse.json(body, { status: error.status, headers: NO_STORE_HEADERS });
  }

  console.error("Unhandled API error", error);
  return NextResponse.json(
    { code: "INTERNAL_ERROR", message: "An unexpected error occurred." },
    { status: 500, headers: NO_STORE_HEADERS },
  );
}

export function methodNotAllowed(allowed: readonly string[]): NextResponse {
  return errorResponse(methodNotAllowedError(allowed));
}
