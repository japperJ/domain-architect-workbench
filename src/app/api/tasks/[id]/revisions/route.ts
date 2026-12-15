import { getServices } from "../../../_lib/container";
import { errorResponse, jsonResponse, readOptionalJson } from "../../../_lib/handler";

export const dynamic = "force-dynamic";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  try {
    const { id } = await context.params;
    const body = await readOptionalJson(request);
    const services = getServices();
    return jsonResponse(await services.regenerate(id, body), 201);
  } catch (error) {
    return errorResponse(error);
  }
}
