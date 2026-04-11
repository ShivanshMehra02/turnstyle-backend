// Application error → gRPC status mapping. Handlers throw `AppError`
// (or any error with a `code` matching `ErrorCode` from common.proto)
// and the per-handler wrapper translates them.

import * as grpc from "@grpc/grpc-js";

export type AppErrorCode =
  | "INVALID_ARGUMENT"
  | "NOT_FOUND"
  | "ALREADY_EXISTS"
  | "PERMISSION_DENIED"
  | "UNAUTHENTICATED"
  | "FAILED_PRECONDITION"
  | "INTERNAL"
  | "IDEMPOTENT_REPLAY"
  | "INSUFFICIENT_INVENTORY"
  | "SEAT_ALREADY_HELD"
  | "HOLD_EXPIRED"
  | "HOLD_NOT_FOUND"
  | "TICKET_ALREADY_REDEEMED"
  | "TICKET_REVOKED";

export class AppError extends Error {
  code: AppErrorCode;
  constructor(code: AppErrorCode, message: string) {
    super(message);
    this.code = code;
  }
}

export function toGrpcError(err: unknown): grpc.ServiceError {
  const code = (err as { code?: string })?.code;
  const message = err instanceof Error ? err.message : String(err);
  let status = grpc.status.INTERNAL;
  switch (code) {
    case "INVALID_ARGUMENT":
      status = grpc.status.INVALID_ARGUMENT;
      break;
    case "NOT_FOUND":
    case "HOLD_NOT_FOUND":
      status = grpc.status.NOT_FOUND;
      break;
    case "ALREADY_EXISTS":
    case "SEAT_ALREADY_HELD":
      status = grpc.status.ALREADY_EXISTS;
      break;
    case "PERMISSION_DENIED":
      status = grpc.status.PERMISSION_DENIED;
      break;
    case "UNAUTHENTICATED":
      status = grpc.status.UNAUTHENTICATED;
      break;
    case "FAILED_PRECONDITION":
    case "HOLD_EXPIRED":
    case "INSUFFICIENT_INVENTORY":
    case "TICKET_ALREADY_REDEEMED":
    case "TICKET_REVOKED":
      status = grpc.status.FAILED_PRECONDITION;
      break;
  }
  const trailers = new grpc.Metadata();
  if (code) trailers.add("x-error-code", String(code));
  const e = new Error(message) as grpc.ServiceError;
  e.code = status;
  e.details = message;
  e.metadata = trailers;
  return e;
}
