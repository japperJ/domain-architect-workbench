import { getServices } from "../../../../../_lib/container";
import { errorResponse, jsonResponse, readJson } from "../../../../../_lib/handler";

export const dynamic = "force-dynamic";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string; key: string }> },
): Promise<Response> {
  try {
    const { id, key } = await context.params;
    const body = await readJson(request);
    const services = getServices();
    return jsonResponse(await services.editArtifact(id, key, body));
  } catch (error) {
    return errorResponse(error);
  }
}
