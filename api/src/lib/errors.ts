import type { Context } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";

// Mirrors the FastAPI error contract the Flutter app already parses:
// { error_code, message, details }.
export class ApiError extends Error {
  constructor(
    public status: ContentfulStatusCode,
    public detail: string | Record<string, unknown>,
  ) {
    super(typeof detail === "string" ? detail : String(detail.message ?? "error"));
  }
}

export const badRequest = (detail: string) => new ApiError(400, detail);
export const unauthorized = (detail: string) => new ApiError(401, detail);
export const forbidden = (detail: string) => new ApiError(403, detail);
export const notFound = (detail: string) => new ApiError(404, detail);
export const conflict = (detail: string | Record<string, unknown>) => new ApiError(409, detail);
export const unprocessable = (detail: string) => new ApiError(422, detail);

export function errorBody(err: ApiError) {
  if (typeof err.detail === "object") {
    return {
      error_code: String(err.detail.error_code ?? "HTTP_ERROR"),
      message: String(err.detail.message ?? "An error occurred"),
      details: err.detail,
    };
  }
  return { error_code: "HTTP_ERROR", message: err.detail, details: null };
}

export function validationBody(issues: unknown) {
  return {
    error_code: "VALIDATION_ERROR",
    message: "Request validation failed",
    details: issues,
  };
}

export function handleError(err: Error, c: Context) {
  if (err instanceof ApiError) {
    return c.json(errorBody(err), err.status);
  }
  console.error(
    JSON.stringify({
      level: "error",
      event: "unhandled_exception",
      error: err.message,
      path: c.req.path,
      request_id: c.get("requestId"),
    }),
  );
  return c.json(
    {
      error_code: "INTERNAL_SERVER_ERROR",
      message: "An unexpected error occurred. Please try again.",
    },
    500,
  );
}
