import { getOpenCodeSettings } from "../../_lib/container";
import { errorResponse, jsonResponse, methodNotAllowed } from "../../_lib/handler";

export const dynamic = "force-dynamic";

const ALLOWED_METHODS = ["GET"] as const;

export async function GET(): Promise<Response> {
  try {
    return jsonResponse(getOpenCodeSettings());
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(): Promise<Response> {
  return methodNotAllowed(ALLOWED_METHODS);
}

export async function PUT(): Promise<Response> {
  return methodNotAllowed(ALLOWED_METHODS);
}

export async function PATCH(): Promise<Response> {
  return methodNotAllowed(ALLOWED_METHODS);
}

export async function DELETE(): Promise<Response> {
  return methodNotAllowed(ALLOWED_METHODS);
}
