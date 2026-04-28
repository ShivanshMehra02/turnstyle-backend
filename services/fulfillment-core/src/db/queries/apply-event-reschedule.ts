// Atomic event reschedule in fulfillment: bump inventory version, move
// wall times + venue, revoke reserved tickets on evicted sections, then
// caller re-syncs scanner rows for every surviving ticket.

import { Op, Transaction } from "sequelize";
import EventInventory from "../../models/event-inventory.model";
import EventSeat from "../../models/event-seat.model";
import Ticket from "../../models/ticket.model";
import {
  listIssuedTicketsForEvent,
  revokeTicketsByIds,
} from "./tickets";

export interface ApplyEventRescheduleInput {
  tenant_id: string;
  event_id: string;
  starts_at: Date;
  ends_at: Date;
  venue_id: string;
  inventory_version: number;
  allowed_section_ids: string[] | null;
}

export interface ApplyEventRescheduleResult {
  applied: boolean;
  version: number;
  tickets_revoked_invalid_seats: number;
  tickets_to_resync: Ticket[];
  revoked_tickets: Ticket[];
  inventory: EventInventory;
}

export async function applyEventRescheduleAtomic(
  input: ApplyEventRescheduleInput,
  tx: Transaction
): Promise<ApplyEventRescheduleResult> {
  const inv = await EventInventory.findOne({
    where: { id: input.event_id, tenant_id: input.tenant_id },
    transaction: tx,
    lock: tx.LOCK.UPDATE,
  });
  if (!inv) {
    throw Object.assign(new Error("event inventory not found"), {
      code: "NOT_FOUND",
    });
  }

  const existingVersion = Number(inv.version);
  if (input.inventory_version <= existingVersion) {
    throw Object.assign(
      new Error("stale inventory_version for reschedule"),
      { code: "FAILED_PRECONDITION" }
    );
  }

  inv.starts_at = input.starts_at;
  inv.ends_at = input.ends_at;
  inv.venue_id = input.venue_id;
  inv.version = input.inventory_version;
  await inv.save({ transaction: tx });

  let revokedTickets: Ticket[] = [];
  const allowed =
    input.allowed_section_ids && input.allowed_section_ids.length > 0
      ? new Set(input.allowed_section_ids)
      : null;

  if (allowed) {
    const badSeats = await EventSeat.findAll({
      where: {
        tenant_id: input.tenant_id,
        event_id: input.event_id,
        section_id: { [Op.notIn]: [...allowed] },
      },
      transaction: tx,
      lock: tx.LOCK.UPDATE,
    });
    const ticketIds = badSeats
      .map((s) => s.ticket_id)
      .filter((id): id is string => !!id);
    if (ticketIds.length > 0) {
      revokedTickets = await revokeTicketsByIds(
        input.tenant_id,
        ticketIds,
        tx
      );
    }
  }

  const ticketsToResync = await listIssuedTicketsForEvent(
    input.tenant_id,
    input.event_id,
    tx
  );

  return {
    applied: true,
    version: input.inventory_version,
    tickets_revoked_invalid_seats: revokedTickets.length,
    tickets_to_resync: ticketsToResync,
    revoked_tickets: revokedTickets,
    inventory: inv,
  };
}
