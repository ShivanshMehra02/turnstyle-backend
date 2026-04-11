// Translate domain errors → gRPC ServiceError. The wrap() composer below
// catches every thrown error from a handler and runs it through this.
import { status as Status, type ServiceError } from "@grpc/grpc-js";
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
import { buildErrorTrailer } from "../utils/error-detail";

export function toServiceError(
  err: unknown,
  correlationId: string,
): ServiceError {
  let code = Status.INTERNAL;
  let message = "internal error";
  let detailCode = "INTERNAL";
  let field: string | undefined;

  // Order matters: IllegalTransitionError extends ValidationError, so it
  // must be checked first to get the dedicated detail code.
  if (err instanceof IllegalTransitionError) {
    code = Status.INVALID_ARGUMENT;
    detailCode = "ILLEGAL_TRANSITION";
    message = err.message;
    field = err.field;
  } else if (err instanceof ValidationError) {
    code = Status.INVALID_ARGUMENT;
    detailCode = "INVALID_ARGUMENT";
    message = err.message;
    field = err.field;
  } else if (err instanceof NotFoundError) {
    code = Status.NOT_FOUND;
    detailCode = "NOT_FOUND";
    message = err.message;
  } else if (err instanceof PermissionError) {
    code = Status.PERMISSION_DENIED;
    detailCode = "PERMISSION_DENIED";
    message = err.message;
  } else if (err instanceof UnauthenticatedError) {
    code = Status.UNAUTHENTICATED;
    detailCode = "UNAUTHENTICATED";
    message = err.message;
  } else if (err instanceof VersionMismatchError) {
    code = Status.FAILED_PRECONDITION;
    detailCode = "VERSION_CONFLICT";
    message = err.message;
  } else if (err instanceof AlreadyExistsError) {
    code = Status.ALREADY_EXISTS;
    detailCode = "ALREADY_EXISTS";
    message = err.message;
  } else if (
    typeof err === "object" &&
    err !== null &&
    "code" in err &&
    (err as { code: string }).code === "23505" // pg unique_violation
  ) {
    code = Status.ALREADY_EXISTS;
    detailCode = "ALREADY_EXISTS";
    message = "unique constraint violation";
  } else {
    logger.error({ err, correlation_id: correlationId }, "unhandled handler error");
  }

  const trailer = buildErrorTrailer({
    code: detailCode,
    message,
    field,
    correlationId,
  });
  const e: ServiceError = Object.assign(new Error(message), {
    name: "ServiceError",
    code,
    details: message,
    metadata: trailer,
  });
  return e;
}
