// SLA lookup table. Pure function, no I/O. Source of truth for FileTicket
// (sets sla_ack_due_at / sla_resolve_due_at on insert) and the SLA worker
// (used implicitly via ticket fields).
//
// Times are tuned for an interview-demo "support is fast for system-filed
// failures, slower for buyer chatter" feel — tweak freely.

export type Category =
  | "buyer_inquiry"
  | "dispute"
  | "refund_failure"
  | "payment_stuck"
  | "manual_review"
  | "data_correction"
  | "tenant_provisioning_failure"
  | "other";

export type Priority = "low" | "normal" | "high" | "urgent";

export interface SlaWindow {
  ackMs: number;
  resolveMs: number;
}

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

const TABLE: Record<Priority, SlaWindow> = {
  urgent: { ackMs: 1 * HOUR, resolveMs: 4 * HOUR },
  high: { ackMs: 4 * HOUR, resolveMs: 1 * DAY },
  normal: { ackMs: 1 * DAY, resolveMs: 3 * DAY },
  low: { ackMs: 2 * DAY, resolveMs: 7 * DAY },
};

// System-filed categories are bumped one level if they came in below 'high'.
const SYSTEM_CATEGORIES = new Set<Category>([
  "refund_failure",
  "payment_stuck",
  "tenant_provisioning_failure",
]);

export function slaFor(category: Category, priority: Priority): SlaWindow {
  const effective: Priority =
    SYSTEM_CATEGORIES.has(category) && (priority === "low" || priority === "normal")
      ? "high"
      : priority;
  return TABLE[effective];
}

export function slaDueDates(
  category: Category,
  priority: Priority,
  now: Date,
): { ackDueAt: Date; resolveDueAt: Date } {
  const w = slaFor(category, priority);
  return {
    ackDueAt: new Date(now.getTime() + w.ackMs),
    resolveDueAt: new Date(now.getTime() + w.resolveMs),
  };
}
