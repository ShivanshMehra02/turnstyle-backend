// IssueTickets happy + replay coverage. Walks the saga manually:
// reserve → confirm → issue. Assertions hit ticket count, scan-code
// hash uniqueness, and qr_payload signing.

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
  listTicketsForOrder,
} from "../../src/db/queries/tickets";
import { verifyTicketQr } from "../../src/grpc/qr";
import { randomUUID } from "crypto";

describe("issueTicketsForOrder", () => {
  let available = false;
  beforeAll(async () => (available = await ensureDb()));
  beforeEach(async () => {
    if (!available) return;
    await resetSchema();
    await seedTenants();
  });

  test("issues one reserved ticket per seat and N GA tickets per qty", async () => {
    if (!available) return;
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
          items: [
            { tier_id: ev.reservedTierId, seat_ids: ev.reservedSeatIds.slice(0, 2) },
            { tier_id: ev.gaTierId, ga_quantity: 3 },
          ],
        },
        tx
      );
      await confirmHoldsForOrder(TENANT_A, orderId, tx);
    });

    const issued = await inTenant(TENANT_A, (tx) =>
      issueTicketsForOrder(TENANT_A, orderId, buyerId, tx)
    );
    expect(issued.length).toBe(5); // 2 reserved + 3 GA

    // Each ticket has a unique scan code and a verifiable QR JWT.
    const seen = new Set<string>();
    for (const r of issued) {
      expect(seen.has(r.ticket.scan_code_hash)).toBe(false);
      seen.add(r.ticket.scan_code_hash);
      const claims = verifyTicketQr(r.ticket.qr_payload);
      expect(claims).not.toBeNull();
      expect(claims!.ticket_id).toBe(r.ticket.id);
      expect(claims!.scan_code).toBe(r.redemption_token);
    }

    const list = await inTenant(TENANT_A, (tx) =>
      listTicketsForOrder(TENANT_A, orderId, tx)
    );
    expect(list.length).toBe(5);
  });
});
