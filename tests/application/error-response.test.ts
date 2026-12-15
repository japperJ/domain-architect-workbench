import { describe, expect, it } from "vitest";

import {
  INTERNAL_ERROR_BODY,
  apiErrorBody,
  toErrorResponse,
} from "@/application/error-response";
import { ApiError, validationError } from "@/application/errors";

describe("shared API error response shaping", () => {
  it("builds the stable {code,message,fields} body for ApiError values", () => {
    const error = validationError("The Task Intake contains invalid or missing fields.", {
      title: "Title is required.",
    });
    expect(apiErrorBody(error)).toEqual({
      code: "VALIDATION_ERROR",
      message: "The Task Intake contains invalid or missing fields.",
      fields: { title: "Title is required." },
    });
    expect(toErrorResponse(error)).toEqual({
      status: 400,
      body: {
        code: "VALIDATION_ERROR",
        message: "The Task Intake contains invalid or missing fields.",
        fields: { title: "Title is required." },
      },
    });
  });

  it("omits empty fields and uses the status carried by the ApiError", () => {
    const notFound = new ApiError(404, "NOT_FOUND", 'Task "t1" was not found.');
    expect(apiErrorBody(notFound)).toEqual({
      code: "NOT_FOUND",
      message: 'Task "t1" was not found.',
    });
    expect(apiErrorBody(notFound)).not.toHaveProperty("fields");
    expect(toErrorResponse(notFound)).toEqual({
      status: 404,
      body: { code: "NOT_FOUND", message: 'Task "t1" was not found.' },
    });
  });

  it("returns null for unexpected errors so routes log and use the shared 500 body", () => {
    expect(toErrorResponse(new Error("boom"))).toBeNull();
    expect(INTERNAL_ERROR_BODY).toEqual({
      code: "INTERNAL_ERROR",
      message: "An unexpected error occurred.",
    });
  });
});
