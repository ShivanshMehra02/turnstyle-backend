// Hono onError mapper. Mirrors gRPC error-mapping.ts: same domain error
// classes → HTTP status codes.
import type { ErrorHandler } from "hono";
import {
  AlreadyExistsError,
  IllegalTransitionError,
  NotFoundError,
  PermissionError,
  UnauthenticatedError,
  ValidationError,
  VersionMismatchError,
} from "../../lib/errors";
import { logger } from "../../lib/logging/logger";

export const errorHandler: ErrorHandler = (err, c) => {
  const correlationId = c.get("correlationId") ?? "unknown";
  // Subclass first: IllegalTransitionError extends ValidationError so the
  // generic case below would otherwise swallow it. The dedicated 422 makes
  // it easy for the admin UI to surface a "you can't do that" message
  // distinct from a "your input was malformed" 400.
  if (err instanceof IllegalTransitionError) {
    return c.json(
      {
        code: "ILLEGAL_TRANSITION",
        message: err.message,
        field: err.field,
        correlation_id: correlationId,
      },
      422,
    );
  }
  if (err instanceof ValidationError) {
    return c.json(
      { code: "INVALID_ARGUMENT", message: err.message, field: err.field, correlation_id: correlationId },
      400,
    );
  }
  if (err instanceof UnauthenticatedError) {
    return c.json({ code: "UNAUTHENTICATED", message: err.message, correlation_id: correlationId }, 401);
  }
  if (err instanceof PermissionError) {
    return c.json({ code: "PERMISSION_DENIED", message: err.message, correlation_id: correlationId }, 403);
  }
  if (err instanceof NotFoundError) {
    return c.json({ code: "NOT_FOUND", message: err.message, correlation_id: correlationId }, 404);
  }
  if (err instanceof AlreadyExistsError) {
    return c.json({ code: "ALREADY_EXISTS", message: err.message, correlation_id: correlationId }, 409);
  }
  if (err instanceof VersionMismatchError) {
    return c.json(
      { code: "VERSION_CONFLICT", message: err.message, correlation_id: correlationId },
      412,
    );
  }
  logger.error({ err, correlation_id: correlationId }, "unhandled http error");
  return c.json({ code: "INTERNAL", message: "internal error", correlation_id: correlationId }, 500);
};
