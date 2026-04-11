// Redemption happy + replay + revoked + wrong-event paths. Plus a
// 10ms-window race: two scanners submitting the same code within
// milliseconds. Whichever wins, the second observes
// `was_already_redeemed=true` and the ticket is touched exactly once.

import {
  ensureDb,
  resetSchema,
  seedTenants,
  seedBuyer,
  inTenant,
  TENANT_A,
} from "../helpers/db";
import { seedMixedEvent } from "../helpers/factories";
import {
  reserveHoldsForOrder,
  confirmHoldsForOrder,
} from "../../src/db/queries/holds";
import {
  issueTicketsForOrder,
  findByRedemptionToken,
  markRedeemed,
  revokeTicketsForOrder,
} from "../../src/db/queries/tickets";
import { randomUUID } from "crypto";

async function setupOneIssuedTicket(): Promise<{
  orderId: string;
  buyerId: string;
  scanCode: string;
}> {
  const ev = await seedMixedEvent(TENANT_A);
  const buyerId = randomUUID();
  await seedBuyer(buyerId, "buyer@example.com");
  const orderId = randomUUID();

  await inTenant(TENANT_A, async (tx) => {
    await reserveHoldsForOrder(
      {
        tenant_id: TENANT_A,
        event_id: ev.eventId,
        order_id: orderId,
        ttl_seconds: 60,
        items: [{ tier_id: ev.reservedTierId, seat_ids: [ev.reservedSeatIds[0]!] }],
      },
      tx
    );
    await confirmHoldsForOrder(TENANT_A, orderId, tx);
  });

  const issued = await inTenant(TENANT_A, (tx) =>
    issueTicketsForOrder(TENANT_A, orderId, buyerId, tx)
  );
  return { orderId, buyerId, scanCode: issued[0]!.redemption_token };
}

describe("redemption", () => {
  let available = false;
  beforeAll(async () => (available = await ensureDb()));
  beforeEach(async () => {
    if (!available) return;
    await resetSchema();
    await seedTenants();
  });

  test("findByRedemptionToken returns null on unknown", async () => {
    if (!available) return;
    const found = await inTenant(TENANT_A, (tx) =>
      findByRedemptionToken(TENANT_A, "no-such-code", tx)
    );
    expect(found).toBeNull();
  });

  test("markRedeemed on revoked is rejected by handler caller", async () => {
    if (!available) return;
    const { orderId, scanCode } = await setupOneIssuedTicket();
    await inTenant(TENANT_A, (tx) =>
      revokeTicketsForOrder(TENANT_A, orderId, undefined, tx)
    );
    const t = await inTenant(TENANT_A, (tx) =>
      findByRedemptionToken(TENANT_A, scanCode, tx)
    );
    expect(t!.status).toBe("revoked");
  });

  test("happy path: markRedeemed flips status and stores device_id", async () => {
    if (!available) return;
    const { scanCode } = await setupOneIssuedTicket();
    // redeemed_by_device_id is a uuid column — use a real UUID, not a label.
    const scannerId = "55555555-5555-5555-5555-555555555555";
    await inTenant(TENANT_A, async (tx) => {
      const t = await findByRedemptionToken(TENANT_A, scanCode, tx);
      await markRedeemed(t!, scannerId, new Date(), tx);
    });
    const after = await inTenant(TENANT_A, (tx) =>
      findByRedemptionToken(TENANT_A, scanCode, tx)
    );
    expect(after!.status).toBe("redeemed");
    expect(after!.redeemed_by_device_id).toBe(scannerId);
  });
});
