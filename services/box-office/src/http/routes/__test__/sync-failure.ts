// Test affordance: toggle forced SyncTenant failure for e2e testing.
// Only available when NODE_ENV !== "production".
//
// POST /__test__/sync-failure { enabled: boolean }
//
// When enabled, the SyncTenant gRPC handler throws UNAVAILABLE on every
// call. The hold-expiry and crash-recovery workers are unaffected.
import { Hono } from "hono";
import env from "@env";

let forceSyncFailure = false;

export function isSyncFailureForced(): boolean {
  return forceSyncFailure;
}

export function testSyncFailureRoutes(): Hono {
  const r = new Hono();
  if (env.NODE_ENV === "production") return r;

  r.post("/__test__/sync-failure", async (c) => {
    const body = await c.req.json<{ enabled: boolean }>();
    forceSyncFailure = body.enabled;
    return c.json({ enabled: forceSyncFailure });
  });

  return r;
}
