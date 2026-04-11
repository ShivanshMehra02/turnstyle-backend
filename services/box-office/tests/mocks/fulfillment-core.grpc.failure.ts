// Failure twin of fulfillment-core.grpc.success.ts. Same proto, same
// 127.0.0.1:0 binding pattern, same call-recording. Default behavior is
// to return UNAVAILABLE for every method, mirroring "fulfillment-core
// is down". An overrides map lets a single test selectively allow some
// methods to succeed and others to fail — for instance, the
// order-fulfillment-issue-fails integration test wants ReserveHolds and
// ConfirmHolds to succeed but IssueTickets to FAILED_PRECONDITION,
// driving the partial-issue compensator branch.
//
// Verdicts:
//   "ok"                     → return the same happy-path payload
//                              shape (one hold/ticket id).
//   "unavailable" (default)  → grpc UNAVAILABLE
//   "failed-precondition"    → grpc FAILED_PRECONDITION
//   "internal"               → grpc INTERNAL
//
// The mock is intentionally simple — it does NOT track idempotency
// across calls for the OK verdict (failure tests don't exercise
// replay; the success mock covers that).

import * as grpc from "@grpc/grpc-js";
import { loadSync } from "@grpc/proto-loader";
import { join } from "node:path";
import { createHash } from "node:crypto";

const PROTO_DIR = join(import.meta.dir, "../../proto");
const PROTO_OPTS = {
  keepCase: true,
  longs: String,
  enums: String,
  defaults: true,
  oneofs: true,
  includeDirs: [
    join(PROTO_DIR, "common"),
    join(PROTO_DIR, "client"),
    join(PROTO_DIR, "server"),
  ],
};

export type Verdict = "ok" | "unavailable" | "failed-precondition" | "internal";

export type FulfillmentMethod =
  | "ReserveHolds"
  | "ReleaseHolds"
  | "ConfirmHolds"
  | "IssueTickets"
  | "RevokeTickets"
  | "ListTicketsForOrder";

export interface FulfillmentFailureOverrides {
  ReserveHolds?: Verdict;
  ReleaseHolds?: Verdict;
  ConfirmHolds?: Verdict;
  IssueTickets?: Verdict;
  RevokeTickets?: Verdict;
  ListTicketsForOrder?: Verdict;
}

export interface FailureMockCall {
  method: string;
  idempotencyKey: string;
  request: Record<string, unknown>;
}

export interface FailureMockHandle {
  port: number;
  address: string;
  calls: FailureMockCall[];
  stop: () => Promise<void>;
}

function deterministicId(prefix: string, ...parts: string[]): string {
  const h = createHash("sha1").update(parts.join("|")).digest("hex");
  const uuid = [
    h.slice(0, 8),
    h.slice(8, 12),
    "5" + h.slice(13, 16),
    "8" + h.slice(17, 20),
    h.slice(20, 32),
  ].join("-");
  return prefix + ":" + uuid;
}

function statusFor(v: Verdict): grpc.status {
  switch (v) {
    case "unavailable":
      return grpc.status.UNAVAILABLE;
    case "failed-precondition":
      return grpc.status.FAILED_PRECONDITION;
    case "internal":
      return grpc.status.INTERNAL;
    default:
      return grpc.status.UNKNOWN;
  }
}

export async function startFulfillmentFailureMock(
  overrides: FulfillmentFailureOverrides = {},
): Promise<FailureMockHandle> {
  const def = loadSync(join(PROTO_DIR, "client/fulfillment.proto"), PROTO_OPTS);
  const pkg = grpc.loadPackageDefinition(def) as any;
  const svcDef = pkg.turnstyle.fulfillment.v1.FulfillmentService.service;

  const server = new grpc.Server();
  const calls: FailureMockCall[] = [];

  function record(method: string, req: any) {
    calls.push({
      method,
      idempotencyKey: req?.ctx?.idempotency_key ?? "",
      request: req ?? {},
    });
  }

  function dispatch(method: FulfillmentMethod, req: any, cb: any) {
    record(method, req);
    const v: Verdict = overrides[method] ?? "unavailable";
    if (v !== "ok") {
      return cb({ code: statusFor(v), message: `mock fulfillment ${method} ${v}` });
    }
    // OK verdict: return a minimal happy-path response shape.
    switch (method) {
      case "ReserveHolds": {
        const items = req.items ?? [];
        return cb(null, {
          hold_ids: items.map((_: unknown, i: number) =>
            deterministicId("hold", req.order_id, String(i)),
          ),
          expires_at: {
            seconds: Math.floor(Date.now() / 1000) + (req.ttl_seconds ?? 600),
            nanos: 0,
          },
          was_already_reserved: false,
        });
      }
      case "ReleaseHolds":
        return cb(null, {
          released_count: (req.hold_ids?.length ?? 0) || 1,
          was_already_released: false,
        });
      case "ConfirmHolds":
        return cb(null, {
          confirmation_id: deterministicId("cnf", req.order_id),
          was_already_confirmed: false,
        });
      case "IssueTickets":
        return cb(null, {
          tickets: [
            {
              ticket_id: deterministicId("tkt", req.order_id, "0"),
              order_id: req.order_id,
              event_id: "",
              tier_id: "",
              seat_id: "",
              status: "TICKET_VALID",
              redemption_token: deterministicId("rdt", req.order_id, "0"),
              version: 1,
              issued_at: { seconds: Math.floor(Date.now() / 1000), nanos: 0 },
            },
          ],
          was_already_issued: false,
        });
      case "RevokeTickets":
        return cb(null, {
          revoked_count: (req.ticket_ids?.length ?? 0) || 1,
          was_already_revoked: false,
        });
      case "ListTicketsForOrder":
        return cb(null, { tickets: [] });
    }
  }

  server.addService(svcDef, {
    ReserveHolds: (call: any, cb: any) => dispatch("ReserveHolds", call.request, cb),
    ReleaseHolds: (call: any, cb: any) => dispatch("ReleaseHolds", call.request, cb),
    ConfirmHolds: (call: any, cb: any) => dispatch("ConfirmHolds", call.request, cb),
    IssueTickets: (call: any, cb: any) => dispatch("IssueTickets", call.request, cb),
    RevokeTickets: (call: any, cb: any) => dispatch("RevokeTickets", call.request, cb),
    ListTicketsForOrder: (call: any, cb: any) =>
      dispatch("ListTicketsForOrder", call.request, cb),
    UpsertEventInventory: (_call: any, cb: any) =>
      cb(null, { was_already_applied: false, version: 1 }),
    GetOrderFulfillmentState: (_call: any, cb: any) =>
      cb(null, { state: "STATE_UNSPECIFIED", hold_ids: [], ticket_count: 0 }),
    ValidateTicketForRedemption: (_call: any, cb: any) =>
      cb(null, { verdict: "VERDICT_UNSPECIFIED", ticket: null }),
    RecordRedemption: (_call: any, cb: any) =>
      cb(null, { was_already_redeemed: false, ticket: null }),
  });

  const port: number = await new Promise((resolve, reject) => {
    server.bindAsync(
      "127.0.0.1:0",
      grpc.ServerCredentials.createInsecure(),
      (err, p) => (err ? reject(err) : resolve(p)),
    );
  });

  return {
    port,
    address: `127.0.0.1:${port}`,
    calls,
    stop: () =>
      new Promise<void>((resolve) => {
        server.tryShutdown(() => resolve());
      }),
  };
}
