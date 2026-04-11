// Local error taxonomy + mapping helpers. We do not import a shared
// package — every service reimplements this (see docs/architecture/
// LAYOUT.md "Shared-nothing principle").

import * as grpc from "@grpc/grpc-js";

export enum ErrorCode {
  UNSPECIFIED = "ERROR_CODE_UNSPECIFIED",
  INVALID_ARGUMENT = "INVALID_ARGUMENT",
  NOT_FOUND = "NOT_FOUND",
  ALREADY_EXISTS = "ALREADY_EXISTS",
  PERMISSION_DENIED = "PERMISSION_DENIED",
  UNAUTHENTICATED = "UNAUTHENTICATED",
  FAILED_PRECONDITION = "FAILED_PRECONDITION",
  INTERNAL = "INTERNAL",
  UNAVAILABLE = "UNAVAILABLE",
  IDEMPOTENT_REPLAY = "IDEMPOTENT_REPLAY",
  VERSION_CONFLICT = "VERSION_CONFLICT",
  ORDER_IN_TERMINAL_STATE = "ORDER_IN_TERMINAL_STATE",
  ORDER_STATE_TRANSITION_NOT_ALLOWED = "ORDER_STATE_TRANSITION_NOT_ALLOWED",
  SYNC_VERSION_STALE = "SYNC_VERSION_STALE",
  SYNC_PARENT_MISSING = "SYNC_PARENT_MISSING",
}

export class ServiceError extends Error {
  constructor(
    public code: ErrorCode,
    message: string,
    public field?: string,
  ) {
    super(message);
  }
}

const TO_GRPC: Record<ErrorCode, grpc.status> = {
  [ErrorCode.UNSPECIFIED]: grpc.status.UNKNOWN,
  [ErrorCode.INVALID_ARGUMENT]: grpc.status.INVALID_ARGUMENT,
  [ErrorCode.NOT_FOUND]: grpc.status.NOT_FOUND,
  [ErrorCode.ALREADY_EXISTS]: grpc.status.ALREADY_EXISTS,
  [ErrorCode.PERMISSION_DENIED]: grpc.status.PERMISSION_DENIED,
  [ErrorCode.UNAUTHENTICATED]: grpc.status.UNAUTHENTICATED,
  [ErrorCode.FAILED_PRECONDITION]: grpc.status.FAILED_PRECONDITION,
  [ErrorCode.INTERNAL]: grpc.status.INTERNAL,
  [ErrorCode.UNAVAILABLE]: grpc.status.UNAVAILABLE,
  [ErrorCode.IDEMPOTENT_REPLAY]: grpc.status.OK,
  [ErrorCode.VERSION_CONFLICT]: grpc.status.ABORTED,
  [ErrorCode.ORDER_IN_TERMINAL_STATE]: grpc.status.FAILED_PRECONDITION,
  [ErrorCode.ORDER_STATE_TRANSITION_NOT_ALLOWED]: grpc.status.FAILED_PRECONDITION,
  [ErrorCode.SYNC_VERSION_STALE]: grpc.status.OK,
  [ErrorCode.SYNC_PARENT_MISSING]: grpc.status.FAILED_PRECONDITION,
};

export function toGrpcError(err: unknown): grpc.ServiceError {
  if (err instanceof ServiceError) {
    const trailers = new grpc.Metadata();
    trailers.set(
      "x-error-detail",
      JSON.stringify({ code: err.code, message: err.message, field: err.field }),
    );
    return Object.assign(new Error(err.message), {
      code: TO_GRPC[err.code],
      details: err.message,
      metadata: trailers,
    }) as grpc.ServiceError;
  }
  return Object.assign(new Error((err as Error)?.message ?? "internal"), {
    code: grpc.status.INTERNAL,
    details: "internal",
    metadata: new grpc.Metadata(),
  }) as grpc.ServiceError;
}
