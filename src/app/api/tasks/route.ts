import { getServices } from "../_lib/container";
import { errorResponse, jsonResponse, readJson } from "../_lib/handler";

export const dynamic = "force-dynamic";

export async function GET(): Promise<Response> {
  try {
    const services = getServices();
    return jsonResponse(await services.listTasks());
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request: Request): Promise<Response> {
  try {
    const body = await readJson(request);
    const services = getServices();
    const detail = await services.createTask(body);
    return jsonResponse(detail, 201);
  } catch (error) {
    return errorResponse(error);
  }
}
