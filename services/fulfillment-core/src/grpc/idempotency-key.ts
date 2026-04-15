// Idempotency-key format helper.
//
// The canonical platform format is {op}:{entity_id}:{attempt_n}. In
// fulfillment-core, entity_id is always an order_id because every
// mutating RPC is order-scoped. We use orderId as the field name for
// clarity within this service.
//
// `operation` is a snake_case opcode (e.g. `reserve_holds`,
// `issue_tickets`, `refund_failure`). `order_id` is a UUID. `attempt_n`
// is a positive integer that the saga increments on every fresh attempt
// of the same step (a retry of the SAME attempt reuses the same key,
// which is what makes the operation idempotent).
//
// The handler-wrapper treats incoming keys as opaque strings — this
// helper exists so callers (and unit tests) have one source of truth
// for the format.

export interface IdempotencyKeyParts {
  operation: string;
  orderId: string;
  attemptN: number;
}

const OP_RX = /^[a-z][a-z0-9_]*$/;
const UUID_RX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function formatIdempotencyKey(parts: IdempotencyKeyParts): string {
  if (!OP_RX.test(parts.operation)) {
    throw new Error(`invalid operation: ${parts.operation}`);
  }
  if (!UUID_RX.test(parts.orderId)) {
    throw new Error(`invalid order_id: ${parts.orderId}`);
  }
  if (!Number.isInteger(parts.attemptN) || parts.attemptN < 1) {
    throw new Error(`invalid attempt_n: ${parts.attemptN}`);
  }
  return `${parts.operation}:${parts.orderId}:${parts.attemptN}`;
}

export function parseIdempotencyKey(key: string): IdempotencyKeyParts {
  const segs = key.split(":");
  if (segs.length !== 3) {
    throw new Error(`malformed idempotency key: ${key}`);
  }
  const [operation, orderId, attemptStr] = segs as [string, string, string];
  const attemptN = Number(attemptStr);
  if (!OP_RX.test(operation)) {
    throw new Error(`malformed operation in key: ${key}`);
  }
  if (!UUID_RX.test(orderId)) {
    throw new Error(`malformed order_id in key: ${key}`);
  }
  if (!Number.isInteger(attemptN) || attemptN < 1) {
    throw new Error(`malformed attempt_n in key: ${key}`);
  }
  return { operation, orderId, attemptN };
}
