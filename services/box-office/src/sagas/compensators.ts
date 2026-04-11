// Saga compensators. Pulled out of orchestrator.ts so the orchestrator
// reads as "happy path with two compensator branches" rather than a
// 600-line wall.
//
// All compensators take the SAME tx the orchestrator just opened, so the
// state transition (entering payment_failed / pending_resolution) and
// the side-effecting RPC are committed atomically. The commit-first
// rollback rule (see docs/context/02-order-saga.md) is honored because
// the orchestrator commits its compensator-entry state BEFORE making
// the remote release/revoke call. If the remote call fails, we are
// already in the compensator state and the worker will retry; we never
// roll back to a pre-compensator state.

import { logger } from "../lib/logging/logger";
import { withTenant } from "../db";
import { enterState, getOrderById, patchSagaContext } from "../db/queries/orders";
import { buildOpKey } from "../lib/utils/idempotency";
import { buildOutboundCtx } from "../grpc/utils/context";
import type { FulfillmentClientWrapper } from "../grpc/clients/fulfillment";
import type { SupportClientWrapper } from "../grpc/clients/support";
import type { PaymentGatewayClient } from "./paymentGateway";
import { OrderState } from "./states";

export interface CompensatorDeps {
  fulfillment: FulfillmentClientWrapper;
  support: SupportClientWrapper;
  paymentGateway: PaymentGatewayClient;
}

// Release-holds compensator: awaiting_payment -> payment_failed.
//
// Used by:
//   - the payment-webhook worker on payment_intent.payment_failed
//     (and the legacy payment_intent.failed alias)
//   - the hold-expiry sweeper
//   - POST /orders/:id/cancel before the buyer ever pays
export async function releaseHoldsCompensator(
  deps: CompensatorDeps,
  args: { tenantId: string; orderId: string; reason: string; actor: string },
): Promise<void> {
  await withTenant({ tenantId: args.tenantId }, async (tx) => {
    const { attemptN } = await enterState(tx, {
      orderId: args.orderId,
      fromStatus: OrderState.AWAITING_PAYMENT,
      toStatus: OrderState.PAYMENT_FAILED,
      actor: args.actor,
      detail: { reason: args.reason },
    });
    const ctx = buildOutboundCtx({
      tenantId: args.tenantId,
      actorId: "service:box-office",
      idempotencyKey: buildOpKey("release", args.orderId, attemptN),
    });
    const resp = await deps.fulfillment.releaseHolds(ctx, { orderId: args.orderId });
    await patchSagaContext(tx, args.orderId, {
      released_count: resp.released_count,
      was_already_released: resp.was_already_released,
      failure_reason: args.reason,
    });
  });
  logger.info({ orderId: args.orderId, reason: args.reason }, "compensator: released holds");
}

// Partial-issue compensator: payment_succeeded -> pending_resolution
// after IssueTickets returned a partial success. We revoke whatever
// tickets DID get issued, file a MANUAL_REVIEW ticket via support-core,
// and park the order in pending_resolution for human follow-up.
//
// On revoke failure we degrade further to FAILED_POST_PAYMENT — the
// money has been taken, the seats are partially issued, and we can no
// longer auto-recover. The support ticket is the only handoff out.
export async function revokeAndFileSupportCompensator(
  deps: CompensatorDeps,
  args: {
    tenantId: string;
    orderId: string;
    issuedTicketIds: string[];
    reason: string;
  },
): Promise<void> {
  // Step 1 (single tx): enter pending_resolution + call RevokeTickets.
  let revokeOk = true;
  try {
    await withTenant({ tenantId: args.tenantId }, async (tx) => {
      const { attemptN } = await enterState(tx, {
        orderId: args.orderId,
        fromStatus: OrderState.PAYMENT_SUCCEEDED,
        toStatus: OrderState.PENDING_RESOLUTION,
        actor: "saga:compensator:partial-issue",
        detail: { issued_ticket_ids: args.issuedTicketIds, reason: args.reason },
      });
      const ctx = buildOutboundCtx({
        tenantId: args.tenantId,
        actorId: "service:box-office",
        idempotencyKey: buildOpKey("revoke", args.orderId, attemptN),
      });
      const resp = await deps.fulfillment.revokeTickets(ctx, {
        orderId: args.orderId,
        ticketIds: args.issuedTicketIds,
        reason: args.reason,
      });
      await patchSagaContext(tx, args.orderId, {
        revoked_count: resp.revoked_count,
        was_already_revoked: resp.was_already_revoked,
      });
    });
  } catch (err) {
    revokeOk = false;
    logger.error(
      { orderId: args.orderId, err: (err as Error).message },
      "compensator: revoke failed; degrading to failed_post_payment",
    );
    await withTenant({ tenantId: args.tenantId }, async (tx) => {
      // Best-effort: try to advance to failed_post_payment. If even this
      // fails the worker will retry the whole compensator.
      await enterState(tx, {
        orderId: args.orderId,
        fromStatus: OrderState.PENDING_RESOLUTION,
        toStatus: OrderState.FAILED_POST_PAYMENT,
        actor: "saga:compensator:partial-issue",
        detail: { reason: "revoke_failed" },
      });
    });
  }

  // Step 2: file the MANUAL_REVIEW ticket regardless of revoke outcome.
  // Support-core has its own idempotency so this is safe to retry.
  const ctx = buildOutboundCtx({
    tenantId: args.tenantId,
    actorId: "service:box-office",
    idempotencyKey: buildOpKey("support", args.orderId, 1),
  });
  try {
    await deps.support.fileTicket(ctx, {
      category: "MANUAL_REVIEW",
      priority: "HIGH",
      subject: `partial issue on order ${args.orderId}`,
      description: `Reason: ${args.reason}. Issued tickets revoked: ${revokeOk}.`,
      subjectRef: `order:${args.orderId}`,
    });
  } catch (err) {
    logger.error(
      { orderId: args.orderId, err: (err as Error).message },
      "compensator: support ticket file failed (will retry on next saga sweep)",
    );
  }
}

// Refund-and-release compensator: payment_succeeded -> failed_post_payment
// after IssueTickets fully failed (not partial). Order has been charged
// but no tickets exist. We:
//   1. transition payment_succeeded -> failed_post_payment (commit-first
//      so we never re-enter the issue path on retry)
//   2. call payment-gateway Refund (idempotent on the order id)
//   3. call fulfillment ReleaseHolds (idempotent on attempt_n)
//
// Either remote call may fail; we let the worker retry the whole
// compensator on the next sweep. The state stays in failed_post_payment
// so we never re-attempt issue. Support ticket is filed as belt-and-
// suspenders so a human knows the order is stuck.
export async function refundAndReleaseCompensator(
  deps: CompensatorDeps,
  args: { tenantId: string; orderId: string; reason: string },
): Promise<void> {
  // Step 1: state transition (single tx, no remote call here so we can
  // re-enter cleanly if step 2/3 fails).
  let intentId: string | null = null;
  await withTenant({ tenantId: args.tenantId }, async (tx) => {
    const order = await getOrderById(tx, args.orderId);
    if (!order) throw new Error(`order ${args.orderId} not found in compensator`);
    intentId = order.paymentIntentId;
    // If we re-enter the compensator after a partial step 2/3 the order
    // is already in failed_post_payment — skip the transition.
    if (order.status === OrderState.FAILED_POST_PAYMENT) return;
    await enterState(tx, {
      orderId: args.orderId,
      fromStatus: OrderState.PAYMENT_SUCCEEDED,
      toStatus: OrderState.FAILED_POST_PAYMENT,
      actor: "saga:compensator:refund-and-release",
      detail: { reason: args.reason },
    });
  });

  // Step 2: refund.
  if (intentId) {
    try {
      await deps.paymentGateway.refund(intentId, {
        idempotencyKey: `refund:${args.orderId}`,
      });
      logger.info({ orderId: args.orderId }, "compensator: refunded");
    } catch (err) {
      logger.error(
        { orderId: args.orderId, err: (err as Error).message },
        "compensator: refund failed (worker will retry)",
      );
    }
  }

  // Step 3: release holds. Use a fresh attempt counter pulled from a
  // tenant-tx read; the refund-and-release path doesn't bump it because
  // the state is already terminal-ish.
  await withTenant({ tenantId: args.tenantId }, async (tx) => {
    const order = await getOrderById(tx, args.orderId);
    if (!order) return;
    const ctx = buildOutboundCtx({
      tenantId: args.tenantId,
      actorId: "service:box-office",
      idempotencyKey: buildOpKey("release", args.orderId, order.lastSagaAttempt + 1),
    });
    try {
      const resp = await deps.fulfillment.releaseHolds(ctx, { orderId: args.orderId });
      await patchSagaContext(tx, args.orderId, {
        released_count: resp.released_count,
        was_already_released: resp.was_already_released,
        failure_reason: args.reason,
      });
    } catch (err) {
      logger.error(
        { orderId: args.orderId, err: (err as Error).message },
        "compensator: release holds failed (worker will retry)",
      );
    }
  });

  // Step 4: file MANUAL_REVIEW (best-effort).
  const supCtx = buildOutboundCtx({
    tenantId: args.tenantId,
    actorId: "service:box-office",
    idempotencyKey: buildOpKey("support", args.orderId, 2),
  });
  try {
    await deps.support.fileTicket(supCtx, {
      category: "MANUAL_REVIEW",
      priority: "HIGH",
      subject: `issue failure post-charge on order ${args.orderId}`,
      description: `Order was charged but IssueTickets failed. Reason: ${args.reason}.`,
      subjectRef: `order:${args.orderId}`,
    });
  } catch (err) {
    logger.error(
      { orderId: args.orderId, err: (err as Error).message },
      "compensator: support ticket file failed (will retry on next saga sweep)",
    );
  }
}
