// Pure retry-policy decision for the webhook delivery worker. Lives in
// its own file so unit tests can import it without dragging in the
// BullMQ queue (which opens a Redis connection at import time).
export const MAX_ATTEMPTS = 5;

export type DeliveryDecision = "delivered" | "retry" | "dead" | "no_retry";

export function decideOutcome(args: {
  status: number;
  attempt: number;
  forceFail: boolean;
  networkError: boolean;
}): DeliveryDecision {
  if (!args.forceFail && args.status >= 200 && args.status < 300) {
    return "delivered";
  }
  // 4xx → permanent rejection.
  if (
    !args.forceFail &&
    !args.networkError &&
    args.status >= 400 &&
    args.status < 500
  ) {
    return "no_retry";
  }
  if (args.attempt >= MAX_ATTEMPTS) return "dead";
  return "retry";
}
