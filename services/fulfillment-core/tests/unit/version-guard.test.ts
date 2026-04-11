// Pure unit test for the state-sync version guard. No DB.
//
// The integration-side `sync-tenant-version-guard.integration.test.ts`
// (Phase 5b) drives the same rule end-to-end through the gRPC server
// using the identity-core failure helper. This file complements that
// test by pinning the predicate in isolation so any future driveby
// edit to the comparison breaks here BEFORE it ships.

import { decideVersionGuard } from "../../src/lib/version-guard";

describe("decideVersionGuard", () => {
  test("fresh entity (no local row) always applies", () => {
    expect(decideVersionGuard(1, null)).toBe("APPLY");
    expect(decideVersionGuard(99, null)).toBe("APPLY");
  });

  test("strictly greater incoming version applies", () => {
    expect(decideVersionGuard(2, 1)).toBe("APPLY");
    expect(decideVersionGuard(100, 99)).toBe("APPLY");
  });

  test("equal incoming version is NOOP_STALE", () => {
    // Important: equal is NOT an apply. Receiving an exact replay of
    // the version we already store is the most common case under
    // identity-core retries, and it must be a no-op.
    expect(decideVersionGuard(5, 5)).toBe("NOOP_STALE");
  });

  test("strictly lower incoming version is NOOP_STALE", () => {
    expect(decideVersionGuard(3, 5)).toBe("NOOP_STALE");
    expect(decideVersionGuard(1, 99)).toBe("NOOP_STALE");
  });
});
