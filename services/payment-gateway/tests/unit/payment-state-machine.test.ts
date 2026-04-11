// Unit: payment_intent state machine + behaviour → status mapping.
//
// REST adaptation of the post-bootstrap prompt's
// `payment-state-machine.test.ts`. Pure-function tests; no DB.
//
// Locks two related contracts:
//
// 1. The transition table in src/lib/state.ts:
//    requires_payment_method → processing | succeeded | failed
//    processing             → succeeded | failed
//    succeeded, failed       → terminal
//    Illegal transitions throw IllegalTransitionError.
//
// 2. Every behaviour from src/lib/behaviours.ts produces an
//    immediateStatus that is a legal transition from
//    requires_payment_method, AND its eventualStatus (where set) is a
//    legal transition from processing.
//
// If a future PR adds a status, both this test and src/lib/state.ts
// must be updated together — that's the point of having the table in
// one place.
import { describe, expect, test } from "bun:test";
import {
  INTENT_STATUSES,
  IllegalTransitionError,
  LEGAL_TRANSITIONS,
  assertTransition,
  canTransition,
  isTerminal,
  type IntentStatus,
} from "@/lib/state";
import { BEHAVIOURS, planBehaviour, type Behaviour } from "@/lib/behaviours";

describe("payment intent state machine", () => {
  test("legal transitions match the documented table", () => {
    const expected: Record<IntentStatus, IntentStatus[]> = {
      requires_payment_method: ["processing", "succeeded", "failed"],
      processing: ["succeeded", "failed"],
      succeeded: [],
      failed: [],
    };
    for (const from of INTENT_STATUSES) {
      expect([...LEGAL_TRANSITIONS[from]]).toEqual(expected[from]);
    }
  });

  test("canTransition returns true for legal moves and false otherwise", () => {
    expect(canTransition("requires_payment_method", "processing")).toBe(true);
    expect(canTransition("requires_payment_method", "succeeded")).toBe(true);
    expect(canTransition("requires_payment_method", "failed")).toBe(true);
    expect(canTransition("processing", "succeeded")).toBe(true);
    expect(canTransition("processing", "failed")).toBe(true);

    // No backward moves.
    expect(canTransition("processing", "requires_payment_method")).toBe(false);
    expect(canTransition("succeeded", "processing")).toBe(false);
    expect(canTransition("failed", "processing")).toBe(false);

    // Terminal → anything is illegal.
    for (const to of INTENT_STATUSES) {
      expect(canTransition("succeeded", to)).toBe(false);
      expect(canTransition("failed", to)).toBe(false);
    }

    // Self-transitions are not allowed (the table doesn't list them).
    for (const s of INTENT_STATUSES) {
      expect(canTransition(s, s)).toBe(false);
    }
  });

  test("isTerminal flags only succeeded and failed", () => {
    expect(isTerminal("requires_payment_method")).toBe(false);
    expect(isTerminal("processing")).toBe(false);
    expect(isTerminal("succeeded")).toBe(true);
    expect(isTerminal("failed")).toBe(true);
  });

  test("assertTransition throws IllegalTransitionError for bad moves", () => {
    expect(() => assertTransition("succeeded", "processing")).toThrow(
      IllegalTransitionError,
    );
    expect(() => assertTransition("failed", "succeeded")).toThrow(
      IllegalTransitionError,
    );
    expect(() => assertTransition("processing", "requires_payment_method")).toThrow(
      IllegalTransitionError,
    );
  });

  test("assertTransition is a no-op for legal moves", () => {
    expect(() =>
      assertTransition("requires_payment_method", "processing"),
    ).not.toThrow();
    expect(() => assertTransition("processing", "succeeded")).not.toThrow();
    expect(() => assertTransition("processing", "failed")).not.toThrow();
  });
});

describe("behaviour → state mapping", () => {
  // `random` is non-deterministic by design. Skip it from the
  // exhaustive table check; it's covered by tests/unit/behaviours.test.ts.
  const concreteBehaviours: Behaviour[] = BEHAVIOURS.filter(
    (b) => b !== "random",
  );

  test("every concrete behaviour resolves to a legal immediate status", () => {
    for (const b of concreteBehaviours) {
      const plan = planBehaviour(b);
      expect(canTransition("requires_payment_method", plan.immediateStatus))
        .toBe(true);
    }
  });

  test("eventualStatus (where set) is a legal transition from processing", () => {
    for (const b of concreteBehaviours) {
      const plan = planBehaviour(b);
      if (plan.eventualStatus) {
        expect(canTransition("processing", plan.eventualStatus)).toBe(true);
      }
    }
  });

  test("pending behaviours land in processing first, then a terminal", () => {
    const plan = planBehaviour("pending_then_resolve");
    expect(plan.outcome).toBe("pending");
    expect(plan.immediateStatus).toBe("processing");
    expect(plan.eventualStatus).toBeDefined();
    expect(isTerminal(plan.eventualStatus!)).toBe(true);
  });

  test("non-pending behaviours short-circuit to a terminal status", () => {
    for (const b of concreteBehaviours) {
      const plan = planBehaviour(b);
      if (plan.outcome === "pending") continue;
      expect(isTerminal(plan.immediateStatus)).toBe(true);
    }
  });
});
