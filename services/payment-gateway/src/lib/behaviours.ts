// Simulated payment outcomes. The hosted page and the intent creation
// endpoint both flow through here so a behaviour can be set at intent
// creation time (via X-Turnstyle-Behaviour) and optionally overridden by
// the buyer on the hosted page.
//
// See backend/docs/architecture/PAYMENTS.md for the contract.

export const BEHAVIOURS = [
  "deterministic_success",
  "deterministic_failure",
  "slow_success",
  "pending_then_resolve",
  "webhook_flake",
  "random",
] as const;

export type Behaviour = (typeof BEHAVIOURS)[number];

const NON_RANDOM: Exclude<Behaviour, "random">[] = [
  "deterministic_success",
  "deterministic_failure",
  "slow_success",
  "pending_then_resolve",
  "webhook_flake",
];

// Weighted distribution for `random`. Successes dominate; failures and
// flakes are common enough to be exercised by quick manual testing.
const RANDOM_WEIGHTS: Record<Exclude<Behaviour, "random">, number> = {
  deterministic_success: 60,
  deterministic_failure: 10,
  slow_success: 15,
  pending_then_resolve: 10,
  webhook_flake: 5,
};

export function isBehaviour(s: string | undefined | null): s is Behaviour {
  return !!s && (BEHAVIOURS as readonly string[]).includes(s);
}

export function pickBehaviour(input: string | undefined | null): Behaviour {
  if (!isBehaviour(input)) return "random";
  return input;
}

function rollRandom(): Exclude<Behaviour, "random"> {
  const total = Object.values(RANDOM_WEIGHTS).reduce((a, b) => a + b, 0);
  let n = Math.random() * total;
  for (const b of NON_RANDOM) {
    n -= RANDOM_WEIGHTS[b];
    if (n <= 0) return b;
  }
  return "deterministic_success";
}

export type BehaviourPlan = {
  // Final outcome of the intent after the hosted-page submission.
  outcome: "succeeded" | "failed" | "pending";
  // Status the intent should be set to immediately on submit. For pending
  // flows this is `processing`; the resolver job promotes it later.
  immediateStatus: "succeeded" | "failed" | "processing";
  // Eventual terminal status for pending flows.
  eventualStatus?: "succeeded" | "failed";
  // Delay (ms) before firing the webhook / resolving the pending state.
  delayMs: number;
  // Number of leading delivery attempts the worker should force-fail
  // regardless of receiver response. 0 = no flake.
  webhookFlakeAttempts: number;
};

export function planBehaviour(behaviour: Behaviour): BehaviourPlan {
  const concrete = behaviour === "random" ? rollRandom() : behaviour;
  switch (concrete) {
    case "deterministic_success":
      return {
        outcome: "succeeded",
        immediateStatus: "succeeded",
        delayMs: 0,
        webhookFlakeAttempts: 0,
      };
    case "deterministic_failure":
      return {
        outcome: "failed",
        immediateStatus: "failed",
        delayMs: 0,
        webhookFlakeAttempts: 0,
      };
    case "slow_success":
      return {
        outcome: "succeeded",
        immediateStatus: "succeeded",
        delayMs: 3_000,
        webhookFlakeAttempts: 0,
      };
    case "pending_then_resolve":
      return {
        outcome: "pending",
        immediateStatus: "processing",
        eventualStatus: "succeeded",
        delayMs: 5_000,
        webhookFlakeAttempts: 0,
      };
    case "webhook_flake":
      return {
        outcome: "succeeded",
        immediateStatus: "succeeded",
        delayMs: 0,
        webhookFlakeAttempts: 2,
      };
  }
}
