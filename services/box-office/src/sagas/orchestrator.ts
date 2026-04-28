// Order saga orchestrator.
//
// Public entrypoints (called from HTTP handlers + workers). All take a
// `tenantId` so the orchestrator never has to discover it; the caller
// resolves it from the JWT (HTTP), the inbox row (webhook worker), or
// the BullMQ job payload (state workers).
//
//   - submit({tenantId, orderId})              pending -> awaiting_payment
//   - createPaymentIntent({tenantId, orderId}) (no state change; stash intent id)
//   - applyPaymentWebhook({inboxId})           awaiting_payment -> issued OR -> payment_failed
//   - cancel({tenantId, orderId})              awaiting_payment -> payment_failed (compensator)
//   - requestRefund({tenantId, orderId})       issued -> refund_requested
//
// Invariants enforced here (see docs/context/02-order-saga.md and
// docs/state-machines/ORDERS_STATE_MACHINE.md):
//
//   1. State transitions go through enterState() which SELECT FOR UPDATE
//      the order, validates the from-state, bumps last_saga_attempt by 1,
//      writes the new state, and appends an order_saga_events row. The
//      bumped attempt number is the ONLY thing the orchestrator passes
//      into buildOpKey() for any outbound RPC.
//
//   2. Idempotency keys use the new attempt number even on retry. The
//      orchestrator never reads fulfillment-core's idempotency table to
//      "skip" a call — it trusts fulfillment-core's was_already_* boolean.
//
//   3. Commit-first rollback rule: state-write + outbound RPC live in the
//      same `withTenant` tx. If the RPC succeeds and the commit fails,
//      the next attempt re-enters with attempt N+2 and a NEW key, and
//      fulfillment-core returns was_already_*=true. If the RPC fails the
//      tx rolls back (state stays put) and the worker retries on the same
//      from-state. We do NOT roll back a committed local state — once we
//      have written `payment_failed` we stay in that state and let the
//      compensator finish, even across crashes.
//
//   4. RLS is mandatory. Every tx runs as `nucleus_services` with the
//      tenant GUC bound. The single bootstrap exception (intent_id ->
//      tenant_id lookup before we know the tenant) goes through the
//      SECURITY DEFINER function in 004-helpers-and-grants/0004; see
//      findOrderTenantByIntent() in db/queries/orders.ts.

import env from "@env";
import { withTenant, withSystem, type Tx } from "../db";
import {
  enterState,
  getOrderById,
  patchSagaContext,
  setPaymentIntentId,
  findOrderTenantByIntent,
  getOrderItems,
  tryAdvanceWebhookSeq,
} from "../db/queries/orders";
import { getBuyerEmail } from "../db/queries/buyers";
import { markInboxProcessed } from "../db/queries/webhookInbox";
import { sql } from "drizzle-orm";
import { logger } from "../lib/logging/logger";
import { buildOpKey } from "../lib/utils/idempotency";
import { buildOutboundCtx } from "../grpc/utils/context";
import type { FulfillmentClientWrapper, HoldItem } from "../grpc/clients/fulfillment";
import type { SupportClientWrapper } from "../grpc/clients/support";
import { PaymentGatewayClient, PaymentGatewayError } from "./paymentGateway";
import { OrderState, isTerminal } from "./states";
import { SagaTransitionError } from "./errors";
import {
  releaseHoldsCompensator,
  revokeAndFileSupportCompensator,
  refundAndReleaseCompensator,
} from "./compensators";

export interface OrchestratorDeps {
  fulfillment: FulfillmentClientWrapper;
  support: SupportClientWrapper;
  paymentGateway: PaymentGatewayClient;
}

export interface SagaArgs {
  tenantId: string;
  orderId: string;
  tx?: Tx;
}

export class OrderSaga {
  constructor(private deps: OrchestratorDeps) {}

  // -----------------------------------------------------------------
  // submit: pending -> awaiting_payment
  //
  // Single tx: lock order, transition pending -> awaiting_payment, call
  // fulfillment.ReserveHolds with idempotency key
  // "reserve:<orderId>:<attempt_n>". Stash hold ids + expires_at on
  // saga_context. If fulfillment returns was_already_reserved=true we
  // treat it as success — fulfillment-core remembers what it did under
  // the prior attempt — and the transition still stands.
  // -----------------------------------------------------------------
  async submit(args: SagaArgs): Promise<void> {
    const run = async (tx: Tx) => {
      const { attemptN } = await enterState(tx, {
        orderId: args.orderId,
        fromStatus: OrderState.PENDING,
        toStatus: OrderState.AWAITING_PAYMENT,
        actor: "http:checkout",
      });

      const items = await getOrderItems(tx, args.orderId);
      const order = await getOrderById(tx, args.orderId);
      if (!order) throw new SagaTransitionError("order vanished mid-tx", false);

      const holdItems: HoldItem[] = [];
      for (const it of items) {
        if (it.gaQuantity != null) {
          holdItems.push({ tier_id: it.tierId, ga: { quantity: it.gaQuantity } });
        } else if (Array.isArray(it.seatIds) && it.seatIds.length > 0) {
          holdItems.push({
            tier_id: it.tierId,
            seats: { seat_ids: it.seatIds as string[] },
          });
        } else {
          holdItems.push({ tier_id: it.tierId, ga: { quantity: it.quantity } });
        }
      }

      const ctx = buildOutboundCtx({
        tenantId: args.tenantId,
        actorId: "service:box-office",
        idempotencyKey: buildOpKey("reserve", args.orderId, attemptN),
      });

      const resp = await this.deps.fulfillment.reserveHolds(ctx, {
        orderId: args.orderId,
        eventId: order.eventId,
        items: holdItems,
        ttlSeconds: env.HOLD_TTL_SECONDS,
      });

      const expiresAtSec = Number(resp.expires_at?.seconds ?? 0);
      await patchSagaContext(tx, args.orderId, {
        hold_ids: resp.hold_ids,
        was_already_reserved: resp.was_already_reserved,
      });
      await tx.execute(sql`
        UPDATE orders
           SET holds_expire_at = to_timestamp(${expiresAtSec}),
               payment_deadline_at = now() + (${env.PAYMENT_DEADLINE_SECONDS} || ' seconds')::interval
         WHERE id = ${args.orderId}
      `);

      logger.info(
        { orderId: args.orderId, attemptN, alreadyReserved: resp.was_already_reserved },
        "saga: holds reserved",
      );
    };

    if (args.tx) {
      await run(args.tx);
      return;
    }

    await withTenant({ tenantId: args.tenantId }, run);
  }

  // -----------------------------------------------------------------
  // createPaymentIntent: no state change.
  //
  // The state machine doc shows POST /pay leaving the order in
  // awaiting_payment (unchanged). We DO need to record the intent id so
  // the webhook handler can find this order. Buyer email is read from
  // the buyers projection in the same tx — no hardcoded address.
  // -----------------------------------------------------------------
  async createPaymentIntent(args: SagaArgs): Promise<{ hostedUrl: string; intentId: string }> {
    const run = async (tx: Tx) => {
      const order = await getOrderById(tx, args.orderId);
      if (!order) throw new SagaTransitionError(`order ${args.orderId} not found`, false);
      if (order.status !== OrderState.AWAITING_PAYMENT) {
        throw new SagaTransitionError(
          `createPaymentIntent: order ${args.orderId} is in ${order.status}, not awaiting_payment`,
          false,
        );
      }

      const buyerEmail = (await getBuyerEmail(tx, order.buyerId)) ?? "unknown@example.com";

      // Commit-first rollback rule: the local row already records the
      // order is in awaiting_payment from submit(); creating an intent
      // does NOT need its own state transition. We make the remote call
      // OUTSIDE the tx is tempting, but doing it INSIDE means a 5xx
      // rolls back the (no-op) tx and we retry cleanly. The intent_id
      // we get back is committed atomically with patchSagaContext.
      // Idempotency key is namespaced per order so the gateway dedupes
      // a retried createIntent (e.g. on a network blip).
      const intent = await this.deps.paymentGateway.createIntent({
        orderId: args.orderId,
        amountCents: Number(order.totalCents),
        currency: order.currency,
        buyerEmail,
        idempotencyKey: `intent:${args.orderId}`,
      });

      await setPaymentIntentId(tx, args.orderId, intent.id);
      await patchSagaContext(tx, args.orderId, {
        payment_intent_status: intent.status,
      });

      return { hostedUrl: intent.hosted_url, intentId: intent.id };
    };

    if (args.tx) {
      return run(args.tx);
    }

    return withTenant({ tenantId: args.tenantId }, run);
  }

  // -----------------------------------------------------------------
  // applyPaymentWebhook: drives the saga from awaiting_payment to its
  // next state, depending on the webhook event_type.
  //
  // Called by the BullMQ worker that drains the inbox. Implements the
  // guard-read pattern: if the order is no longer in a state where this
  // webhook is meaningful, we just mark the inbox row processed and exit.
  //
  // Branches:
  //   payment_intent.succeeded -> awaiting_payment -> payment_succeeded
  //                               -> ConfirmHolds -> IssueTickets -> issued
  //                               (or -> pending_resolution on partial issue)
  //   payment_intent.payment_failed
  //   (and legacy payment_intent.failed)
  //                             -> awaiting_payment -> payment_failed
  //                                + ReleaseHolds (compensator)
  // -----------------------------------------------------------------
  async applyPaymentWebhook(inboxId: string): Promise<void> {
    // The inbox row lives outside any tenant scope (the receiver couldn't
    // know the tenant). Read it under withSystem; the table has its own
    // owner+system policies (no tenant filter).
    const inbox = await withSystem(async (tx) => {
      const rows = (await tx.execute(sql`
        SELECT id, payment_intent_id, event_type, payload, processed_at, tenant_id, provider_seq
        FROM payment_webhook_inbox WHERE id = ${inboxId}
      `)) as unknown as Array<{
        id: string;
        payment_intent_id: string | null;
        event_type: string;
        payload: any;
        processed_at: Date | null;
        tenant_id: string | null;
        provider_seq: number | null;
      }>;
      return rows[0];
    });

    if (!inbox) {
      logger.warn({ inboxId }, "applyPaymentWebhook: inbox row not found");
      return;
    }
    if (inbox.processed_at) {
      logger.info({ inboxId }, "applyPaymentWebhook: already processed");
      return;
    }
    if (!inbox.payment_intent_id) {
      await withSystem((tx) =>
        markInboxProcessed(tx, inboxId, "missing payment_intent_id"),
      );
      return;
    }

    // Resolve tenant. The receiver inserts inbox rows with tenant_id =
    // NULL because it has no tenant context yet. The very first time we
    // process this inbox row we go through the SECURITY DEFINER lookup,
    // populate inbox.tenant_id, and then continue under a normal tenant
    // tx. On replay the tenant_id is already populated.
    let tenantId = inbox.tenant_id;
    let orderId: string | null = null;
    if (!tenantId) {
      const found = await withSystem((tx) =>
        findOrderTenantByIntent(tx, inbox.payment_intent_id!),
      );
      if (!found) {
        await withSystem((tx) =>
          markInboxProcessed(tx, inboxId, "no order matches intent"),
        );
        return;
      }
      tenantId = found.tenantId;
      orderId = found.orderId;
      await withSystem(async (tx) => {
        await tx.execute(sql`
          UPDATE payment_webhook_inbox
             SET tenant_id = ${tenantId}
           WHERE id = ${inboxId}
        `);
      });
    }

    // Now we have a tenant; everything below runs under withTenant.
    // Re-resolve order_id if we didn't get it from the bootstrap branch.
    if (!orderId) {
      const found = await withSystem((tx) =>
        findOrderTenantByIntent(tx, inbox.payment_intent_id!),
      );
      if (!found) {
        await withSystem((tx) =>
          markInboxProcessed(tx, inboxId, "no order matches intent"),
        );
        return;
      }
      orderId = found.orderId;
    }

    // Guard-read: if already terminal, no-op.
    const status = await withTenant({ tenantId }, async (tx) => {
      const o = await getOrderById(tx, orderId!);
      return o?.status ?? null;
    });
    if (!status) {
      await withSystem((tx) => markInboxProcessed(tx, inboxId, "order not found"));
      return;
    }
    if (isTerminal(status)) {
      logger.info(
        { inboxId, orderId, status },
        "applyPaymentWebhook: order already terminal, no-op",
      );
      await withSystem((tx) => markInboxProcessed(tx, inboxId, null));
      return;
    }

    // Out-of-order webhook absorber. tryAdvanceWebhookSeq atomically:
    //   - returns true and sets webhook_processed_seq = inbox.provider_seq
    //     when inbox.provider_seq is strictly greater than the order's
    //     current value, AND
    //   - returns false when inbox.provider_seq is <= the current value
    //     (a stale arrival).
    // A stale arrival is marked processed and we return success — the
    // gateway has already delivered a newer event that drove the saga.
    const advanced = await withTenant({ tenantId }, (tx) =>
      tryAdvanceWebhookSeq(tx, orderId!, inbox.provider_seq),
    );
    if (!advanced) {
      logger.info(
        { inboxId, orderId, providerSeq: inbox.provider_seq },
        "applyPaymentWebhook: stale provider_seq, absorbed by version guard",
      );
      await withSystem((tx) =>
        markInboxProcessed(tx, inboxId, "stale provider_seq"),
      );
      return;
    }

    if (inbox.event_type === "payment_intent.succeeded") {
      await this.advanceToIssued({ tenantId, orderId });
    } else if (
      inbox.event_type === "payment_intent.payment_failed"
      || inbox.event_type === "payment_intent.failed"
    ) {
      await releaseHoldsCompensator(this.deps, {
        tenantId,
        orderId,
        reason: "payment_failed_webhook",
        actor: "worker:payment-webhook",
      });
    } else {
      logger.warn(
        { inboxId, eventType: inbox.event_type },
        "unknown webhook event type",
      );
    }

    await withSystem((tx) => markInboxProcessed(tx, inboxId, null));
  }

  // The compound success path: awaiting_payment -> payment_succeeded ->
  // (ConfirmHolds) -> (IssueTickets) -> issued.
  //
  // Two state transitions (and therefore two attempt-counter bumps and
  // two idempotency keys) so the resolver can resume from either step
  // independently if we crash between them.
  private async advanceToIssued(args: SagaArgs): Promise<void> {
    // Step 1: awaiting_payment -> payment_succeeded + ConfirmHolds.
    await withTenant({ tenantId: args.tenantId }, async (tx) => {
      const { attemptN } = await enterState(tx, {
        orderId: args.orderId,
        fromStatus: OrderState.AWAITING_PAYMENT,
        toStatus: OrderState.PAYMENT_SUCCEEDED,
        actor: "worker:payment-webhook",
      });
      const ctx = buildOutboundCtx({
        tenantId: args.tenantId,
        actorId: "service:box-office",
        idempotencyKey: buildOpKey("confirm", args.orderId, attemptN),
      });
      const resp = await this.deps.fulfillment.confirmHolds(ctx, args.orderId);
      await patchSagaContext(tx, args.orderId, {
        confirmation_id: resp.confirmation_id,
        was_already_confirmed: resp.was_already_confirmed,
      });
    });

    // Step 2: payment_succeeded -> issued + IssueTickets.
    //
    // Partial-issue handling: if fulfillment.issueTickets returns fewer
    // tickets than items expected (i.e. some seats failed to materialize),
    // we route to the partial-issue compensator INSTEAD of completing the
    // transition. The compensator transitions us to pending_resolution +
    // revokes the issued ticket subset + files a support ticket.
    const expectedCount = await withTenant({ tenantId: args.tenantId }, async (tx) => {
      const items = await getOrderItems(tx, args.orderId);
      return items.reduce((s, i) => s + (i.gaQuantity ?? i.quantity), 0);
    });

    let partial = false;
    let issuedTicketIds: string[] = [];

    try {
      await withTenant({ tenantId: args.tenantId }, async (tx) => {
        const { attemptN } = await enterState(tx, {
          orderId: args.orderId,
          fromStatus: OrderState.PAYMENT_SUCCEEDED,
          toStatus: OrderState.ISSUED,
          actor: "worker:payment-webhook",
        });
        const order = await getOrderById(tx, args.orderId);
        if (!order) {
          throw new SagaTransitionError("order vanished before issue", false);
        }
        const ctx = buildOutboundCtx({
          tenantId: args.tenantId,
          actorId: order.buyerId,
          idempotencyKey: buildOpKey("issue", args.orderId, attemptN),
        });
        const resp = await this.deps.fulfillment.issueTickets(ctx, {
          orderId: args.orderId,
          ticketPayload: {
            fields: {
              buyer_id: {
                string_value: order.buyerId,
              },
            },
          },
        });
        await patchSagaContext(tx, args.orderId, {
          ticket_count: resp.tickets.length,
          issued_tickets: resp.tickets.map((ticket) => ({
            ticket_id: ticket.ticket_id,
            qr: ticket.redemption_token,
          })),
          was_already_issued: resp.was_already_issued,
        });

        if (resp.tickets.length < expectedCount) {
          partial = true;
          issuedTicketIds = resp.tickets.map((t) => t.ticket_id);
          // Throw to roll back the issued transition. The catch below
          // routes to the compensator, which enters pending_resolution
          // FROM payment_succeeded — i.e. the rollback puts us back in
          // payment_succeeded, then the compensator advances forward.
          throw new SagaTransitionError("partial issue", false);
        }
      });
    } catch (err) {
      if (partial) {
        await revokeAndFileSupportCompensator(this.deps, {
          tenantId: args.tenantId,
          orderId: args.orderId,
          issuedTicketIds,
          reason: "partial_issue",
        });
        return;
      }
      // Full IssueTickets failure post-charge: refund + release seats +
      // mark failed_post_payment. The compensator owns the state writes;
      // it commits payment_succeeded -> failed_post_payment first, then
      // calls Refund and ReleaseHolds. If either remote call fails the
      // order stays in failed_post_payment and the support ticket is the
      // handoff. See post-bootstrap prompt 03 — "On failure → call
      // payment-gateway Refund + fulfillment-core ReleaseHolds, then
      // failed".
      await refundAndReleaseCompensator(this.deps, {
        tenantId: args.tenantId,
        orderId: args.orderId,
        reason: `issue_failed: ${(err as Error).message}`,
      });
      return;
    }

    logger.info({ orderId: args.orderId }, "saga: order issued");
  }

  // Crash-recovery re-entry point. Called by the recovery worker after
  // it learns about a stuck order via auth.find_stuck_orders. Reads the
  // persisted state and re-runs the appropriate forward step.
  //
  // The forward steps are idempotent at fulfillment-core via the
  // attempt-counter pattern: enterState bumps last_saga_attempt by 1, the
  // next outbound RPC carries the new key, and fulfillment-core returns
  // was_already_*=true if it had already done the work under the prior
  // attempt. This is the same shape as the round-1 walkthrough's "what
  // happens after a crash" answer.
  //
  // Only the two states the recovery scan returns are valid here:
  //   pending           -> re-call submit()
  //   payment_succeeded -> re-call advanceToIssued()
  // Any other state is a programming bug in the worker — we throw so the
  // job error surface in BullMQ catches it loudly.
  async resume(args: SagaArgs): Promise<void> {
    const status = await withTenant({ tenantId: args.tenantId }, async (tx) => {
      const o = await getOrderById(tx, args.orderId);
      return o?.status ?? null;
    });
    if (!status) {
      throw new SagaTransitionError(`resume: order ${args.orderId} not found`, false);
    }
    if (status === OrderState.PENDING) {
      logger.info({ orderId: args.orderId }, "saga: resume from pending");
      await this.submit(args);
      return;
    }
    if (status === OrderState.PAYMENT_SUCCEEDED) {
      logger.info({ orderId: args.orderId }, "saga: resume from payment_succeeded");
      // advanceToIssued's first step expects fromStatus=AWAITING_PAYMENT.
      // For a resume from PAYMENT_SUCCEEDED we skip step 1 (already done)
      // and re-run step 2 only.
      await this.advanceFromPaymentSucceeded(args);
      return;
    }
    if (isTerminal(status)) {
      logger.info(
        { orderId: args.orderId, status },
        "saga: resume no-op (already terminal)",
      );
      return;
    }
    throw new SagaTransitionError(
      `resume: order ${args.orderId} in unexpected state ${status}`,
      false,
    );
  }

  // Step 2 of advanceToIssued, factored out so resume() can re-run it
  // without re-doing the awaiting_payment -> payment_succeeded transition.
  // This is the same code path the webhook handler runs the second time
  // it tries to advance the order to ISSUED.
  private async advanceFromPaymentSucceeded(args: SagaArgs): Promise<void> {
    const expectedCount = await withTenant({ tenantId: args.tenantId }, async (tx) => {
      const items = await getOrderItems(tx, args.orderId);
      return items.reduce((s, i) => s + (i.gaQuantity ?? i.quantity), 0);
    });

    let partial = false;
    let issuedTicketIds: string[] = [];

    try {
      await withTenant({ tenantId: args.tenantId }, async (tx) => {
        const { attemptN } = await enterState(tx, {
          orderId: args.orderId,
          fromStatus: OrderState.PAYMENT_SUCCEEDED,
          toStatus: OrderState.ISSUED,
          actor: "worker:crash-recovery",
        });
        const order = await getOrderById(tx, args.orderId);
        if (!order) {
          throw new SagaTransitionError("order vanished before issue", false);
        }
        const ctx = buildOutboundCtx({
          tenantId: args.tenantId,
          actorId: order.buyerId,
          idempotencyKey: buildOpKey("issue", args.orderId, attemptN),
        });
        const resp = await this.deps.fulfillment.issueTickets(ctx, {
          orderId: args.orderId,
          ticketPayload: {
            fields: {
              buyer_id: {
                string_value: order.buyerId,
              },
            },
          },
        });
        await patchSagaContext(tx, args.orderId, {
          ticket_count: resp.tickets.length,
          issued_tickets: resp.tickets.map((ticket) => ({
            ticket_id: ticket.ticket_id,
            qr: ticket.redemption_token,
          })),
          was_already_issued: resp.was_already_issued,
        });
        if (resp.tickets.length < expectedCount) {
          partial = true;
          issuedTicketIds = resp.tickets.map((t) => t.ticket_id);
          throw new SagaTransitionError("partial issue", false);
        }
      });
    } catch (err) {
      if (partial) {
        await revokeAndFileSupportCompensator(this.deps, {
          tenantId: args.tenantId,
          orderId: args.orderId,
          issuedTicketIds,
          reason: "partial_issue",
        });
        return;
      }
      await refundAndReleaseCompensator(this.deps, {
        tenantId: args.tenantId,
        orderId: args.orderId,
        reason: `issue_failed: ${(err as Error).message}`,
      });
      return;
    }
  }

  // POST /orders/:id/cancel — buyer-initiated. Only valid before payment
  // succeeds; otherwise route to refund.
  async cancel(args: SagaArgs): Promise<void> {
    const status = await withTenant({ tenantId: args.tenantId }, async (tx) => {
      const o = await getOrderById(tx, args.orderId);
      return o?.status ?? null;
    });
    if (!status) throw new SagaTransitionError("order not found", false);
    if (status !== OrderState.AWAITING_PAYMENT) {
      throw new SagaTransitionError(
        `cancel: order ${args.orderId} is in ${status}, not awaiting_payment`,
        false,
      );
    }
    await releaseHoldsCompensator(this.deps, {
      tenantId: args.tenantId,
      orderId: args.orderId,
      reason: "buyer_cancel",
      actor: "http:cancel",
    });
  }

  // Refund: issued -> refund_requested. Auto-advance to refunded happens
  // when the gateway sends a refund webhook (not implemented in this pass).
  async requestRefund(args: SagaArgs): Promise<void> {
    await withTenant({ tenantId: args.tenantId }, async (tx) => {
      const order = await getOrderById(tx, args.orderId);
      if (!order) throw new SagaTransitionError("order not found", false);
      if (order.status !== OrderState.ISSUED) {
        throw new SagaTransitionError(
          `requestRefund: order ${args.orderId} is in ${order.status}, not issued`,
          false,
        );
      }
      if (!order.paymentIntentId) {
        throw new SagaTransitionError("no payment_intent_id on order", false);
      }
      const pendingUntil = order.reschedulePendingUntil;
      if (pendingUntil != null && Date.now() > new Date(pendingUntil).getTime()) {
        throw new SagaTransitionError(
          `requestRefund: reschedule refund window ended at ${new Date(pendingUntil).toISOString()}`,
          false,
        );
      }
      try {
        await this.deps.paymentGateway.refund(order.paymentIntentId, {
          idempotencyKey: `refund:${args.orderId}`,
        });
      } catch (err) {
        if (err instanceof PaymentGatewayError && err.status >= 500) {
          throw new SagaTransitionError(`refund 5xx: ${err.message}`, true);
        }
        throw err;
      }
      await enterState(tx, {
        orderId: args.orderId,
        fromStatus: OrderState.ISSUED,
        toStatus: OrderState.REFUND_REQUESTED,
        actor: "http:refund",
      });
    });
  }
}
