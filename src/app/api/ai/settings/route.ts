import {
  clearAiSettings,
  getAiSettings,
  saveAiSettings,
} from "../../_lib/container";
import {
  errorResponse,
  jsonResponse,
  methodNotAllowed,
  readJson,
} from "../../_lib/handler";

export const dynamic = "force-dynamic";

const ALLOWED_METHODS = ["GET", "PUT", "DELETE"] as const;

export async function GET(): Promise<Response> {
  try {
    return jsonResponse(getAiSettings());
  } catch (error) {
    return errorResponse(error);
  }
}

export async function PUT(request: Request): Promise<Response> {
  try {
    const body = await readJson(request);
    return jsonResponse(saveAiSettings(body));
  } catch (error) {
    return errorResponse(error);
  }
}

export async function DELETE(): Promise<Response> {
  try {
    return jsonResponse(clearAiSettings());
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(): Promise<Response> {
  return methodNotAllowed(ALLOWED_METHODS);
}

export async function PATCH(): Promise<Response> {
  return methodNotAllowed(ALLOWED_METHODS);
}
