// Exported failure-mock counterparty for fulfillment-core. Box-office's
// saga compensator and scanner-ingest's redemption error paths need to
// observe what happens when fulfillment-core misbehaves: UNAVAILABLE on
// ReserveHolds (drives the saga abort path), UNAVAILABLE on IssueTickets
// after a successful Confirm (drives `pending_resolution` recovery), etc.
//
// Default behaviour is "every method returns UNAVAILABLE" — that's the
// crash-of-counterparty case. Constructor accepts a per-method override
// map so a single test can pin specific methods to OK or to a different
// gRPC status code:
//
//   const mock = await startFulfillmentMockFailure({
//     ReserveHolds: "ok",       // happy reserve
//     IssueTickets: "unavailable", // but issue blows up
//   });
//
// Same wire-level rule as the success mock — real grpc.Server bound at
// 127.0.0.1:0, no client-class stubbing.

import * as grpc from "@grpc/grpc-js";
import {
  FulfillmentService,
  TenantSyncService,
} from "../../src/grpc/proto-loader";

export type FailureMode =
  | "ok"
  | "unavailable"
  | "internal"
  | "deadline_exceeded"
  | "failed_precondition"
  | "not_found";

export interface FulfillmentMockFailureOverrides {
  // Method names match the prompt's PascalCase. Internally we map to
  // the dynamic-client lowerCamelCase identifiers.
  UpsertEventInventory?: FailureMode;
  ApplyEventReschedule?: FailureMode;
  ReserveHolds?: FailureMode;
  ReleaseHolds?: FailureMode;
  ConfirmHolds?: FailureMode;
  IssueTickets?: FailureMode;
  RevokeTickets?: FailureMode;
  GetOrderFulfillmentState?: FailureMode;
  ListTicketsForOrder?: FailureMode;
  ValidateTicketForRedemption?: FailureMode;
  RecordRedemption?: FailureMode;
  // Sync surface
  SyncTenant?: FailureMode;
  SyncUser?: FailureMode;
  SyncMembership?: FailureMode;
  SyncBuyer?: FailureMode;
}

export interface FulfillmentMockHandle {
  server: grpc.Server;
  port: number;
  /** Update overrides at runtime so a test can switch behaviour mid-flow. */
  setOverrides(o: FulfillmentMockFailureOverrides): void;
  stop(): Promise<void>;
}

const STATUS_BY_MODE: Record<Exclude<FailureMode, "ok">, grpc.status> = {
  unavailable: grpc.status.UNAVAILABLE,
  internal: grpc.status.INTERNAL,
  deadline_exceeded: grpc.status.DEADLINE_EXCEEDED,
  failed_precondition: grpc.status.FAILED_PRECONDITION,
  not_found: grpc.status.NOT_FOUND,
};

/**
 * Build a failure-mode FulfillmentService + TenantSyncService server.
 * Defaults to UNAVAILABLE on every method; per-method overrides flip
 * specific methods to "ok" (canned-shape success) or to other failure
 * codes.
 */
export async function startFulfillmentMockFailure(
  initialOverrides: FulfillmentMockFailureOverrides = {}
): Promise<FulfillmentMockHandle> {
  let overrides: FulfillmentMockFailureOverrides = { ...initialOverrides };

  function modeFor(method: keyof FulfillmentMockFailureOverrides): FailureMode {
    return overrides[method] ?? "unavailable";
  }

  function fail(method: keyof FulfillmentMockFailureOverrides, cb: any) {
    const mode = modeFor(method);
    if (mode === "ok") {
      // Caller asked for OK on a failure-mock — return a minimal canned
      // shape. The success mock is the right tool if you want richer
      // shapes, but supporting "ok" overrides here lets a test pin one
      // method green while the rest blow up.
      cb(null, okShape(method));
      return;
    }
    cb({
      code: STATUS_BY_MODE[mode],
      details: `mock failure: ${method} -> ${mode}`,
    });
  }

  function okShape(method: keyof FulfillmentMockFailureOverrides): any {
    switch (method) {
      case "UpsertEventInventory":
        return { was_already_applied: false, version: 1 };
      case "ApplyEventReschedule":
        return {
          applied: true,
          version: 1,
          tickets_revoked_invalid_seats: 0,
        };
      case "ReserveHolds":
        return { hold_ids: [], expires_at: null, was_already_reserved: false };
      case "ReleaseHolds":
        return { released_count: 0, was_already_released: false };
      case "ConfirmHolds":
        return { confirmation_id: "", was_already_confirmed: false };
      case "IssueTickets":
        return { tickets: [], was_already_issued: false };
      case "RevokeTickets":
        return { revoked_count: 0, was_already_revoked: false };
      case "GetOrderFulfillmentState":
        return { state: "STATE_UNSPECIFIED", hold_ids: [], ticket_count: 0 };
      case "ListTicketsForOrder":
        return { tickets: [] };
      case "ValidateTicketForRedemption":
        return { verdict: "NOT_FOUND", ticket: null };
      case "RecordRedemption":
        return {
          was_already_redeemed: false,
          ticket: null,
          redeemed_at: null,
          support_attention_required: false,
        };
      case "SyncTenant":
      case "SyncUser":
      case "SyncMembership":
      case "SyncBuyer":
        return { ack: { outcome: "APPLIED", local_version: 1 } };
      default:
        return {};
    }
  }

  const fulfillmentImpl: grpc.UntypedServiceImplementation = {
    upsertEventInventory: (_c: any, cb: any) => fail("UpsertEventInventory", cb),
    applyEventReschedule: (_c: any, cb: any) => fail("ApplyEventReschedule", cb),
    reserveHolds: (_c: any, cb: any) => fail("ReserveHolds", cb),
    releaseHolds: (_c: any, cb: any) => fail("ReleaseHolds", cb),
    confirmHolds: (_c: any, cb: any) => fail("ConfirmHolds", cb),
    issueTickets: (_c: any, cb: any) => fail("IssueTickets", cb),
    revokeTickets: (_c: any, cb: any) => fail("RevokeTickets", cb),
    getOrderFulfillmentState: (_c: any, cb: any) => fail("GetOrderFulfillmentState", cb),
    listTicketsForOrder: (_c: any, cb: any) => fail("ListTicketsForOrder", cb),
    validateTicketForRedemption: (_c: any, cb: any) =>
      fail("ValidateTicketForRedemption", cb),
    recordRedemption: (_c: any, cb: any) => fail("RecordRedemption", cb),
  };

  const syncImpl: grpc.UntypedServiceImplementation = {
    syncTenant: (_c: any, cb: any) => fail("SyncTenant", cb),
    syncUser: (_c: any, cb: any) => fail("SyncUser", cb),
    syncMembership: (_c: any, cb: any) => fail("SyncMembership", cb),
    syncBuyer: (_c: any, cb: any) => fail("SyncBuyer", cb),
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
    setOverrides(o) {
      overrides = { ...overrides, ...o };
    },
    async stop() {
      await new Promise<void>((resolve) => server.tryShutdown(() => resolve()));
    },
  };
}
