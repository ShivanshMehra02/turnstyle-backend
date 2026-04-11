// ListTickets cross-tenant RLS isolation.
//
// Sister test to `rls-isolation.integration.test.ts`, but exercises the
// list path specifically: file tickets in two tenants via the real handler
// (FileTicket → withRequestContext → tenant-bound RLS), then call
// listTickets under tenant A and assert no tenant B rows leak into the
// page. Listing is the most likely place for an RLS bug to surface (a
// cross-tenant join missing a `WHERE tenant_id = ` filter would still
// pass per-row reads but blow up listing), so it gets its own file.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import {
  fileTicket,
  listTickets,
} from "../../src/grpc/service/support-service";
import { deleteTenantData, newTenantId, seedTenant, seedUser } from "../helpers/db";
import { userCtx } from "../helpers/ctx";

const tenantA = newTenantId();
const tenantB = newTenantId();
let userA: string;
let userB: string;

beforeAll(async () => {
  await Promise.all([seedTenant(tenantA), seedTenant(tenantB)]);
  userA = await seedUser(tenantA);
  userB = await seedUser(tenantB);

  // File 3 tickets in tenant A.
  for (let i = 0; i < 3; i++) {
    const ctx = userCtx({
      tenantId: tenantA,
      userId: userA,
      idempotencyKey: `a:${i}`,
    });
    await fileTicket(
      {
        ctx: {
          tenantId: tenantA,
          actorId: `user:${userA}`,
          correlationId: ctx.correlationId,
          idempotencyKey: ctx.idempotencyKey,
        },
        category: "MANUAL_REVIEW",
        priority: "NORMAL",
        subject: `tenant-a-${i}`,
        description: "",
        subjectRef: "",
      },
      ctx,
    );
  }

  // File 2 tickets in tenant B.
  for (let i = 0; i < 2; i++) {
    const ctx = userCtx({
      tenantId: tenantB,
      userId: userB,
      idempotencyKey: `b:${i}`,
    });
    await fileTicket(
      {
        ctx: {
          tenantId: tenantB,
          actorId: `user:${userB}`,
          correlationId: ctx.correlationId,
          idempotencyKey: ctx.idempotencyKey,
        },
        category: "DISPUTE",
        priority: "HIGH",
        subject: `tenant-b-${i}`,
        description: "",
        subjectRef: "",
      },
      ctx,
    );
  }
});

afterAll(async () => {
  await deleteTenantData(tenantA);
  await deleteTenantData(tenantB);
});

describe("listTickets RLS isolation", () => {
  test("tenant A's session sees only its own 3 tickets", async () => {
    const ctx = userCtx({
      tenantId: tenantA,
      userId: userA,
      idempotencyKey: "list:a",
    });
    const result = await listTickets(
      {
        ctx: {
          tenantId: tenantA,
          actorId: `user:${userA}`,
          correlationId: ctx.correlationId,
          idempotencyKey: ctx.idempotencyKey,
        },
        statusIn: [],
        categoryIn: [],
        assigneeUserId: "",
      },
      ctx,
    );
    expect(result.tickets.length).toBe(3);
    for (const t of result.tickets) {
      expect(t.tenantId).toBe(tenantA);
      expect(t.subject.startsWith("tenant-a-")).toBe(true);
    }
  });

  test("tenant B's session sees only its own 2 tickets", async () => {
    const ctx = userCtx({
      tenantId: tenantB,
      userId: userB,
      idempotencyKey: "list:b",
    });
    const result = await listTickets(
      {
        ctx: {
          tenantId: tenantB,
          actorId: `user:${userB}`,
          correlationId: ctx.correlationId,
          idempotencyKey: ctx.idempotencyKey,
        },
        statusIn: [],
        categoryIn: [],
        assigneeUserId: "",
      },
      ctx,
    );
    expect(result.tickets.length).toBe(2);
    for (const t of result.tickets) {
      expect(t.tenantId).toBe(tenantB);
      expect(t.subject.startsWith("tenant-b-")).toBe(true);
    }
  });
});
