// Object factories for tests. These act as the box-office writer
// fixture, not the fulfillment-core handler under test — real
// production code never invokes them. Inserts run as nucleus_owner
// (tables are owned by nucleus_owner; nucleus_services has SELECT/
// INSERT/UPDATE/DELETE per phase 004 grants but the seed pre-dates
// the GUC setup, so we use the owner side door to avoid threading
// withRequestContext through every test fixture).

import { randomUUID } from "crypto";
import env from "../../src/config/env";

// eslint-disable-next-line @typescript-eslint/no-var-requires
const { Client } = require("pg") as { Client: new (cfg: any) => any };

async function withOwnerClient<T>(fn: (c: any) => Promise<T>): Promise<T> {
  const client = new Client({
    host: env.DB_HOST,
    port: env.DB_PORT,
    user: "nucleus_owner",
    password: env.NUCLEUS_OWNER_PASSWORD,
    database: env.DB_NAME,
  });
  await client.connect();
  try {
    return await fn(client);
  } finally {
    await client.end();
  }
}

export interface SeededEvent {
  eventId: string;
  reservedTierId: string;
  gaTierId: string;
  reservedSeatIds: string[];
  gaCapacity: number;
}

export async function seedMixedEvent(
  tenantId: string,
  opts: { reservedSeatCount?: number; gaCapacity?: number } = {}
): Promise<SeededEvent> {
  const reservedSeatCount = opts.reservedSeatCount ?? 4;
  const gaCapacity = opts.gaCapacity ?? 10;

  const eventId = randomUUID();
  const reservedTierId = randomUUID();
  const gaTierId = randomUUID();
  const sectionId = randomUUID();
  const venueId = randomUUID();
  const reservedSeatIds: string[] = [];

  await withOwnerClient(async (c) => {
    await c.query(
      `INSERT INTO event_inventory
        (id, tenant_id, venue_id, status, starts_at, ends_at, version, created_at, updated_at)
       VALUES ($1, $2, $3, 'open', NOW(), NOW(), 1, NOW(), NOW())`,
      [eventId, tenantId, venueId]
    );
    await c.query(
      `INSERT INTO event_tier_inventory
        (id, tenant_id, event_id, tier_id, name, kind, ga_capacity, ga_held, ga_issued, created_at, updated_at)
       VALUES
        ($1, $3, $4, $1, 'reserved', 'reserved', NULL, 0, 0, NOW(), NOW()),
        ($2, $3, $4, $2, 'general',  'ga',       $5,  0, 0, NOW(), NOW())`,
      [reservedTierId, gaTierId, tenantId, eventId, gaCapacity]
    );
    for (let i = 0; i < reservedSeatCount; i++) {
      const sid = randomUUID();
      reservedSeatIds.push(sid);
      await c.query(
        `INSERT INTO event_seats
          (id, tenant_id, event_id, section_id, seat_label, tier_id, status, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, 'available', NOW(), NOW())`,
        [sid, tenantId, eventId, sectionId, `A${i + 1}`, reservedTierId]
      );
    }
  });

  return {
    eventId,
    reservedTierId,
    gaTierId,
    reservedSeatIds,
    gaCapacity,
  };
}
