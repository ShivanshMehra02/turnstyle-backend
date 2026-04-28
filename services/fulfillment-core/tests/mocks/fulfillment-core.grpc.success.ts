// Exported success-mock counterparty for fulfillment-core. Box-office
// and scanner-ingest import this from their own integration tests so
// they can run their saga and redemption code against a real
// @grpc/grpc-js wire without standing up the full fulfillment-core
// container + database.
//
// Wire-level rule (from the post-bootstrap shared preamble): we DO NOT
// stub the client class. We stand up a real `grpc.Server` bound to
// `127.0.0.1:0`, register every method of FulfillmentService and
// TenantSyncService, and let consumers connect with their own
// dynamic client. Idempotency replays are honoured by storing the
// canned response keyed on `ctx.idempotency_key` and returning the
// SAME response on a second call with the same key (with
// `was_already_*=true` flipped on).

import * as grpc from "@grpc/grpc-js";
import { randomUUID } from "crypto";
import {
  FulfillmentService,
  TenantSyncService,
} from "../../src/grpc/proto-loader";

export interface FulfillmentMockHandle {
  server: grpc.Server;
  port: number;
  /** Hard reset of the in-memory idempotency cache. */
  reset(): void;
  stop(): Promise<void>;
}

interface CallContext {
  ctx?: { idempotency_key?: string; tenant_id?: string };
}

/**
 * Build a happy-path FulfillmentService + TenantSyncService server.
 * Every method returns a realistic-shaped response and replays via the
 * idempotency cache.
 */
export async function startFulfillmentMockSuccess(): Promise<FulfillmentMockHandle> {
  // op -> idempotency_key -> canned response
  const idemCache = new Map<string, Map<string, any>>();

  function replay<T>(op: string, req: CallContext, build: () => T): T {
    const key = req?.ctx?.idempotency_key;
    if (!key) return build();
    const bucket = idemCache.get(op) ?? new Map<string, any>();
    if (bucket.has(key)) {
      // Re-return the canned response with the was_already_* flag
      // flipped on so callers can assert replay semantics.
      const cached = bucket.get(key);
      return markReplayed(op, cached) as T;
    }
    const fresh = build();
    bucket.set(key, fresh);
    idemCache.set(op, bucket);
    return fresh;
  }

  function markReplayed(op: string, res: any): any {
    switch (op) {
      case "UpsertEventInventory":
        return { ...res, was_already_applied: true };
      case "ReserveHolds":
        return { ...res, was_already_reserved: true };
      case "ReleaseHolds":
        return { ...res, was_already_released: true };
      case "ConfirmHolds":
        return { ...res, was_already_confirmed: true };
      case "IssueTickets":
        return { ...res, was_already_issued: true };
      case "RevokeTickets":
        return { ...res, was_already_revoked: true };
      case "ApplyEventReschedule":
        return { ...res };
      case "RecordRedemption":
        return { ...res, was_already_redeemed: true };
      default:
        return res;
    }
  }

  function nowTs() {
    const ms = Date.now();
    return { seconds: Math.floor(ms / 1000), nanos: (ms % 1000) * 1e6 };
  }

  function plusSeconds(seconds: number) {
    const ms = Date.now() + seconds * 1000;
    return { seconds: Math.floor(ms / 1000), nanos: (ms % 1000) * 1e6 };
  }

  // ---- FulfillmentService impl ----

  const fulfillmentImpl: grpc.UntypedServiceImplementation = {
    upsertEventInventory(call: any, cb: any) {
      const req = call.request;
      const res = replay("UpsertEventInventory", req, () => ({
        was_already_applied: false,
        version: Number(req.version ?? 1),
      }));
      cb(null, res);
    },

    applyEventReschedule(call: any, cb: any) {
      const req = call.request;
      const res = replay("ApplyEventReschedule", req, () => ({
        applied: true,
        version: Number(req.inventory_version ?? 1),
        tickets_revoked_invalid_seats: 0,
      }));
      cb(null, res);
    },

    reserveHolds(call: any, cb: any) {
      const req = call.request;
      const res = replay("ReserveHolds", req, () => {
        const items = req.items ?? [];
        const holdIds = items.map(() => randomUUID());
        return {
          hold_ids: holdIds,
          expires_at: plusSeconds(Number(req.ttl_seconds ?? 600)),
          was_already_reserved: false,
        };
      });
      cb(null, res);
    },

    releaseHolds(call: any, cb: any) {
      const req = call.request;
      const res = replay("ReleaseHolds", req, () => ({
        released_count: (req.hold_ids?.length ?? 0) || 1,
        was_already_released: false,
      }));
      cb(null, res);
    },

    confirmHolds(call: any, cb: any) {
      const req = call.request;
      const res = replay("ConfirmHolds", req, () => ({
        confirmation_id: randomUUID(),
        was_already_confirmed: false,
      }));
      cb(null, res);
    },

    issueTickets(call: any, cb: any) {
      const req = call.request;
      const res = replay("IssueTickets", req, () => {
        const ticket = {
          ticket_id: randomUUID(),
          order_id: req.order_id,
          event_id: "evt-mock",
          tier_id: "tier-mock",
          seat_id: "",
          status: "TICKET_VALID",
          redemption_token: randomUUID().replace(/-/g, ""),
          version: 1,
          issued_at: nowTs(),
        };
        return {
          tickets: [ticket],
          was_already_issued: false,
        };
      });
      cb(null, res);
    },

    revokeTickets(call: any, cb: any) {
      const req = call.request;
      const res = replay("RevokeTickets", req, () => ({
        revoked_count: (req.ticket_ids?.length ?? 0) || 1,
        was_already_revoked: false,
      }));
      cb(null, res);
    },

    getOrderFulfillmentState(_call: any, cb: any) {
      // Reads are not idempotency-keyed; return a stable shape.
      cb(null, {
        state: "ISSUED",
        hold_ids: [],
        ticket_count: 1,
      });
    },

    listTicketsForOrder(call: any, cb: any) {
      cb(null, {
        tickets: [
          {
            ticket_id: randomUUID(),
            order_id: call.request.order_id,
            event_id: "evt-mock",
            tier_id: "tier-mock",
            seat_id: "",
            status: "TICKET_VALID",
            redemption_token: randomUUID().replace(/-/g, ""),
            version: 1,
            issued_at: nowTs(),
          },
        ],
      });
    },

    validateTicketForRedemption(call: any, cb: any) {
      cb(null, {
        verdict: "VALID",
        ticket: {
          ticket_id: randomUUID(),
          order_id: "order-mock",
          event_id: call.request.event_id,
          tier_id: "tier-mock",
          seat_id: "",
          status: "TICKET_VALID",
          redemption_token: call.request.redemption_token,
          version: 1,
          issued_at: nowTs(),
        },
      });
    },

    recordRedemption(call: any, cb: any) {
      const req = call.request;
      const res = replay("RecordRedemption", req, () => ({
        was_already_redeemed: false,
        ticket: {
          ticket_id: randomUUID(),
          order_id: "order-mock",
          event_id: req.event_id,
          tier_id: "tier-mock",
          seat_id: "",
          status: "TICKET_REDEEMED",
          redemption_token: req.redemption_token,
          version: 1,
          issued_at: nowTs(),
        },
        redeemed_at: nowTs(),
        support_attention_required: false,
      }));
      cb(null, res);
    },
  };

  // ---- TenantSyncService impl ----
  // Receivers ack with SyncAck { outcome, local_version }. Mock always
  // says APPLIED at version=1 unless overridden.

  const syncImpl: grpc.UntypedServiceImplementation = {
    syncTenant(call: any, cb: any) {
      cb(null, {
        ack: {
          outcome: "APPLIED",
          local_version: Number(call.request.tenant?.version ?? 1),
        },
      });
    },
    syncUser(call: any, cb: any) {
      cb(null, {
        ack: {
          outcome: "APPLIED",
          local_version: Number(call.request.user?.version ?? 1),
        },
      });
    },
    syncMembership(call: any, cb: any) {
      cb(null, {
        ack: {
          outcome: "APPLIED",
          local_version: Number(call.request.membership?.version ?? 1),
        },
      });
    },
    syncBuyer(call: any, cb: any) {
      cb(null, {
        ack: {
          outcome: "APPLIED",
          local_version: Number(call.request.buyer?.version ?? 1),
        },
      });
    },
  };

  const server = new grpc.Server();
  server.addService(FulfillmentService.service, fulfillmentImpl);
  server.addService(TenantSyncService.service, syncImpl);

  const port = await new Promise<number>((resolve, reject) => {
    server.bindAsync(
      "127.0.0.1:0",
      grpc.ServerCredentials.createInsecure(),
      (err, p) => (err ? reject(err) : resolve(p))
    );
  });

  return {
    server,
    port,
    reset() {
      idemCache.clear();
    },
    async stop() {
      await new Promise<void>((resolve) => server.tryShutdown(() => resolve()));
    },
  };
}
