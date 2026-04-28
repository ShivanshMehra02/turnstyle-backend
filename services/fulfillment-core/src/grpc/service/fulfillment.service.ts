// FulfillmentService gRPC handlers. All RPCs from
// proto/server/fulfillment.proto. Mutations route through `wrap` which
// owns the transaction, RLS context, and idempotency replay logic.

import * as grpc from "@grpc/grpc-js";
import { wrap } from "../handler-wrapper";
import { AppError } from "../errors";
import * as inv from "../../db/queries/event-inventory";
import * as holds from "../../db/queries/holds";
import * as ticketsQ from "../../db/queries/tickets";
import * as rescheduleQ from "../../db/queries/apply-event-reschedule";
import * as redemptionsQ from "../../db/queries/ticket-redemptions";
import * as seatsQ from "../../db/queries/event-seats";
import { Hold, Ticket as TicketModel } from "../../models";
import { logger } from "../../lib/logger";
import { syncScannerTicketProjection } from "../clients/scanner-sync";

// ---- proto-shape helpers ----

interface PbTicket {
  ticket_id: string;
  order_id: string;
  event_id: string;
  tier_id: string;
  seat_id: string;
  status: string;
  redemption_token: string;
  version: number;
  issued_at: { seconds: number; nanos: number } | null;
}
function tsFromDate(d?: Date | null) {
  if (!d) return null;
  const ms = d.getTime();
  return { seconds: Math.floor(ms / 1000), nanos: (ms % 1000) * 1e6 };
}

function dateFromProto(ts: unknown): Date | null {
  if (!ts || typeof ts !== "object") return null;
  const o = ts as { seconds?: unknown; nanos?: number };
  if (o.seconds === undefined || o.seconds === null) return null;
  const sec =
    typeof (o.seconds as any).toNumber === "function"
      ? (o.seconds as any).toNumber()
      : Number(o.seconds as any);
  const nanos = o.nanos ?? 0;
  return new Date(sec * 1000 + Math.floor(nanos / 1e6));
}
function ticketToPb(
  t: TicketModel,
  redemptionToken = ""
): PbTicket {
  return {
    ticket_id: t.id,
    order_id: t.order_id,
    event_id: t.event_id,
    tier_id: t.tier_id,
    seat_id: t.event_seat_id ?? "",
    status:
      t.status === "issued"
        ? "TICKET_VALID"
        : t.status === "redeemed"
          ? "TICKET_REDEEMED"
          : "TICKET_REVOKED",
    redemption_token: redemptionToken,
    version: 1,
    issued_at: tsFromDate(t.get("created_at") as Date | undefined),
  };
}

// ---- handler implementations ----

const upsertEventInventory = wrap<any, any>(
  { operation: "UpsertEventInventory", mutating: true },
  async (req, tx, meta) => {
    const tiers = (req.tiers ?? []).map((t: any) => ({
      tier_id: t.tier_id,
      display_name: t.display_name,
      kind: t.reserved ? "reserved" : "ga",
      ga_capacity: t.general_admission?.capacity,
      reserved_seats: undefined, // box-office wires actual seats elsewhere
    }));
    const su = dateFromProto(req.starts_at);
    const eu = dateFromProto(req.ends_at);
    const out = await inv.upsertEventInventoryWithVersion(
      {
        tenant_id: meta.tenantId,
        event_id: req.event_id,
        venue_id: req.venue_id,
        starts_at: su ?? new Date(),
        ends_at: eu ?? new Date(),
        version: Number(req.version ?? 0),
        tiers,
      },
      tx
    );
    return { was_already_applied: !out.applied, version: out.version };
  }
);

const applyEventReschedule = wrap<any, any>(
  { operation: "ApplyEventReschedule", mutating: true },
  async (req, tx, meta) => {
    const starts = dateFromProto(req.starts_at);
    const ends = dateFromProto(req.ends_at);
    if (!starts || !ends) {
      throw new AppError("INVALID_ARGUMENT", "starts_at and ends_at required");
    }
    const rawAllowed = req.allowed_section_ids as string[] | undefined;
    const allowed =
      rawAllowed && rawAllowed.length > 0 ? rawAllowed : null;
    const out = await rescheduleQ.applyEventRescheduleAtomic(
      {
        tenant_id: meta.tenantId,
        event_id: req.event_id,
        starts_at: starts,
        ends_at: ends,
        venue_id: req.venue_id,
        inventory_version: Number(req.inventory_version ?? 0),
        allowed_section_ids: allowed,
      },
      tx
    );

    const syncSafe = async (t: TicketModel) => {
      try {
        await syncScannerTicketProjection(t);
      } catch (err) {
        logger.warn(
          { ticketId: t.id, err: (err as Error).message },
          "scanner sync after reschedule"
        );
      }
    };

    for (const t of out.revoked_tickets) {
      await syncSafe(t);
    }
    for (const t of out.tickets_to_resync) {
      await syncSafe(t);
    }

    return {
      applied: true,
      version: out.version,
      tickets_revoked_invalid_seats: out.tickets_revoked_invalid_seats,
    };
  }
);

const reserveHolds = wrap<any, any>(
  { operation: "ReserveHolds", mutating: true },
  async (req, tx, meta) => {
    const items = (req.items ?? []).map((i: any) => ({
      tier_id: i.tier_id,
      seat_ids: i.seats?.seat_ids,
      ga_quantity: i.ga?.quantity,
    }));
    const out = await holds.reserveHoldsForOrder(
      {
        tenant_id: meta.tenantId,
        event_id: req.event_id,
        order_id: req.order_id,
        ttl_seconds: Number(req.ttl_seconds ?? 600),
        items,
      },
      tx
    );
    return {
      hold_ids: out.holdIds,
      expires_at: tsFromDate(out.expiresAt),
      was_already_reserved: false,
    };
  }
);

const releaseHolds = wrap<any, any>(
  { operation: "ReleaseHolds", mutating: true },
  async (req, tx, meta) => {
    const count = await holds.releaseHoldsForOrder(
      meta.tenantId,
      req.order_id,
      req.hold_ids,
      tx
    );
    return { released_count: count, was_already_released: false };
  }
);

const confirmHolds = wrap<any, any>(
  { operation: "ConfirmHolds", mutating: true },
  async (req, tx, meta) => {
    const out = await holds.confirmHoldsForOrder(
      meta.tenantId,
      req.order_id,
      tx
    );
    return {
      confirmation_id: out.confirmationId,
      was_already_confirmed: false,
    };
  }
);

const issueTickets = wrap<any, any>(
  { operation: "IssueTickets", mutating: true },
  async (req, tx, meta) => {
    // ticket_payload.fields.buyer_id.string_value — proto Struct shape.
    const buyerId =
      req.ticket_payload?.fields?.buyer_id?.string_value ?? meta.actorId;
    if (!buyerId) {
      throw new AppError(
        "INVALID_ARGUMENT",
        "ticket_payload.buyer_id required"
      );
    }
    const out = await ticketsQ.issueTicketsForOrder(
      meta.tenantId,
      req.order_id,
      buyerId,
      tx
    );
    await Promise.all(
      out.map(async ({ ticket }) => {
        try {
          await syncScannerTicketProjection(ticket);
        } catch (err) {
          logger.warn(
            {
              ticketId: ticket.id,
              tenantId: ticket.tenant_id,
              err: (err as Error).message,
            },
            "scanner-ingest sync failed after ticket issue"
          );
        }
      })
    );
    return {
      tickets: out.map((r) => ticketToPb(r.ticket, r.redemption_token)),
      was_already_issued: false,
    };
  }
);

const revokeTickets = wrap<any, any>(
  { operation: "RevokeTickets", mutating: true },
  async (req, tx, meta) => {
    const count = await ticketsQ.revokeTicketsForOrder(
      meta.tenantId,
      req.order_id,
      req.ticket_ids,
      tx
    );
    return { revoked_count: count, was_already_revoked: false };
  }
);

const getOrderFulfillmentState = wrap<any, any>(
  { operation: "GetOrderFulfillmentState", mutating: false },
  async (req, tx, meta) => {
    const orderHolds = await holds.findHoldsByOrder(
      meta.tenantId,
      req.order_id,
      tx
    );
    const orderTickets = await ticketsQ.listTicketsForOrder(
      meta.tenantId,
      req.order_id,
      tx
    );
    const state = computeState(orderHolds, orderTickets);
    return {
      state,
      hold_ids: orderHolds.map((h) => h.id),
      ticket_count: orderTickets.length,
    };
  }
);

function computeState(holdRows: Hold[], ticketRows: TicketModel[]): string {
  if (ticketRows.some((t) => t.status === "revoked")) return "REVOKED";
  if (ticketRows.length > 0) return "ISSUED";
  if (holdRows.some((h) => h.status === "confirmed")) return "CONFIRMED";
  if (holdRows.some((h) => h.status === "active")) return "HELD";
  if (holdRows.some((h) => h.status === "released")) return "RELEASED";
  return "STATE_UNSPECIFIED";
}

const listTicketsForOrder = wrap<any, any>(
  { operation: "ListTicketsForOrder", mutating: false },
  async (req, tx, meta) => {
    const tickets = await ticketsQ.listTicketsForOrder(
      meta.tenantId,
      req.order_id,
      tx
    );
    return { tickets: tickets.map((t) => ticketToPb(t)) };
  }
);

const listAvailableSeats = wrap<any, any>(
  { operation: "ListAvailableSeats", mutating: false },
  async (req, tx, meta) => {
    // Clamp caller limit to a sane range. 0 / missing → 200 (the UI
    // page size); anything higher is an ask for trouble given RLS walks
    // the full index per call.
    const rawLimit = Number(req.limit ?? 0);
    const limit = rawLimit > 0 && rawLimit <= 500 ? rawLimit : 200;
    const rows = await seatsQ.listAvailableSeats(
      meta.tenantId,
      req.event_id,
      {
        tierId:
          typeof req.tier_id === "string" && req.tier_id.length > 0
            ? req.tier_id
            : undefined,
        limit,
      },
      tx
    );
    return {
      seats: rows.map((s) => ({
        seat_id: s.id,
        section_id: s.section_id,
        seat_label: s.seat_label,
        tier_id: s.tier_id,
      })),
    };
  }
);

const validateTicketForRedemption = wrap<any, any>(
  { operation: "ValidateTicketForRedemption", mutating: false },
  async (req, tx, meta) => {
    const t = await ticketsQ.findByRedemptionToken(
      meta.tenantId,
      req.redemption_token,
      tx
    );
    if (!t) return { verdict: "NOT_FOUND", ticket: null };
    if (t.event_id !== req.event_id)
      return { verdict: "WRONG_EVENT", ticket: ticketToPb(t) };
    if (t.status === "redeemed")
      return { verdict: "ALREADY_REDEEMED", ticket: ticketToPb(t) };
    if (t.status === "revoked")
      return { verdict: "REVOKED", ticket: ticketToPb(t) };
    return { verdict: "VALID", ticket: ticketToPb(t) };
  }
);

const recordRedemption = wrap<any, any>(
  { operation: "RecordRedemption", mutating: true },
  async (req, tx, meta) => {
    // Callers send EITHER the raw token (staff dashboard flow) OR the
    // pre-computed hash (scanner-ingest push-back flow). Prefer the
    // hash when set; otherwise hash the raw token via findByRedemptionToken.
    const preHashed =
      typeof req.scan_code_hash === "string" && req.scan_code_hash.length > 0
        ? req.scan_code_hash
        : null;
    const t = preHashed
      ? await ticketsQ.findByScanCodeHash(meta.tenantId, preHashed, tx)
      : await ticketsQ.findByRedemptionToken(
          meta.tenantId,
          req.redemption_token,
          tx
        );
    if (!t) throw new AppError("NOT_FOUND", "ticket not found");
    if (t.status === "revoked")
      throw new AppError("TICKET_REVOKED", "ticket revoked");

    const at = req.scanned_at?.seconds
      ? new Date(Number(req.scanned_at.seconds) * 1000)
      : new Date();

    // Try to claim the winning redemption row. The partial unique index
    // on ticket_redemptions(ticket_id) WHERE is_first=true is the hard
    // exactly-once guarantee — concurrent racers fall through to the
    // duplicate-attempt branch.
    const winning = await redemptionsQ.recordFirstRedemption(
      meta.tenantId,
      t.id,
      req.scanner_id,
      undefined, // no gate field on the proto today; reserved for ext.
      at,
      tx
    );

    if (winning) {
      // First scan — flip the ticket and return.
      await ticketsQ.markRedeemed(t, req.scanner_id, at, tx);
      try {
        await syncScannerTicketProjection(t);
      } catch (err) {
        logger.warn(
          {
            ticketId: t.id,
            tenantId: t.tenant_id,
            err: (err as Error).message,
          },
          "scanner-ingest sync failed after redemption"
        );
      }
      return {
        was_already_redeemed: false,
        ticket: ticketToPb(t),
        redeemed_at: tsFromDate(at),
        support_attention_required: false,
      };
    }

    // A different transaction beat us. Look up the original winning
    // row and report what the caller needs: the original timestamp,
    // plus a flag if THIS scanner is different from the one that
    // won. We do NOT append a duplicate-attempt audit row — the e2e
    // contract is "exactly one ticket_redemptions row per ticket
    // regardless of scan count" (see tests/e2e/scenarios/double-scan.test.ts).
    // The support_attention_required flag is computed from the
    // original row's scanner_id, which is enough to drive the support
    // workflow without storing every duplicate scan.
    const original = await redemptionsQ.findFirstRedemption(
      meta.tenantId,
      t.id,
      tx
    );
    const supportAttention =
      !!original && original.scanner_id !== req.scanner_id;
    return {
      was_already_redeemed: true,
      ticket: ticketToPb(t),
      redeemed_at: tsFromDate(original?.redeemed_at ?? t.redeemed_at ?? null),
      support_attention_required: supportAttention,
    };
  }
);

export const fulfillmentServiceImpl: grpc.UntypedServiceImplementation = {
  upsertEventInventory,
  applyEventReschedule,
  reserveHolds,
  releaseHolds,
  confirmHolds,
  issueTickets,
  revokeTickets,
  getOrderFulfillmentState,
  listTicketsForOrder,
  listAvailableSeats,
  validateTicketForRedemption,
  recordRedemption,
};
