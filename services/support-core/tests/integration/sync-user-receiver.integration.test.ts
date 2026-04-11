// SyncUser receiver: covers the no-row-yet path and the after-membership
// update path.
//
// The wrinkle: SyncUser arrives before its tenant binding is known to the
// receiver, so the receiver does a cross-tenant SELECT under
// app.system_scan=1 to look up the user's existing tenant. If there's no
// row, it acks APPLIED localVersion 0 (meaning "received, nothing to
// update — wait for SyncMembership"). The next SyncMembership creates the
// row, and a follow-up SyncUser then succeeds via the version-guarded
// upsert.
//
// We seed the membership-creates-row case via SyncMembership rather than
// dbOwner so the test exercises both receivers end-to-end and proves the
// system-scan + tenant-bound-context split actually works.
import { afterAll, describe, expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import {
  syncMembership,
  syncUser,
} from "../../src/grpc/service/tenant-sync-service";
import { deleteTenantData, newTenantId, seedTenant } from "../helpers/db";
import { serviceCtx } from "../helpers/ctx";

const tenantId = newTenantId();

afterAll(() => deleteTenantData(tenantId));

describe("syncUser", () => {
  test("unknown user: APPLIED localVersion=0 (placeholder ack)", async () => {
    const ctx = serviceCtx({ tenantId: "", service: "identity-core" });
    const reqCtx = {
      tenantId: "",
      actorId: "service:identity-core",
      correlationId: ctx.correlationId,
      idempotencyKey: ctx.idempotencyKey,
    };
    const userId = randomUUID();

    const ack = await syncUser(
      {
        ctx: reqCtx,
        user: {
          userId,
          email: "ghost@example.test",
          displayName: "Ghost User",
          version: 1,
        },
      },
      ctx,
    );
    // No row exists yet — receiver acks APPLIED with localVersion 0 so
    // identity-core's reconciler doesn't loop trying to push the same v1.
    expect(ack.ack.outcome).toBe("APPLIED");
    expect(ack.ack.localVersion).toBe(0);
  });

  test("after SyncMembership creates a row, a higher-version SyncUser applies", async () => {
    await seedTenant(tenantId);
    const ctx = serviceCtx({ tenantId: "", service: "identity-core" });
    const reqCtx = {
      tenantId: "",
      actorId: "service:identity-core",
      correlationId: ctx.correlationId,
      idempotencyKey: ctx.idempotencyKey,
    };
    const userId = randomUUID();
    const membershipId = randomUUID();

    // Membership lands first (the typical state-sync ordering for a brand-
    // new user). The receiver creates a placeholder row and advances the
    // user-row version to the membership version (1) via upsertMembership.
    const memAck = await syncMembership(
      {
        ctx: reqCtx,
        membership: {
          membershipId,
          tenantId,
          userId,
          roles: ["agent"],
          version: 1,
          revoked: false,
        },
      },
      ctx,
    );
    expect(memAck.ack.outcome).toBe("APPLIED");
    expect(memAck.ack.localVersion).toBe(1);

    // SyncUser at v1 is now stale — local is already at 1 from the
    // membership push. The reconciler bumps and re-pushes v2.
    const u1Stale = await syncUser(
      {
        ctx: reqCtx,
        user: {
          userId,
          email: "real@example.test",
          displayName: "Real User",
          version: 1,
        },
      },
      ctx,
    );
    expect(u1Stale.ack.outcome).toBe("NOOP_STALE");
    expect(u1Stale.ack.localVersion).toBe(1);

    // Higher version applies and fills in the real email/name.
    const u2 = await syncUser(
      {
        ctx: reqCtx,
        user: {
          userId,
          email: "real@example.test",
          displayName: "Real User",
          version: 2,
        },
      },
      ctx,
    );
    expect(u2.ack.outcome).toBe("APPLIED");
    expect(u2.ack.localVersion).toBe(2);

    // Replay of v2 → NOOP_STALE.
    const u2Replay = await syncUser(
      {
        ctx: reqCtx,
        user: {
          userId,
          email: "real@example.test",
          displayName: "Real User",
          version: 2,
        },
      },
      ctx,
    );
    expect(u2Replay.ack.outcome).toBe("NOOP_STALE");
    expect(u2Replay.ack.localVersion).toBe(2);
  });
});
