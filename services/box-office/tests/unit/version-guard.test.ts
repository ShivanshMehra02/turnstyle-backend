// Pure-function unit tests for the upsert-iff-newer rule that all
// state-sync receivers implement. The integration counterpart hits the
// real TenantSyncService against Postgres; this file pins the
// pure-function behavior so a regression in the comparison logic shows
// up at the unit layer instead of as a flaky integration failure.
//
// The rule, restated:
//   * If we have no local row, APPLY (the incoming version becomes
//     local).
//   * If we have a local row whose version is strictly less than the
//     incoming version, APPLY.
//   * Otherwise (>= local), NOOP_STALE — re-acks the existing version
//     so identity-core knows we already have something at least that
//     fresh.
//
// proto-loader exposes int64 fields as STRINGS under longs:String, so
// the helper coerces both inputs through Number(). These tests pass
// both numeric and string inputs to confirm the coercion holds.

import { test, expect, describe } from "bun:test";
import { decideVersionGuard } from "../../src/grpc/service/tenantSyncService";

describe("decideVersionGuard", () => {
  test("no local row: incoming wins", () => {
    expect(decideVersionGuard(null, 1)).toEqual({ outcome: "APPLIED", reportedVersion: 1 });
    expect(decideVersionGuard(undefined, 5)).toEqual({
      outcome: "APPLIED",
      reportedVersion: 5,
    });
  });

  test("local strictly older: APPLIED with incoming version", () => {
    expect(decideVersionGuard(1, 2)).toEqual({ outcome: "APPLIED", reportedVersion: 2 });
    expect(decideVersionGuard(99, 100)).toEqual({
      outcome: "APPLIED",
      reportedVersion: 100,
    });
  });

  test("local equal: NOOP_STALE with local version (NOT incoming)", () => {
    // Equal-or-greater is the load-bearing edge case: a re-delivery of
    // the same projection version must NOT touch the row. Re-acking
    // the local version is what tells identity-core "we're already
    // current".
    expect(decideVersionGuard(7, 7)).toEqual({ outcome: "NOOP_STALE", reportedVersion: 7 });
  });

  test("local strictly newer: NOOP_STALE with local version", () => {
    // Out-of-order delivery: identity-core retried with a stale
    // version after we already saw a fresher one. The receiver MUST
    // ignore it; otherwise the projection regresses.
    expect(decideVersionGuard(10, 3)).toEqual({
      outcome: "NOOP_STALE",
      reportedVersion: 10,
    });
  });

  test("string inputs (proto-loader longs:String) are coerced", () => {
    // proto-loader delivers int64 fields as strings; the helper must
    // accept them transparently.
    expect(decideVersionGuard("4", "5")).toEqual({
      outcome: "APPLIED",
      reportedVersion: 5,
    });
    expect(decideVersionGuard("10", "3")).toEqual({
      outcome: "NOOP_STALE",
      reportedVersion: 10,
    });
    expect(decideVersionGuard("7", "7")).toEqual({
      outcome: "NOOP_STALE",
      reportedVersion: 7,
    });
  });

  test("missing incoming defaults to 0 (worst case = NOOP if any local row exists)", () => {
    // Defensive: a malformed payload with no version should not blow
    // up the receiver. We treat it as version=0; if any local row
    // exists, that's noop.
    expect(decideVersionGuard(1, undefined)).toEqual({
      outcome: "NOOP_STALE",
      reportedVersion: 1,
    });
  });

  test("simulated re-delivery sequence is monotonic-safe", () => {
    // Drives the rule across a four-message sequence the way
    // identity-core might retry: v1 fresh, v1 redelivery, v2 fresh,
    // v1 stale. Final state must be v=2.
    let local: number | null = null;
    const inputs = [1, 1, 2, 1];
    const outcomes: Array<"APPLIED" | "NOOP_STALE"> = [];
    for (const incoming of inputs) {
      const v = decideVersionGuard(local, incoming);
      outcomes.push(v.outcome);
      if (v.outcome === "APPLIED") local = v.reportedVersion;
    }
    expect(outcomes).toEqual(["APPLIED", "NOOP_STALE", "APPLIED", "NOOP_STALE"]);
    expect(local).toBe(2);
  });
});
