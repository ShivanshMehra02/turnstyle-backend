// SyncTenant version guard, end-to-end through the gRPC server using
// the identity-core failure push helper from tests/mocks/. Drives a
// stale push and asserts the receiver returns NOOP_STALE without
// crashing or rolling back the previously-applied version.

import {
  ensureDb,
  resetSchema,
  TENANT_A,
} from "../helpers/db";
import { startTestServer, TestRig } from "../helpers/grpc";
import { startIdentityPushHelper } from "../mocks";

describe("SyncTenant version guard (wire-level)", () => {
  let rig: TestRig | null = null;
  let available = false;

  beforeAll(async () => {
    available = await ensureDb();
    if (available) rig = await startTestServer();
  });
  afterAll(async () => {
    if (rig) await rig.shutdown();
  });
  beforeEach(async () => {
    if (!available) return;
    await resetSchema();
  });

  test("happy push at version=5, then stale push at version=3 → NOOP_STALE", async () => {
    if (!available) return;

    // Drive an initial APPLIED push at version=5.
    const success = await startIdentityPushHelper("success", rig!.port);
    try {
      const applied = await success.pushTenant({
        tenant_id: TENANT_A,
        version: 5,
        display_name: "tenant-a",
        status: "active",
      });
      expect(applied.ack?.outcome).toBe("APPLIED");
      expect(Number(applied.ack?.local_version ?? 0)).toBe(5);
    } finally {
      await success.stop();
    }

    // Now drive the failure helper to push a STALE version=3.
    const failure = await startIdentityPushHelper("failure", rig!.port);
    try {
      const stale = await failure.pushStaleTenant(TENANT_A, 3);
      expect(stale.ack?.outcome).toBe("NOOP_STALE");
      // The receiver still reports the locally-stored version, which
      // is the previously-APPLIED 5. The stale push must NOT clobber.
      expect(Number(stale.ack?.local_version ?? 0)).toBe(5);
    } finally {
      await failure.stop();
    }
  });
});
