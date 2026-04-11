// Payment intent state machine.
//
// Stripe-style: a payment_intent moves through requires_payment_method →
// processing → (succeeded | failed) and never leaves a terminal state.
// The actual transition writes happen inline in the route handlers
// (POST /v1/payment_intents/:id/confirm and POST /hosted/:id/submit) and
// in the pending_resolve worker. This module is the single source of
// truth for *which* transitions are legal so unit tests and any future
// callers can agree on the rules without re-deriving them from the
// route source.
//
// Adding a new status or a new transition? Update LEGAL_TRANSITIONS and
// the corresponding test in tests/unit/payment-state-machine.test.ts.

export type IntentStatus =
  | "requires_payment_method"
  | "processing"
  | "succeeded"
  | "failed";

export const INTENT_STATUSES: readonly IntentStatus[] = [
  "requires_payment_method",
  "processing",
  "succeeded",
  "failed",
] as const;

// from → set of legal next statuses. Terminal statuses (succeeded,
// failed) map to an empty set. requires_payment_method can short-circuit
// to a terminal state when the simulated behaviour resolves immediately
// (deterministic_success / deterministic_failure / slow_success), so
// both `processing` AND the two terminals are legal targets.
export const LEGAL_TRANSITIONS: Record<IntentStatus, readonly IntentStatus[]> =
  {
    requires_payment_method: ["processing", "succeeded", "failed"],
    processing: ["succeeded", "failed"],
    succeeded: [],
    failed: [],
  };

export function canTransition(from: IntentStatus, to: IntentStatus): boolean {
  return LEGAL_TRANSITIONS[from].includes(to);
}

export function isTerminal(status: IntentStatus): boolean {
  return status === "succeeded" || status === "failed";
}

export class IllegalTransitionError extends Error {
  constructor(from: IntentStatus, to: IntentStatus) {
    super(`illegal payment_intent transition: ${from} → ${to}`);
    this.name = "IllegalTransitionError";
  }
}

export function assertTransition(from: IntentStatus, to: IntentStatus): void {
  if (!canTransition(from, to)) throw new IllegalTransitionError(from, to);
}
