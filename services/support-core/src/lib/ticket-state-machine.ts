// Ticket status state machine.
//
// The previous implementation accepted any string for `new_status`,
// which let an agent UI bug push a ticket from `closed` back to `open`
// or skip `in_progress` entirely. The spec
// (docs/prompts/post-bootstrap/05-support-core.md §"Tests / Unit") calls
// out `ticket-state-machine.test.ts` and an "illegal transition rejected"
// integration assertion, so the contract is now load-bearing.
//
// Allowed transitions:
//
//     open          → in_progress | waiting_user | resolved | closed
//     in_progress   → waiting_user | resolved    | closed
//     waiting_user  → in_progress  | resolved    | closed
//     resolved      → closed       | in_progress (re-open)
//     closed        → ∅            (terminal)
//
// `closed` is terminal. `resolved → in_progress` is the explicit re-open
// path. `open → resolved/closed` is allowed for the "auto-resolve before
// any agent touched it" case (e.g. duplicate buyer inquiry, the saga
// retried and the breach cleared by itself).
//
// The state machine does NOT enforce who can transition — that's the
// auth/role layer's job. It just enforces the topology.

import { IllegalTransitionError } from "./errors";

export const TICKET_STATUSES = [
  "open",
  "in_progress",
  "waiting_user",
  "resolved",
  "closed",
] as const;

export type TicketStatus = (typeof TICKET_STATUSES)[number];

const TRANSITIONS: Record<TicketStatus, ReadonlySet<TicketStatus>> = {
  open: new Set(["in_progress", "waiting_user", "resolved", "closed"]),
  in_progress: new Set(["waiting_user", "resolved", "closed"]),
  waiting_user: new Set(["in_progress", "resolved", "closed"]),
  resolved: new Set(["closed", "in_progress"]),
  closed: new Set(),
};

export function isTicketStatus(value: string): value is TicketStatus {
  return (TICKET_STATUSES as readonly string[]).includes(value);
}

/**
 * Returns true if `from → to` is in the allowed transition table.
 * No-op self-transitions (`open → open`) are NOT allowed — the caller
 * should treat that as a user error rather than silently no-op'ing
 * which would obscure UI bugs.
 */
export function canTransition(from: string, to: string): boolean {
  if (!isTicketStatus(from) || !isTicketStatus(to)) return false;
  return TRANSITIONS[from].has(to);
}

/**
 * Throws `IllegalTransitionError` (a `ValidationError` subclass) if the
 * transition is not allowed. Use this in handlers right after the
 * version-check; it ensures the bad-transition rejection happens BEFORE
 * any audit event is recorded.
 */
export function assertTransition(from: string, to: string): void {
  if (!canTransition(from, to)) {
    throw new IllegalTransitionError(from, to);
  }
}
