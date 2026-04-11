// Order saga states. The authoritative description lives in
// docs/state-machines/ORDERS_STATE_MACHINE.md — keep in sync.

export const OrderState = {
  PENDING: "pending",
  AWAITING_PAYMENT: "awaiting_payment",
  PAYMENT_PENDING: "payment_pending",
  PAYMENT_SUCCEEDED: "payment_succeeded",
  PAYMENT_FAILED: "payment_failed",
  ISSUED: "issued",
  PENDING_RESOLUTION: "pending_resolution",
  FAILED_POST_PAYMENT: "failed_post_payment",
  REFUND_REQUESTED: "refund_requested",
  REFUNDED: "refunded",
} as const;

export type OrderState = (typeof OrderState)[keyof typeof OrderState];

export const TERMINAL_STATES: ReadonlySet<OrderState> = new Set([
  OrderState.ISSUED,
  OrderState.PAYMENT_FAILED,
  OrderState.FAILED_POST_PAYMENT,
  OrderState.REFUNDED,
]);

export function isTerminal(s: string): boolean {
  return TERMINAL_STATES.has(s as OrderState);
}
