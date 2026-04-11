// Idempotency-key shape + attempt-counter discipline.
//
// The full attempt-counter behavior (crash mid-state, re-enter, key
// changes, was_already_* honored) is exercised end-to-end in
// tests/integration/order-flow.test.ts. These unit tests pin down the
// pure-function pieces: key formatting, hash stability, and the rule
// that two attempts at the same op produce DIFFERENT keys.

import { test, expect, describe } from "bun:test";
import { buildOpKey } from "../../src/lib/utils/idempotency";
import { hashRequest } from "../../src/lib/idempotency/store";

describe("buildOpKey", () => {
  test("formats {op}:{entity}:{attempt}", () => {
    expect(buildOpKey("reserve", "order_abc", 1)).toBe("reserve:order_abc:1");
    expect(buildOpKey("confirm", "order_xyz", 7)).toBe("confirm:order_xyz:7");
  });

  test("attempts produce distinct keys", () => {
    expect(buildOpKey("reserve", "o1", 1)).not.toBe(buildOpKey("reserve", "o1", 2));
  });

  test("ops produce distinct keys for the same entity+attempt", () => {
    expect(buildOpKey("reserve", "o1", 1)).not.toBe(buildOpKey("confirm", "o1", 1));
  });

  test("attempt-counter pattern: simulated retries form a strict sequence", () => {
    // Simulates the orchestrator re-entering a state after a crash:
    // every entry bumps last_saga_attempt, so every key is unique.
    const orderId = "order_replay";
    const attempts = [1, 2, 3, 4];
    const keys = attempts.map((n) => buildOpKey("reserve", orderId, n));
    expect(new Set(keys).size).toBe(attempts.length);
    // And the keys are monotonic so the upstream service's idempotency
    // store can use them directly.
    expect(keys).toEqual([
      "reserve:order_replay:1",
      "reserve:order_replay:2",
      "reserve:order_replay:3",
      "reserve:order_replay:4",
    ]);
  });
});

describe("hashRequest", () => {
  test("stable for identical bodies", () => {
    expect(hashRequest({ a: 1 })).toBe(hashRequest({ a: 1 }));
  });
  test("differs for different bodies", () => {
    expect(hashRequest({ a: 1 })).not.toBe(hashRequest({ a: 2 }));
  });
  test("hashes raw strings too", () => {
    expect(hashRequest("hello")).toBe(hashRequest("hello"));
    expect(hashRequest("hello")).not.toBe(hashRequest("world"));
  });
});
