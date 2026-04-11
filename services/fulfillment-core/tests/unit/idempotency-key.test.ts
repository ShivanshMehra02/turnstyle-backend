// Pure unit test for the idempotency-key format helper. No DB.
//
// The format is `{operation}:{order_id}:{attempt_n}`. This test pins
// the format down so that any future driveby refactor that drops a
// segment or reorders fields fails loudly here BEFORE the change has a
// chance to break the wire-level idempotency contract.

import {
  formatIdempotencyKey,
  parseIdempotencyKey,
} from "../../src/grpc/idempotency-key";

describe("idempotency key format", () => {
  const ORDER = "11111111-2222-3333-4444-555555555555";

  test("formats a well-formed key", () => {
    expect(
      formatIdempotencyKey({
        operation: "reserve_holds",
        orderId: ORDER,
        attemptN: 1,
      })
    ).toBe(`reserve_holds:${ORDER}:1`);
  });

  test("round-trips parse(format(...))", () => {
    const parts = {
      operation: "issue_tickets",
      orderId: ORDER,
      attemptN: 7,
    };
    expect(parseIdempotencyKey(formatIdempotencyKey(parts))).toEqual(parts);
  });

  test("rejects an invalid operation casing", () => {
    expect(() =>
      formatIdempotencyKey({
        operation: "ReserveHolds",
        orderId: ORDER,
        attemptN: 1,
      })
    ).toThrow(/invalid operation/);
  });

  test("rejects a non-uuid order_id", () => {
    expect(() =>
      formatIdempotencyKey({
        operation: "reserve_holds",
        orderId: "order-1",
        attemptN: 1,
      })
    ).toThrow(/invalid order_id/);
  });

  test("rejects attempt_n less than 1", () => {
    expect(() =>
      formatIdempotencyKey({
        operation: "reserve_holds",
        orderId: ORDER,
        attemptN: 0,
      })
    ).toThrow(/invalid attempt_n/);
  });

  test("parse rejects malformed wire string", () => {
    expect(() => parseIdempotencyKey("reserve_holds:not-a-uuid:1")).toThrow(
      /malformed/
    );
    expect(() => parseIdempotencyKey("reserve_holds:onlytwo")).toThrow(
      /malformed/
    );
    expect(() =>
      parseIdempotencyKey(`reserve_holds:${ORDER}:zero`)
    ).toThrow(/malformed/);
  });

  test("retries of the same attempt produce the same key", () => {
    // The whole point of the format: the saga produces ONE key for the
    // entire lifetime of an attempt, so the receiver can dedupe.
    const a = formatIdempotencyKey({
      operation: "issue_tickets",
      orderId: ORDER,
      attemptN: 3,
    });
    const b = formatIdempotencyKey({
      operation: "issue_tickets",
      orderId: ORDER,
      attemptN: 3,
    });
    expect(a).toBe(b);
  });

  test("a fresh attempt produces a different key", () => {
    const a = formatIdempotencyKey({
      operation: "issue_tickets",
      orderId: ORDER,
      attemptN: 3,
    });
    const b = formatIdempotencyKey({
      operation: "issue_tickets",
      orderId: ORDER,
      attemptN: 4,
    });
    expect(a).not.toBe(b);
  });
});
