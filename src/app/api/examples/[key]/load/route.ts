import { getServices } from "../../../_lib/container";
import { errorResponse, jsonResponse } from "../../../_lib/handler";

export const dynamic = "force-dynamic";

export async function POST(
  _request: Request,
  context: { params: Promise<{ key: string }> },
): Promise<Response> {
  try {
    const { key } = await context.params;
    const services = getServices();
    const detail = await services.loadSeedExample(key);
    return jsonResponse(detail, 201);
  } catch (error) {
    return errorResponse(error);
  }
}
