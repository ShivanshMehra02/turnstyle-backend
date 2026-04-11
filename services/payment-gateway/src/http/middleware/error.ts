// Stripe-shaped error envelope: { error: { type, code, message } }.
import type { ErrorHandler } from "hono";
import { HTTPException } from "hono/http-exception";
import { ZodError } from "zod";
import { log } from "@/lib/log";

export const errorHandler: ErrorHandler = (err, c) => {
  if (err instanceof HTTPException) {
    return c.json(
      {
        error: {
          type: err.status === 401 ? "authentication_error" : "invalid_request_error",
          message: err.message,
        },
      },
      err.status,
    );
  }
  if (err instanceof ZodError) {
    return c.json(
      {
        error: {
          type: "invalid_request_error",
          code: "validation_failed",
          message: err.errors.map((e) => `${e.path.join(".")}: ${e.message}`).join("; "),
        },
      },
      400,
    );
  }
  log.error({ err }, "unhandled error");
  return c.json(
    { error: { type: "api_error", message: "internal error" } },
    500,
  );
};
