// Stale-version guard for SyncTenant.
//
// Distinct from `sync-tenant-receiver-happy.integration.test.ts`: that file
// covers same-version replay (the typical reconciler retry case). This file
// covers the harder case — a v2 lands first and a delayed v1 (e.g. an
// out-of-order push from a slower identity-core node) MUST be a no-op,
// because the local row is already ahead.
//
// The post-bootstrap rules call this out as a hard requirement: incoming
// version <= local version → NOOP_STALE, never an unintentional rollback.
import { afterAll, describe, expect, test } from "bun:test";
import { syncTenant } from "../../src/grpc/service/tenant-sync-service";
import { deleteTenantData, newTenantId } from "../helpers/db";
import { serviceCtx } from "../helpers/ctx";

const tenantId = newTenantId();
afterAll(() => deleteTenantData(tenantId));

describe("syncTenant version-guard", () => {
  test("v2 wins, delayed v1 is NOOP_STALE without overwriting", async () => {
    const ctx = serviceCtx({ tenantId: "", service: "identity-core" });
    const reqCtx = {
      tenantId: "",
      actorId: "service:identity-core",
      correlationId: ctx.correlationId,
      idempotencyKey: ctx.idempotencyKey,
    };

    // v2 lands first.
    const v2 = await syncTenant(
      {
        ctx: reqCtx,
        tenant: {
          tenantId,
          displayName: "stale-test v2",
          slug: "stale-test",
          status: "active",
          version: 2,
        },
      },
      ctx,
    );
    expect(v2.ack.outcome).toBe("APPLIED");
    expect(v2.ack.localVersion).toBe(2);

    // Delayed v1 arrives — must NOT roll back the row.
    const lateV1 = await syncTenant(
      {
        ctx: reqCtx,
        tenant: {
          tenantId,
          displayName: "stale-test v1 (should be ignored)",
          slug: "stale-test",
          status: "suspended",
          version: 1,
        },
      },
      ctx,
    );
    expect(lateV1.ack.outcome).toBe("NOOP_STALE");
    // localVersion in the ack reflects the row that's actually in the DB,
    // which is still v2 — that's how identity-core knows we're already
    // ahead and stops retrying with v1.
    expect(lateV1.ack.localVersion).toBe(2);

    // And a fresh v3 still works after the stale push (the no-op didn't
    // poison the row).
    const v3 = await syncTenant(
      {
        ctx: reqCtx,
        tenant: {
          tenantId,
          displayName: "stale-test v3",
          slug: "stale-test",
          status: "active",
          version: 3,
        },
      },
      ctx,
    );
    expect(v3.ack.outcome).toBe("APPLIED");
    expect(v3.ack.localVersion).toBe(3);
  });
});
