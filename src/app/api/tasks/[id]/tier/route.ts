import { getServices } from "../../../_lib/container";
import { errorResponse, jsonResponse, readJson } from "../../../_lib/handler";

export const dynamic = "force-dynamic";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  try {
    const { id } = await context.params;
    const body = await readJson(request);
    const services = getServices();
    return jsonResponse(await services.changeTier(id, body));
  } catch (error) {
    return errorResponse(error);
  }
}
