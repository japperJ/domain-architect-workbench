import { getServices } from "../_lib/container";
import { errorResponse, jsonResponse } from "../_lib/handler";

export const dynamic = "force-dynamic";

export async function GET(): Promise<Response> {
  try {
    const services = getServices();
    return jsonResponse(await services.listExamples());
  } catch (error) {
    return errorResponse(error);
  }
}
