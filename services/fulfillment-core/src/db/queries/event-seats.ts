// Read-only seat queries. Writes go through event-inventory.ts and the
// hold/ticket query modules. This file exists only to back the
// ListAvailableSeats RPC.

import { Transaction, Op } from "sequelize";
import { EventSeat } from "../../models";

export async function listAvailableSeats(
  tenantId: string,
  eventId: string,
  opts: { tierId?: string; limit: number },
  tx: Transaction,
): Promise<EventSeat[]> {
  const where: Record<string, unknown> = {
    tenant_id: tenantId,
    event_id: eventId,
    status: "available",
  };
  if (opts.tierId) where.tier_id = opts.tierId;
  return EventSeat.findAll({
    where: where as any,
    transaction: tx,
    // Deterministic so the e2e scenario's assertions stay stable across
    // runs. (section_id, seat_label) is the natural key.
    order: [
      ["section_id", "ASC"],
      ["seat_label", "ASC"],
    ],
    limit: opts.limit,
  });
}
// Keep Op referenced so lint stays happy when extensions land.
void Op;
