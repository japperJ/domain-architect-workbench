import type { NextApiRequest, NextApiResponse } from "next";

import { getServices } from "@/app/api/_lib/container";
import { ApiError } from "@/application/errors";

/**
 * Read-only file download for the Task's latest Revision. This endpoint uses a
 * Pages API route because Next.js App Router responses are always streamed with
 * chunked encoding, which strips an explicit Content-Length; this route sets the
 * exact byte length required by the export contract.
 */
export default async function handler(
  request: NextApiRequest,
  response: NextApiResponse,
): Promise<void> {
  if (request.method !== "GET") {
    response.setHeader("Allow", "GET");
    response.status(405).json({
      code: "METHOD_NOT_ALLOWED",
      message: "Method not allowed. Use GET.",
    });
    return;
  }

  response.setHeader("Cache-Control", "no-store");
  try {
    const rawId = request.query.id;
    const taskId = Array.isArray(rawId) ? (rawId[0] ?? "") : (rawId ?? "");
    const format = request.query.format ?? null;
    const download = await getServices().exportTask(taskId, format);
    response.setHeader("Content-Type", download.contentType);
    response.setHeader(
      "Content-Disposition",
      `attachment; filename="${download.filename}"`,
    );
    response.setHeader("Content-Length", String(download.body.byteLength));
    response.setHeader("Cache-Control", "no-store, no-transform");
    response.status(200).send(Buffer.from(download.body));
  } catch (error) {
    if (error instanceof ApiError) {
      const body: { code: string; message: string; fields?: Record<string, string> } = {
        code: error.code,
        message: error.message,
      };
      if (error.fields) {
        body.fields = error.fields;
      }
      response.status(error.status).json(body);
      return;
    }
    console.error("Unhandled export error", error);
    response
      .status(500)
      .json({ code: "INTERNAL_ERROR", message: "An unexpected error occurred." });
  }
}

