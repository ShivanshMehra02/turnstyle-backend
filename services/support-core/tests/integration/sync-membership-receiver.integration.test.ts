// SyncMembership receiver: covers the placeholder-user-creation path and
// the version-guard for the membership-as-role projection.
//
// Receiver behavior summary (see grpc/service/tenant-sync-service.ts):
//   * If user row doesn't exist: create a placeholder at version 0 under
//     `withTenantBoundSystemContext(req.tenantId)`, then upsert the
//     membership-as-role.
//   * If user row exists: bind to the user's existing tenant and upsert
//     the membership.
//
// Both paths run under tenant-bound RLS — the upsert's WITH CHECK is the
// safety net against a misrouted push.
import { afterAll, describe, expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import { syncMembership } from "../../src/grpc/service/tenant-sync-service";
import { deleteTenantData, newTenantId, seedTenant } from "../helpers/db";
import { serviceCtx } from "../helpers/ctx";

const tenantId = newTenantId();

afterAll(() => deleteTenantData(tenantId));

describe("syncMembership", () => {
  test("first push creates placeholder user + applies membership", async () => {
    await seedTenant(tenantId);
    const ctx = serviceCtx({ tenantId: "", service: "identity-core" });
    const reqCtx = {
      tenantId: "",
      actorId: "service:identity-core",
      correlationId: ctx.correlationId,
      idempotencyKey: ctx.idempotencyKey,
    };
    const userId = randomUUID();

    const ack = await syncMembership(
      {
        ctx: reqCtx,
        membership: {
          membershipId: randomUUID(),
          tenantId,
          userId,
          roles: ["agent"],
          version: 1,
          revoked: false,
        },
      },
      ctx,
    );
    expect(ack.ack.outcome).toBe("APPLIED");
    expect(ack.ack.localVersion).toBe(1);
  });

  test("stale version is a no-op (later push wins)", async () => {
    const ctx = serviceCtx({ tenantId: "", service: "identity-core" });
    const reqCtx = {
      tenantId: "",
      actorId: "service:identity-core",
      correlationId: ctx.correlationId,
      idempotencyKey: ctx.idempotencyKey,
    };
    const userId = randomUUID();

    // v3 lands first.
    const v3 = await syncMembership(
      {
        ctx: reqCtx,
        membership: {
          membershipId: randomUUID(),
          tenantId,
          userId,
          roles: ["admin"],
          version: 3,
          revoked: false,
        },
      },
      ctx,
    );
    expect(v3.ack.outcome).toBe("APPLIED");
    expect(v3.ack.localVersion).toBe(3);

    // Delayed v2 → NOOP_STALE without rolling back.
    const lateV2 = await syncMembership(
      {
        ctx: reqCtx,
        membership: {
          membershipId: randomUUID(),
          tenantId,
          userId,
          roles: ["viewer"],
          version: 2,
          revoked: false,
        },
      },
      ctx,
    );
    expect(lateV2.ack.outcome).toBe("NOOP_STALE");
    expect(lateV2.ack.localVersion).toBe(3);
  });

  test("revoked membership advances version (audit-friendly soft delete)", async () => {
    const ctx = serviceCtx({ tenantId: "", service: "identity-core" });
    const reqCtx = {
      tenantId: "",
      actorId: "service:identity-core",
      correlationId: ctx.correlationId,
      idempotencyKey: ctx.idempotencyKey,
    };
    const userId = randomUUID();

    await syncMembership(
      {
        ctx: reqCtx,
        membership: {
          membershipId: randomUUID(),
          tenantId,
          userId,
          roles: ["agent"],
          version: 1,
          revoked: false,
        },
      },
      ctx,
    );

    const revoked = await syncMembership(
      {
        ctx: reqCtx,
        membership: {
          membershipId: randomUUID(),
          tenantId,
          userId,
          roles: ["agent"],
          version: 2,
          revoked: true,
        },
      },
      ctx,
    );
    expect(revoked.ack.outcome).toBe("APPLIED");
    expect(revoked.ack.localVersion).toBe(2);
  });
});
