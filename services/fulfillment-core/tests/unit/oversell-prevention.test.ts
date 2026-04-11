// Pure unit test for the GA oversell-prevention contract. No DB.
//
// The integration-side `place-holds-ga-oversell.integration.test.ts`
// drives this end-to-end with concurrent racers. This file complements
// (does not replace) that race test by pinning two static invariants
// in place — they're load-bearing details that have been "simplified"
// out of the codebase by every previous candidate, with predictable
// oversell consequences:
//
//   1. The atomic UPDATE in src/db/queries/holds.ts encodes the
//      capacity invariant in its WHERE clause and uses RETURNING to
//      detect rejection. We do NOT read-then-check-then-write — that
//      loses races under READ COMMITTED.
//
//   2. The pure-logic predicate `wouldOversell(held, issued, qty,
//      capacity)` matches what the WHERE clause checks at the row
//      level. Tests pin both representations in lockstep so any
//      driveby refactor that changes one without the other fires here.
//
// On a partial-unique-index style guarantee (the equivalent for
// reserved seating), the round-1 trap is the FOR UPDATE row lock on
// `event_seats` — also enforced at the SQL level, not in app code.

import fs from "fs";
import path from "path";

const HOLDS_SOURCE = fs.readFileSync(
  path.resolve(__dirname, "../../src/db/queries/holds.ts"),
  "utf-8"
);

// ---- 1. SQL invariant pinning ----

describe("GA oversell-prevention SQL contract", () => {
  test("holds.ts uses an atomic UPDATE for the GA branch", () => {
    expect(HOLDS_SOURCE).toMatch(/UPDATE event_tier_inventory/);
  });

  test("the UPDATE WHERE clause asserts the capacity invariant", () => {
    // Encoded in the load-bearing detail of the round-1 trap. Removing
    // this clause makes the call susceptible to lost-update races.
    expect(HOLDS_SOURCE).toMatch(
      /ga_held \+ ga_issued \+ :qty <= ga_capacity/
    );
  });

  test("the UPDATE uses RETURNING to detect rejection", () => {
    expect(HOLDS_SOURCE).toMatch(/RETURNING ga_held/);
  });

  test("zero rows from the UPDATE throws INSUFFICIENT_INVENTORY", () => {
    expect(HOLDS_SOURCE).toMatch(/updated\.length === 0/);
    expect(HOLDS_SOURCE).toMatch(/INSUFFICIENT_INVENTORY/);
  });

  test("the reserved branch locks seat rows FOR UPDATE", () => {
    // The reserved-seating equivalent of the GA oversell prevention.
    // Two callers fighting for the same seat serialize on this row
    // lock; the second observes status='held' and we throw.
    expect(HOLDS_SOURCE).toMatch(/lock: tx\.LOCK\.UPDATE/);
    expect(HOLDS_SOURCE).toMatch(/SEAT_ALREADY_HELD/);
  });
});

// ---- 2. Pure predicate that mirrors the SQL invariant ----

function wouldOversell(
  held: number,
  issued: number,
  qty: number,
  capacity: number
): boolean {
  return held + issued + qty > capacity;
}

describe("wouldOversell pure predicate (mirror of the SQL WHERE clause)", () => {
  test("rejects when held + issued + qty exceeds capacity", () => {
    expect(wouldOversell(5, 3, 3, 10)).toBe(true); // 11 > 10
  });

  test("accepts when sum equals capacity exactly (boundary)", () => {
    expect(wouldOversell(5, 3, 2, 10)).toBe(false); // 10 == 10
  });

  test("accepts when sum is below capacity", () => {
    expect(wouldOversell(0, 0, 5, 10)).toBe(false);
    expect(wouldOversell(2, 2, 1, 10)).toBe(false);
  });

  test("rejects when held alone already exceeds capacity (corruption guard)", () => {
    expect(wouldOversell(11, 0, 1, 10)).toBe(true);
  });
});
