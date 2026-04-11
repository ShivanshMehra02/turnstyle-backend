// TenantSyncService receiver: APPLIED then NOOP_STALE on replay.
import { afterAll, describe, expect, test } from "bun:test";
import { syncTenant } from "../../src/grpc/service/tenant-sync-service";
import { deleteTenantData, newTenantId } from "../helpers/db";
import { serviceCtx } from "../helpers/ctx";

const tenantId = newTenantId();
afterAll(() => deleteTenantData(tenantId));

describe("syncTenant", () => {
  test("first apply → APPLIED, replay → NOOP_STALE", async () => {
    const ctx = serviceCtx({ tenantId: "", service: "identity-core" });
    const reqCtx = {
      tenantId: "",
      actorId: "service:identity-core",
      correlationId: ctx.correlationId,
      idempotencyKey: ctx.idempotencyKey,
    };

    const first = await syncTenant(
      {
        ctx: reqCtx,
        tenant: {
          tenantId,
          displayName: "Sync Test",
          slug: "sync-test",
          status: "active",
          version: 1,
        },
      },
      ctx,
    );
    expect(first.ack.outcome).toBe("APPLIED");
    expect(first.ack.localVersion).toBe(1);

    const replay = await syncTenant(
      {
        ctx: reqCtx,
        tenant: {
          tenantId,
          displayName: "Sync Test",
          slug: "sync-test",
          status: "active",
          version: 1,
        },
      },
      ctx,
    );
    expect(replay.ack.outcome).toBe("NOOP_STALE");
    expect(replay.ack.localVersion).toBe(1);

    const advanced = await syncTenant(
      {
        ctx: reqCtx,
        tenant: {
          tenantId,
          displayName: "Sync Test v2",
          slug: "sync-test",
          status: "active",
          version: 2,
        },
      },
      ctx,
    );
    expect(advanced.ack.outcome).toBe("APPLIED");
    expect(advanced.ack.localVersion).toBe(2);
  });
});
