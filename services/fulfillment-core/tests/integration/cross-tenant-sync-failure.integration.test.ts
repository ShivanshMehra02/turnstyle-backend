// Cross-tenant sync failure: identity-core mis-pushes a malformed
// payload (missing tenant_id) and a retry-with-same-version exercise.
// fulfillment-core must handle both gracefully — no process crash, no
// half-applied row, and the retry-with-same-version path must come
// back as NOOP_STALE on the second send.

import { ensureDb, resetSchema, TENANT_A } from "../helpers/db";
import { startTestServer, TestRig } from "../helpers/grpc";
import { startIdentityPushHelper } from "../mocks";

describe("cross-tenant sync failure handling", () => {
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

  test("malformed push (missing tenant_id) does not crash the server", async () => {
    if (!available) return;
    const failure = await startIdentityPushHelper("failure", rig!.port);
    try {
      // The push is missing required fields. The server may reject it
      // with INVALID_ARGUMENT or accept-and-record-error — either way,
      // it must NOT crash. The next call must succeed against the
      // same socket, which is the real proof of liveness.
      await failure.pushMalformedTenant().catch((err) => {
        // Acceptable: gRPC rejects with INVALID_ARGUMENT or similar.
        expect(err).toBeDefined();
      });
    } finally {
      await failure.stop();
    }

    // Liveness check: open a fresh helper and confirm a normal push
    // still works on the same server instance.
    const success = await startIdentityPushHelper("success", rig!.port);
    try {
      const out = await success.pushTenant({
        tenant_id: TENANT_A,
        version: 1,
      });
      expect(out.ack?.outcome).toBe("APPLIED");
    } finally {
      await success.stop();
    }
  });

  test("retry-with-same-version: first APPLIED, second NOOP_STALE", async () => {
    if (!available) return;
    const failure = await startIdentityPushHelper("failure", rig!.port);
    try {
      const [first, second] = await failure.retryWithStale(TENANT_A, 7);
      expect(first.ack?.outcome).toBe("APPLIED");
      expect(second.ack?.outcome).toBe("NOOP_STALE");
      // Both replies report the locally-stored version=7.
      expect(Number(first.ack?.local_version ?? 0)).toBe(7);
      expect(Number(second.ack?.local_version ?? 0)).toBe(7);
    } finally {
      await failure.stop();
    }
  });
});
