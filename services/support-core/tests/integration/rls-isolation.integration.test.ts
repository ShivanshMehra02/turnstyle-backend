// RLS negative test. Two tenants, two tickets. Tenant A's session must
// never see tenant B's ticket — and vice versa. We connect through
// withRequestContext (which enters the nucleus_services role and binds
// app.tenant_id), NOT through withSystemContext / nucleus_owner. Owner sees
// everything; that's not the role we ship requests under.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { withRequestContext } from "../../src/db";
import * as Tickets from "../../src/db/queries/tickets";
import { deleteTenantData, newTenantId, seedTenant, seedUser } from "../helpers/db";

const tenantA = newTenantId();
const tenantB = newTenantId();
let userA: string;
let userB: string;
let ticketA: string;
let ticketB: string;

beforeAll(async () => {
  await Promise.all([seedTenant(tenantA), seedTenant(tenantB)]);
  userA = await seedUser(tenantA);
  userB = await seedUser(tenantB);

  await withRequestContext({ tenantId: tenantA, actorUserId: userA }, async (tx) => {
    const publicId = await Tickets.nextPublicId(tx, tenantA);
    const row = await Tickets.insertTicket(tx, {
      tenantId: tenantA,
      publicId,
      category: "buyer_inquiry",
      severity: "normal",
      status: "open",
      title: "tenant A only",
      filedByKind: "user",
      filedByUserId: userA,
      version: 1,
    });
    ticketA = row.id;
  });

  await withRequestContext({ tenantId: tenantB, actorUserId: userB }, async (tx) => {
    const publicId = await Tickets.nextPublicId(tx, tenantB);
    const row = await Tickets.insertTicket(tx, {
      tenantId: tenantB,
      publicId,
      category: "buyer_inquiry",
      severity: "normal",
      status: "open",
      title: "tenant B only",
      filedByKind: "user",
      filedByUserId: userB,
      version: 1,
    });
    ticketB = row.id;
  });
});

afterAll(async () => {
  await deleteTenantData(tenantA);
  await deleteTenantData(tenantB);
});

describe("ticket RLS isolation under nucleus_services", () => {
  test("tenant A's session sees its own ticket", async () => {
    const row = await withRequestContext(
      { tenantId: tenantA, actorUserId: userA },
      (tx) => Tickets.getTicketById(tx, tenantA, ticketA),
    );
    expect(row?.id).toBe(ticketA);
  });

  test("tenant A's session is BLIND to tenant B's ticket", async () => {
    // Even when the query parameter explicitly names tenant B, the RLS
    // policy strips the row because app.tenant_id = tenantA.
    const row = await withRequestContext(
      { tenantId: tenantA, actorUserId: userA },
      (tx) => Tickets.getTicketById(tx, tenantB, ticketB),
    );
    expect(row).toBeNull();
  });

  test("symmetric: tenant B is blind to tenant A's ticket", async () => {
    const row = await withRequestContext(
      { tenantId: tenantB, actorUserId: userB },
      (tx) => Tickets.getTicketById(tx, tenantA, ticketA),
    );
    expect(row).toBeNull();
  });

  test("listTickets under tenant A returns only tenant A's tickets", async () => {
    const result = await withRequestContext(
      { tenantId: tenantA, actorUserId: userA },
      (tx) => Tickets.listTickets(tx, tenantA, {}, { limit: 100 }),
    );
    for (const row of result.rows) {
      expect(row.tenantId).toBe(tenantA);
    }
  });
});
