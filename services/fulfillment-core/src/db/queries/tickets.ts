// Tickets query layer. Issues, lists, revokes, and redeems tickets.
//
// On issue: walk every confirmed hold for the order, materialise one
// ticket row per seat (reserved) or per GA quantity unit. Generate a
// random redemption token and store its sha256.

import crypto from "crypto";
import { Op, Transaction } from "sequelize";
import {
  Hold,
  HoldItem,
  Ticket,
  EventSeat,
  EventTierInventory,
} from "../../models";
import { signTicketQr } from "../../grpc/qr";

function hashToken(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}

export interface IssueResult {
  ticket: Ticket;
  redemption_token: string;
}

export async function issueTicketsForOrder(
  tenantId: string,
  orderId: string,
  buyerId: string,
  tx: Transaction
): Promise<IssueResult[]> {
  const holds = await Hold.findAll({
    where: { tenant_id: tenantId, order_id: orderId, status: "confirmed" },
    transaction: tx,
    lock: tx.LOCK.UPDATE,
  });
  const out: IssueResult[] = [];

  for (const hold of holds) {
    const items = await HoldItem.findAll({
      where: { hold_id: hold.id },
      transaction: tx,
    });
    for (const item of items) {
      if (item.kind === "reserved" && item.seat_ids) {
        const seats = await EventSeat.findAll({
          where: { id: { [Op.in]: item.seat_ids } },
          transaction: tx,
          lock: tx.LOCK.UPDATE,
        });
        for (const seat of seats) {
          const scanCode = crypto.randomBytes(24).toString("base64url");
          const ticket = await Ticket.create(
            {
              tenant_id: tenantId,
              event_id: hold.event_id,
              tier_id: item.tier_id,
              event_seat_id: seat.id,
              kind: "reserved",
              buyer_id: buyerId,
              order_id: orderId,
              scan_code_hash: hashToken(scanCode),
              // Placeholder; we sign with the real ticket id below.
              qr_payload: "",
              status: "issued",
            },
            { transaction: tx }
          );
          ticket.qr_payload = signTicketQr({
            ticket_id: ticket.id,
            event_id: ticket.event_id,
            scan_code: scanCode,
          });
          await ticket.save({ transaction: tx });
          seat.status = "issued";
          seat.ticket_id = ticket.id;
          await seat.save({ transaction: tx });
          out.push({ ticket, redemption_token: scanCode });
        }
      } else if (item.kind === "ga" && item.ga_quantity) {
        const tier = await EventTierInventory.findByPk(item.tier_id, {
          transaction: tx,
          lock: tx.LOCK.UPDATE,
        });
        if (!tier) continue;
        for (let i = 0; i < item.ga_quantity; i++) {
          const scanCode = crypto.randomBytes(24).toString("base64url");
          const ticket = await Ticket.create(
            {
              tenant_id: tenantId,
              event_id: hold.event_id,
              tier_id: item.tier_id,
              event_seat_id: null,
              kind: "ga",
              buyer_id: buyerId,
              order_id: orderId,
              scan_code_hash: hashToken(scanCode),
              qr_payload: "",
              status: "issued",
            },
            { transaction: tx }
          );
          ticket.qr_payload = signTicketQr({
            ticket_id: ticket.id,
            event_id: ticket.event_id,
            scan_code: scanCode,
          });
          await ticket.save({ transaction: tx });
          out.push({ ticket, redemption_token: scanCode });
        }
        tier.ga_held = Math.max(0, tier.ga_held - item.ga_quantity);
        tier.ga_issued = tier.ga_issued + item.ga_quantity;
        await tier.save({ transaction: tx });
      }
    }
    hold.status = "consumed";
    await hold.save({ transaction: tx });
  }
  return out;
}

export async function listTicketsForOrder(
  tenantId: string,
  orderId: string,
  tx: Transaction
): Promise<Ticket[]> {
  return Ticket.findAll({
    where: { tenant_id: tenantId, order_id: orderId },
    transaction: tx,
  });
}

export async function listIssuedTicketsForEvent(
  tenantId: string,
  eventId: string,
  tx: Transaction
): Promise<Ticket[]> {
  return Ticket.findAll({
    where: {
      tenant_id: tenantId,
      event_id: eventId,
      status: "issued",
    },
    transaction: tx,
  });
}

export async function revokeTicketsByIds(
  tenantId: string,
  ticketIds: string[],
  tx: Transaction
): Promise<Ticket[]> {
  if (ticketIds.length === 0) return [];
  const tickets = await Ticket.findAll({
    where: {
      tenant_id: tenantId,
      id: { [Op.in]: ticketIds },
      status: "issued",
    },
    transaction: tx,
    lock: tx.LOCK.UPDATE,
  });
  const out: Ticket[] = [];
  for (const ticket of tickets) {
    ticket.status = "revoked";
    await ticket.save({ transaction: tx });
    if (ticket.event_seat_id) {
      await EventSeat.update(
        { status: "available", hold_id: null, ticket_id: null },
        { where: { id: ticket.event_seat_id }, transaction: tx }
      );
    }
    out.push(ticket);
  }
  return out;
}

export async function revokeTicketsForOrder(
  tenantId: string,
  orderId: string,
  ticketIds: string[] | undefined,
  tx: Transaction
): Promise<number> {
  const where: Record<string, unknown> = {
    tenant_id: tenantId,
    order_id: orderId,
    status: "issued",
  };
  if (ticketIds && ticketIds.length > 0) {
    where.id = { [Op.in]: ticketIds };
  }
  const tickets = await Ticket.findAll({
    where,
    transaction: tx,
    lock: tx.LOCK.UPDATE,
  });
  for (const ticket of tickets) {
    ticket.status = "revoked";
    await ticket.save({ transaction: tx });
    if (ticket.event_seat_id) {
      await EventSeat.update(
        { status: "available", hold_id: null, ticket_id: null },
        { where: { id: ticket.event_seat_id }, transaction: tx }
      );
    }
  }
  return tickets.length;
}

export async function findByRedemptionToken(
  tenantId: string,
  token: string,
  tx: Transaction
): Promise<Ticket | null> {
  return Ticket.findOne({
    where: { tenant_id: tenantId, scan_code_hash: hashToken(token) },
    transaction: tx,
  });
}

// Used by callers that already have the hex sha256 of the scan code
// (scanner-ingest's push-back worker — see the scan_code_hash field on
// RecordRedemptionRequest). No re-hashing, just a direct lookup.
export async function findByScanCodeHash(
  tenantId: string,
  scanCodeHash: string,
  tx: Transaction
): Promise<Ticket | null> {
  return Ticket.findOne({
    where: { tenant_id: tenantId, scan_code_hash: scanCodeHash },
    transaction: tx,
  });
}

export async function markRedeemed(
  ticket: Ticket,
  scannerId: string,
  scannedAt: Date,
  tx: Transaction
): Promise<void> {
  ticket.status = "redeemed";
  ticket.redeemed_at = scannedAt;
  ticket.redeemed_by_device_id = scannerId;
  await ticket.save({ transaction: tx });
}
