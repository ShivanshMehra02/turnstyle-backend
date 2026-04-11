// RLS connection-wrapper guard. Two assertions:
//
//   1. Calling sequelize.query OUTSIDE withRequestContext throws — the
//      hook installed in src/db/index.ts must catch this. Application
//      code that "forgot" to set GUCs would silently leak data
//      otherwise.
//
//   2. Inside the wrapper, queries scoped to a different tenant
//      return zero rows under the nucleus_services-equivalent path
//      (the GUC is the only filter we get with the test user; the
//      principle is the same).

import {
  ensureDb,
  resetSchema,
  seedTenants,
  inTenant,
  sequelize,
  TENANT_A,
  TENANT_B,
} from "../helpers/db";
import { seedMixedEvent } from "../helpers/factories";
import { findHoldsByOrder, reserveHoldsForOrder } from "../../src/db/queries/holds";
import { randomUUID } from "crypto";

describe("RLS guard", () => {
  let available = false;
  beforeAll(async () => (available = await ensureDb()));
  beforeEach(async () => {
    if (!available) return;
    await resetSchema();
    await seedTenants();
  });

  test("query without withRequestContext throws", async () => {
    if (!available) return;
    await expect(
      sequelize.query(`SELECT 1 FROM holds`)
    ).rejects.toThrow(/withRequestContext/);
  });

  test("tenant B cannot see tenant A's holds via the GUC scoping", async () => {
    if (!available) return;
    const ev = await seedMixedEvent(TENANT_A);
    const orderId = randomUUID();
    await inTenant(TENANT_A, (tx) =>
      reserveHoldsForOrder(
        {
          tenant_id: TENANT_A,
          event_id: ev.eventId,
          order_id: orderId,
          ttl_seconds: 60,
          items: [{ tier_id: ev.gaTierId, ga_quantity: 1 }],
        },
        tx
      )
    );
    const fromB = await inTenant(TENANT_B, (tx) =>
      findHoldsByOrder(TENANT_B, orderId, tx)
    );
    expect(fromB.length).toBe(0);
  });
});
