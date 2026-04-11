// UpsertEventInventory: create / version-bump / stale-downgrade noop.

import {
  ensureDb,
  resetSchema,
  seedTenants,
  inTenant,
  TENANT_A,
} from "../helpers/db";
import { upsertEventInventoryWithVersion } from "../../src/db/queries/event-inventory";
import { randomUUID } from "crypto";

describe("upsertEventInventoryWithVersion", () => {
  let available = false;
  beforeAll(async () => (available = await ensureDb()));
  beforeEach(async () => {
    if (!available) return;
    await resetSchema();
    await seedTenants();
  });

  test("create + version bump + stale noop", async () => {
    if (!available) return;
    const eventId = randomUUID();
    const venueId = randomUUID();
    const tierId = randomUUID();

    const r1 = await inTenant(TENANT_A, (tx) =>
      upsertEventInventoryWithVersion(
        {
          tenant_id: TENANT_A,
          event_id: eventId,
          venue_id: venueId,
          starts_at: new Date(),
          ends_at: new Date(),
          version: 1,
          tiers: [
            {
              tier_id: tierId,
              display_name: "GA",
              kind: "ga",
              ga_capacity: 100,
            },
          ],
        },
        tx
      )
    );
    expect(r1).toEqual({ applied: true, version: 1 });

    const r2 = await inTenant(TENANT_A, (tx) =>
      upsertEventInventoryWithVersion(
        {
          tenant_id: TENANT_A,
          event_id: eventId,
          venue_id: venueId,
          starts_at: new Date(),
          ends_at: new Date(),
          version: 2,
          tiers: [
            { tier_id: tierId, display_name: "GA", kind: "ga", ga_capacity: 200 },
          ],
        },
        tx
      )
    );
    expect(r2).toEqual({ applied: true, version: 2 });

    const r3 = await inTenant(TENANT_A, (tx) =>
      upsertEventInventoryWithVersion(
        {
          tenant_id: TENANT_A,
          event_id: eventId,
          venue_id: venueId,
          starts_at: new Date(),
          ends_at: new Date(),
          version: 1, // stale
          tiers: [
            { tier_id: tierId, display_name: "GA", kind: "ga", ga_capacity: 999 },
          ],
        },
        tx
      )
    );
    expect(r3).toEqual({ applied: false, version: 2 });
  });
});
