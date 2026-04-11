// Idempotency key format used for every fulfillment-core call. The
// orchestrator generates these — fulfillment-core just persists and
// looks them up.
//
// Format:  "<op>:<entity_id>:<attempt_n>"
// Example: "reserve:order_abc123:2" — second attempt at reserving holds
// for order abc123.
//
// The attempt_n is BUMPED on every state entry, so a retry after a
// crash uses a NEW key (not the old one). See docs/context/02-order-saga.md.

export function buildOpKey(op: string, entityId: string, attemptN: number): string {
  return `${op}:${entityId}:${attemptN}`;
}
