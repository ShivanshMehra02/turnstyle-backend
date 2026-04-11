// Domain error taxonomy. Mirrors the ErrorCode enum in common.proto so the
// gRPC error-mapper interceptor can translate without a lookup table.
//
// Throw these from services / repositories; the interceptor catches and
// produces the matching gRPC status + ErrorDetail trailer.

import { status as grpcStatus } from '@grpc/grpc-js';

export enum ErrorCode {
  UNSPECIFIED = 0,
  INVALID_ARGUMENT = 1,
  NOT_FOUND = 2,
  ALREADY_EXISTS = 3,
  PERMISSION_DENIED = 4,
  UNAUTHENTICATED = 5,
  FAILED_PRECONDITION = 6,
  INTERNAL = 8,
  UNAVAILABLE = 9,
  IDEMPOTENT_REPLAY = 100,
  VERSION_CONFLICT = 101,
  SYNC_VERSION_STALE = 400,
  SYNC_PARENT_MISSING = 401,
}

const codeToGrpc: Record<number, number> = {
  [ErrorCode.INVALID_ARGUMENT]: grpcStatus.INVALID_ARGUMENT,
  [ErrorCode.NOT_FOUND]: grpcStatus.NOT_FOUND,
  [ErrorCode.ALREADY_EXISTS]: grpcStatus.ALREADY_EXISTS,
  [ErrorCode.PERMISSION_DENIED]: grpcStatus.PERMISSION_DENIED,
  [ErrorCode.UNAUTHENTICATED]: grpcStatus.UNAUTHENTICATED,
  [ErrorCode.FAILED_PRECONDITION]: grpcStatus.FAILED_PRECONDITION,
  [ErrorCode.INTERNAL]: grpcStatus.INTERNAL,
  [ErrorCode.UNAVAILABLE]: grpcStatus.UNAVAILABLE,
  [ErrorCode.IDEMPOTENT_REPLAY]: grpcStatus.OK,
  [ErrorCode.VERSION_CONFLICT]: grpcStatus.FAILED_PRECONDITION,
  [ErrorCode.SYNC_VERSION_STALE]: grpcStatus.FAILED_PRECONDITION,
  [ErrorCode.SYNC_PARENT_MISSING]: grpcStatus.FAILED_PRECONDITION,
};

export class DomainError extends Error {
  constructor(
    public readonly code: ErrorCode,
    message: string,
    public readonly field?: string,
  ) {
    super(message);
  }

  toGrpcStatus(): number {
    return codeToGrpc[this.code] ?? grpcStatus.UNKNOWN;
  }
}

export const notFound = (entity: string, id: string) =>
  new DomainError(ErrorCode.NOT_FOUND, `${entity} ${id} not found`);

export const versionConflict = (entity: string, expected: number, actual: number) =>
  new DomainError(
    ErrorCode.VERSION_CONFLICT,
    `${entity}: expected version ${expected}, found ${actual}`,
  );

export const invalidArgument = (msg: string, field?: string) =>
  new DomainError(ErrorCode.INVALID_ARGUMENT, msg, field);
