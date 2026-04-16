// Buyer-facing order surface:
//   POST /orders                — create + drive saga to awaiting_payment (idempotent)
//   GET  /orders/:id            — status polling for the buyer's return page
//   GET  /orders/:id/tickets    — fetch tickets from fulfillment-core
//   POST /orders/:id/pay        — create a payment intent against payment-gateway
//   POST /orders/:id/cancel     — buyer-initiated cancel (compensator)
//   POST /orders/:id/refund     — issued -> refund_requested
//   GET  /orders/:id/saga-events — timeline
//
// Scoping: buyers are platform-global and carry no tenant_id on their
// JWT. Every handler derives the tenant on demand:
//   - POST /orders          — tenant derived from event.tenant_id
//   - all other /orders/:id — tenant derived from order.tenant_id, and
//                             the owner-pool lookup is gated by
//                             buyer_id so a buyer cannot see another
//                             buyer's order (404 via null tenant).

import { Hono } from "hono";
import { z } from "zod";
import { asc, eq } from "drizzle-orm";
import { createOwnerClient, withTenant, type Tx } from "../../db";
import { createOrder, getOrderById } from "../../db/queries/orders";
import { buyers, orders as ordersTable, orderSagaEvents } from "../../db/schema";
import {
  getEventById,
  getTierById,
  getReservedTierForEvent,
} from "../../db/queries/events";
import type { OrderSaga } from "../../sagas/orchestrator";
import type { FulfillmentClientWrapper } from "../../grpc/clients/fulfillment";
import { idempotency } from "../middleware/idempotency";
import { buildOutboundCtx } from "../../grpc/utils/context";
import { resolveEventTenant, resolveOrderTenantForBuyer } from "../utils/buyerScope";

// Two accepted body shapes for POST /orders.
//
// Flat form (used by the e2e suite, the canonical buyer flow):
//   { eventId, seatIds: [seatId, ...] }
//   - reserved branch only
//   - box-office derives the tier from the event's reserved tier
//   - box-office auto-creates the payment intent and returns paymentUrl
//
// Nested form (legacy multi-tier cart, kept for the saga unit tests
// and any internal admin tooling):
//   { event_id, items: [{ tier_id, quantity, seat_ids? }, ...] }
//   - reserved + GA mix supported
//   - returns { order_id, status: "awaiting_payment" }; caller is
//     expected to POST /orders/:id/pay separately
//
// `tenantId` is NOT accepted in the body — the buyer cannot assert a
// tenant; it is derived server-side from the event.
export const flatOrderSchema = z.object({
  eventId: z.string().uuid(),
  seatIds: z.array(z.string()).min(1).optional(),
  gaTierId: z.string().uuid().optional(),
  quantity: z.number().int().positive().optional(),
}).superRefine((body, ctx) => {
  const hasReserved = Array.isArray(body.seatIds) && body.seatIds.length > 0;
  const hasGa = Boolean(body.gaTierId) || body.quantity != null;

  if (hasReserved === hasGa) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: "provide exactly one of seatIds or (gaTierId + quantity)",
      path: ["seatIds"],
    });
  }

  if (hasGa) {
    if (!body.gaTierId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "gaTierId required for GA orders",
        path: ["gaTierId"],
      });
    }
    if (body.quantity == null) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "quantity required for GA orders",
        path: ["quantity"],
      });
    }
  }
});
export const nestedOrderSchema = z.object({
  event_id: z.string().uuid(),
  items: z
    .array(
      z.object({
        tier_id: z.string().uuid(),
        quantity: z.number().int().positive(),
        seat_ids: z.array(z.string()).optional(),
      }),
    )
    .min(1),
});

function extractEventId(body: unknown): string | null {
  if (!body || typeof body !== "object") return null;
  const b = body as Record<string, unknown>;
  const id = b.eventId ?? b.event_id;
  return typeof id === "string" ? id : null;
}

export interface OrderRoutesDeps {
  saga: OrderSaga;
  fulfillment: FulfillmentClientWrapper;
}

export function orderRoutes(deps: OrderRoutesDeps) {
  const r = new Hono();

  // POST /orders is idempotent on the Idempotency-Key header. The
  // buyer has no tenant on their JWT, so the idempotency middleware's
  // tenantResolver looks at the body's event_id and resolves the
  // event's tenant_id via the owner pool. The resolved tenantId is
  // stashed on c.var so the handler doesn't have to repeat the lookup.
  r.post(
    "/orders",
    idempotency({
      scope: "http:POST /orders",
      required: true,
      tenantResolver: async (_c, rawBody) => {
        let body: unknown;
        try {
          body = JSON.parse(rawBody || "null");
        } catch {
          return null;
        }
        const eventId = extractEventId(body);
        if (!eventId) return null;
        return resolveEventTenant(eventId);
      },
    }),
    async (c) => {
      const tenantId = c.get("tenantId" as never) as string;
      const authId = c.get("userId" as never) as string;
      const buyerIdFromContext = c.get("buyerId" as never) as string;
      const requestTx = c.get("idempotencyTx" as never) as Tx | undefined;
      const buyerId =
        (authId
          ? await createOwnerClient(async (tx) => {
              const rows = await tx
                .select({ id: buyers.id })
                .from(buyers)
                .where(eq(buyers.authId, authId))
                .limit(1);
              return rows[0]?.id;
            })
          : null) ?? buyerIdFromContext;

      // The idempotency middleware already consumed the body via
      // c.req.text(); it stashes the raw text on the context so we can
      // re-parse without re-reading the (now-drained) request stream.
      const rawBody =
        (c.get("idempotencyRawBody" as never) as string | undefined) ??
        (await c.req.text());
      let body: unknown;
      try {
        body = JSON.parse(rawBody || "null");
      } catch {
        return c.json({ error: "invalid json" }, 400);
      }

      // Try the flat (e2e) form first; fall back to nested (legacy).
      const flat = flatOrderSchema.safeParse(body);
      const nested = !flat.success ? nestedOrderSchema.safeParse(body) : null;
      if (!flat.success && !nested?.success) {
        const bodyObj = body as Record<string, unknown>;
        const intendedNested = bodyObj && ('items' in bodyObj || 'event_id' in bodyObj);
        const details = intendedNested
          ? (nested?.error?.format() ?? flat.error.format())
          : flat.error.format();
        return c.json({ error: "invalid body", details }, 400);
      }

      const createOrderRecord = async (tx: Tx) => {
        if (flat.success) {
          const event = await getEventById(tx, flat.data.eventId);
          if (!event) throw new Error("event not found");

          if (Array.isArray(flat.data.seatIds) && flat.data.seatIds.length > 0) {
            const tier = await getReservedTierForEvent(tx, event.id);
            if (!tier) {
              throw new Error("event has no reserved tier; use nested form");
            }
            return createOrder(tx, {
              tenantId,
              eventId: event.id,
              buyerId,
              items: [
                {
                  tierId: tier.id,
                  quantity: flat.data.seatIds.length,
                  unitPriceCents: Number(tier.priceCents),
                  seatIds: flat.data.seatIds,
                },
              ],
              currency: event.currency,
            });
          }

          const tier = await getTierById(tx, flat.data.gaTierId!);
          if (!tier || tier.eventId !== event.id) {
            throw new Error("ga tier not found");
          }
          if (tier.kind !== "ga") {
            throw new Error("gaTierId must reference a GA tier");
          }
          return createOrder(tx, {
            tenantId,
            eventId: event.id,
            buyerId,
            items: [
              {
                tierId: tier.id,
                quantity: flat.data.quantity!,
                unitPriceCents: Number(tier.priceCents),
                gaQuantity: flat.data.quantity!,
              },
            ],
            currency: event.currency,
          });
        }

        const data = nested!.data!;
        const event = await getEventById(tx, data.event_id);
        if (!event) throw new Error("event not found");
        const items = [];
        for (const i of data.items) {
          const tier = await getTierById(tx, i.tier_id);
          if (!tier) throw new Error(`tier ${i.tier_id} not found`);
          items.push({
            tierId: tier.id,
            quantity: i.quantity,
            unitPriceCents: Number(tier.priceCents),
            seatIds: i.seat_ids,
            gaQuantity: tier.kind === "ga" ? i.quantity : undefined,
          });
        }
        return createOrder(tx, {
          tenantId,
          eventId: event.id,
          buyerId,
          items,
          currency: event.currency,
        });
      };

      const order = requestTx
        ? await createOrderRecord(requestTx)
        : await withTenant({ tenantId }, createOrderRecord);

      try {
        await deps.saga.submit({ tenantId, orderId: order.id, tx: requestTx });
      } catch (err) {
        return c.json(
          {
            error: "saga submit failed",
            reason: (err as Error).message,
            order_id: order.id,
          },
          500,
        );
      }

      if (flat.success) {
        try {
          const intent = await deps.saga.createPaymentIntent({
            tenantId,
            orderId: order.id,
            tx: requestTx,
          });
          return c.json(
            { orderId: order.id, paymentUrl: intent.hostedUrl },
            201,
          );
        } catch (err) {
          return c.json(
            {
              error: "payment intent failed",
              reason: (err as Error).message,
              orderId: order.id,
            },
            500,
          );
        }
      }

      return c.json({ order_id: order.id, status: "awaiting_payment" }, 202);
    },
  );

  r.get("/orders/:id", async (c) => {
    const buyerId = c.get("buyerId" as never) as string;
    const id = c.req.param("id");
    const tenantId = await resolveOrderTenantForBuyer(id, buyerId);
    if (!tenantId) return c.json({ error: "not found" }, 404);
    const order = await withTenant({ tenantId }, (tx) => getOrderById(tx, id));
    if (!order) return c.json({ error: "not found" }, 404);
    return c.json(order);
  });

  r.get("/orders/:id/tickets", async (c) => {
    const buyerId = c.get("buyerId" as never) as string;
    const id = c.req.param("id");
    const tenantId = await resolveOrderTenantForBuyer(id, buyerId);
    if (!tenantId) return c.json({ error: "not found" }, 404);

    const order = await withTenant({ tenantId }, (tx) => getOrderById(tx, id));
    if (!order) return c.json({ error: "not found" }, 404);

    const ctx = buildOutboundCtx({
      tenantId,
      actorId: "service:box-office",
      idempotencyKey: `tickets-list:${id}`,
    });
    const issuedTickets = Array.isArray((order.sagaContext as any)?.issued_tickets)
      ? ((order.sagaContext as any).issued_tickets as Array<{
          ticket_id?: string;
          qr?: string;
        }>)
      : [];
    const issuedTicket = issuedTickets.find(
      (ticket) => typeof ticket.ticket_id === "string" && typeof ticket.qr === "string",
    );
    if (issuedTicket) {
      return c.json({
        ticketId: issuedTicket.ticket_id,
        qr: issuedTicket.qr,
      });
    }

    const resp = await deps.fulfillment.listTicketsForOrder(ctx, id);
    const ticket = resp.tickets?.[0];
    if (!ticket || !ticket.redemption_token) return c.json(null);
    return c.json({
      ticketId: ticket.ticket_id,
      qr: ticket.redemption_token,
    });
  });

  r.post("/orders/:id/pay", async (c) => {
    const buyerId = c.get("buyerId" as never) as string;
    const id = c.req.param("id");
    const tenantId = await resolveOrderTenantForBuyer(id, buyerId);
    if (!tenantId) return c.json({ error: "not found" }, 404);
    try {
      const { hostedUrl, intentId } = await deps.saga.createPaymentIntent({
        tenantId,
        orderId: id,
      });
      return c.json({ hosted_url: hostedUrl, payment_intent_id: intentId });
    } catch (err) {
      return c.json({ error: (err as Error).message }, 400);
    }
  });

  r.post("/orders/:id/cancel", async (c) => {
    const buyerId = c.get("buyerId" as never) as string;
    const id = c.req.param("id");
    const tenantId = await resolveOrderTenantForBuyer(id, buyerId);
    if (!tenantId) return c.json({ error: "not found" }, 404);
    try {
      await deps.saga.cancel({ tenantId, orderId: id });
      return c.json({ status: "payment_failed" });
    } catch (err) {
      return c.json({ error: (err as Error).message }, 400);
    }
  });

  r.post("/orders/:id/refund", async (c) => {
    const buyerId = c.get("buyerId" as never) as string;
    const id = c.req.param("id");
    const tenantId = await resolveOrderTenantForBuyer(id, buyerId);
    if (!tenantId) return c.json({ error: "not found" }, 404);
    try {
      await deps.saga.requestRefund({ tenantId, orderId: id });
      return c.json({ status: "refund_requested" });
    } catch (err) {
      return c.json({ error: (err as Error).message }, 400);
    }
  });

  // Saga events timeline. Buyer-scoped — 404 if the order is not the
  // caller's. Tenant derived from the owner-pool lookup.
  r.get("/orders/:id/saga-events", async (c) => {
    const buyerId = c.get("buyerId" as never) as string;
    const orderId = c.req.param("id");
    const tenantId = await resolveOrderTenantForBuyer(orderId, buyerId);
    if (!tenantId) return c.json({ error: "not found" }, 404);
    const events = await withTenant({ tenantId }, (tx) =>
      tx
        .select()
        .from(orderSagaEvents)
        .where(eq(orderSagaEvents.orderId, orderId))
        .orderBy(asc(orderSagaEvents.createdAt)),
    );
    return c.json({ data: events });
  });

  return r;
}
