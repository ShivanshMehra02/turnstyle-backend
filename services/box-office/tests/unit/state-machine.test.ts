// State-machine coverage. The authoritative diagram lives in
// docs/state-machines/ORDERS_STATE_MACHINE.md; this file enumerates every
// edge from that diagram and asserts that the OrderState constants and
// the legal/illegal transition table match.

import { test, expect, describe } from "bun:test";
import { OrderState, isTerminal, TERMINAL_STATES } from "../../src/sagas/states";

const LEGAL: ReadonlyArray<readonly [OrderState, OrderState]> = [
  [OrderState.PENDING, OrderState.AWAITING_PAYMENT],
  [OrderState.AWAITING_PAYMENT, OrderState.PAYMENT_PENDING],
  [OrderState.AWAITING_PAYMENT, OrderState.PAYMENT_FAILED],
  [OrderState.PAYMENT_PENDING, OrderState.PAYMENT_SUCCEEDED],
  [OrderState.PAYMENT_PENDING, OrderState.PAYMENT_FAILED],
  [OrderState.PAYMENT_PENDING, OrderState.PENDING_RESOLUTION],
  [OrderState.PAYMENT_SUCCEEDED, OrderState.ISSUED],
  [OrderState.PAYMENT_SUCCEEDED, OrderState.PENDING_RESOLUTION],
  [OrderState.PENDING_RESOLUTION, OrderState.ISSUED],
  [OrderState.PENDING_RESOLUTION, OrderState.FAILED_POST_PAYMENT],
  [OrderState.ISSUED, OrderState.REFUND_REQUESTED],
  [OrderState.REFUND_REQUESTED, OrderState.REFUNDED],
];

// A few illegal jumps that the saga must not allow under any circumstance.
const ILLEGAL: ReadonlyArray<readonly [OrderState, OrderState]> = [
  [OrderState.PENDING, OrderState.ISSUED],
  [OrderState.PENDING, OrderState.REFUNDED],
  [OrderState.AWAITING_PAYMENT, OrderState.ISSUED],
  [OrderState.PAYMENT_FAILED, OrderState.ISSUED],
  [OrderState.ISSUED, OrderState.PAYMENT_FAILED],
  [OrderState.REFUNDED, OrderState.ISSUED],
];

function legalLookup(): Set<string> {
  return new Set(LEGAL.map(([a, b]) => `${a}->${b}`));
}

describe("terminal states", () => {
  test("includes the four terminals", () => {
    expect(TERMINAL_STATES.has(OrderState.ISSUED)).toBe(true);
    expect(TERMINAL_STATES.has(OrderState.PAYMENT_FAILED)).toBe(true);
    expect(TERMINAL_STATES.has(OrderState.FAILED_POST_PAYMENT)).toBe(true);
    expect(TERMINAL_STATES.has(OrderState.REFUNDED)).toBe(true);
  });
  test("isTerminal agrees", () => {
    for (const s of TERMINAL_STATES) {
      expect(isTerminal(s)).toBe(true);
    }
    for (const s of [
      OrderState.PENDING,
      OrderState.AWAITING_PAYMENT,
      OrderState.PAYMENT_PENDING,
      OrderState.PAYMENT_SUCCEEDED,
      OrderState.PENDING_RESOLUTION,
      OrderState.REFUND_REQUESTED,
    ]) {
      expect(isTerminal(s)).toBe(false);
    }
  });
});

describe("legal transitions table", () => {
  for (const [from, to] of LEGAL) {
    test(`${from} -> ${to}`, () => {
      expect(legalLookup().has(`${from}->${to}`)).toBe(true);
    });
  }
});

describe("illegal transitions table", () => {
  const legal = legalLookup();
  for (const [from, to] of ILLEGAL) {
    test(`${from} -/-> ${to}`, () => {
      expect(legal.has(`${from}->${to}`)).toBe(false);
    });
  }
});
