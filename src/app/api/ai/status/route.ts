import { getAiStatus } from "../../_lib/container";
import { errorResponse, jsonResponse, methodNotAllowed } from "../../_lib/handler";

export const dynamic = "force-dynamic";

export async function GET(): Promise<Response> {
  try {
    return jsonResponse(getAiStatus());
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(): Promise<Response> {
  return methodNotAllowed(["GET"]);
}

export async function PUT(): Promise<Response> {
  return methodNotAllowed(["GET"]);
}

export async function PATCH(): Promise<Response> {
  return methodNotAllowed(["GET"]);
}

export async function DELETE(): Promise<Response> {
  return methodNotAllowed(["GET"]);
}
