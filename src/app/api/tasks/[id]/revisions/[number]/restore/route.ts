import { getServices } from "../../../../../_lib/container";
import { errorResponse, jsonResponse } from "../../../../../_lib/handler";

export const dynamic = "force-dynamic";

export async function POST(
  _request: Request,
  context: { params: Promise<{ id: string; number: string }> },
): Promise<Response> {
  try {
    const { id, number } = await context.params;
    const services = getServices();
    return jsonResponse(await services.restoreRevision(id, number));
  } catch (error) {
    return errorResponse(error);
  }
}
