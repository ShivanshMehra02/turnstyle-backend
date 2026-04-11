// Domain error classes. Both the gRPC error-mapping interceptor and the
// Hono error middleware import these and translate to status codes. The
// query layer throws them; handlers should not catch them — let them bubble
// to the wrapper.
//
// Mapping (see docs/architecture/GRPC_CONVENTIONS.md):
//   ValidationError       → INVALID_ARGUMENT / 400
//   NotFoundError         → NOT_FOUND        / 404
//   PermissionError       → PERMISSION_DENIED / 403
//   UnauthenticatedError  → UNAUTHENTICATED  / 401
//   VersionMismatchError  → FAILED_PRECONDITION / 412
//   AlreadyExistsError    → ALREADY_EXISTS   / 409
//   IdempotencyReplay     → OK with original result; never thrown, returned

export class ValidationError extends Error {
  constructor(message: string, public field?: string) {
    super(message);
    this.name = "ValidationError";
  }
}

export class NotFoundError extends Error {
  constructor(message = "not found") {
    super(message);
    this.name = "NotFoundError";
  }
}

export class PermissionError extends Error {
  constructor(message = "permission denied") {
    super(message);
    this.name = "PermissionError";
  }
}

export class UnauthenticatedError extends Error {
  constructor(message = "unauthenticated") {
    super(message);
    this.name = "UnauthenticatedError";
  }
}

export class VersionMismatchError extends Error {
  constructor(public expected: number, public actual: number) {
    super(`version conflict: expected ${expected}, actual ${actual}`);
    this.name = "VersionMismatchError";
  }
}

export class AlreadyExistsError extends Error {
  constructor(message = "already exists") {
    super(message);
    this.name = "AlreadyExistsError";
  }
}

/**
 * Ticket status transition rejected by the state machine. Maps to
 * INVALID_ARGUMENT (gRPC) / 422 (HTTP). Extends ValidationError so anything
 * downstream that handles ValidationError generically still catches it; the
 * mappers special-case it for the dedicated detail code.
 */
export class IllegalTransitionError extends ValidationError {
  constructor(public from: string, public to: string) {
    super(`illegal ticket status transition: ${from} → ${to}`, "new_status");
    this.name = "IllegalTransitionError";
  }
}
