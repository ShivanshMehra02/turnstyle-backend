// In-process mock of fulfillment-core's FulfillmentService gRPC server.
// Boots a real @grpc/grpc-js Server bound to 127.0.0.1:0 and serves the
// happy-path responses for ReserveHolds, ConfirmHolds, IssueTickets,
// ReleaseHolds, RevokeTickets, ListTicketsForOrder. The mock loads the
// box-office copy of the proto (services/box-office/proto/client/
// fulfillment.proto) so it stays self-contained inside box-office's
// source tree — we are NOT importing fulfillment-core's source.
//
// Idempotency:
// Every mutating method keeps an in-memory Map keyed on
// ctx.idempotency_key. A second call with the same key returns the
// originally-stored response with `was_already_*=true`. This mirrors
// the real fulfillment-core behavior described in the .proto file
// (idempotency-replay envelope).
//
// Determinism:
// Hold ids and ticket ids are derived from the request via UUIDv5
// over (order_id, seat_id) so two test runs produce the same ids and
// snapshot assertions stay stable.
//
// The mock records every call into a `calls` array on the returned
// handle so tests can assert ordering, idempotency keys, and the
// arguments observed.

import * as grpc from "@grpc/grpc-js";
import { loadSync } from "@grpc/proto-loader";
import { join } from "node:path";
import { createHash } from "node:crypto";

const PROTO_DIR = join(import.meta.dir, "../../proto");
// keepCase: true so the JS handler API matches the snake_case in the
// .proto file verbatim. Wire format is field-number-based, so this
// interops fine with the box-office client wrapper which loads with
// keepCase: false.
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

export interface MockCall {
  method: string;
  idempotencyKey: string;
  request: Record<string, unknown>;
}

export interface MockHandle {
  port: number;
  address: string;
  calls: MockCall[];
  // Test knob: when true, IssueTickets emits one fewer ticket than was
  // reserved for the order (min 1). Drives the partial-issue
  // compensator branch from a pure success-mock setup.
  forcePartialIssue: boolean;
  stop: () => Promise<void>;
}

// Deterministic UUID-shaped id derived from a sha1 over the inputs.
// Stable across test runs so snapshots match.
function deterministicId(prefix: string, ...parts: string[]): string {
  const h = createHash("sha1").update(parts.join("|")).digest("hex");
  // Format as a UUID v5-shaped string (8-4-4-4-12).
  const uuid = [
    h.slice(0, 8),
    h.slice(8, 12),
    "5" + h.slice(13, 16),
    "8" + h.slice(17, 20),
    h.slice(20, 32),
  ].join("-");
  return prefix + ":" + uuid;
}

function nowTs() {
  return { seconds: Math.floor(Date.now() / 1000), nanos: 0 };
}

export async function startFulfillmentSuccessMock(): Promise<MockHandle> {
  const def = loadSync(join(PROTO_DIR, "client/fulfillment.proto"), PROTO_OPTS);
  const pkg = grpc.loadPackageDefinition(def) as any;
  const svcDef = pkg.turnstyle.fulfillment.v1.FulfillmentService.service;

  const server = new grpc.Server();
  const calls: MockCall[] = [];
  // Forward reference to the handle so the IssueTickets closure can
  // read `forcePartialIssue` at call time (set from tests after rig
  // construction).
  const handle: MockHandle = {
    port: 0,
    address: "",
    calls,
    forcePartialIssue: false,
    stop: async () => {},
  };

  // Idempotency stores. Key = ctx.idempotency_key.
  const reserveStore = new Map<string, any>();
  const confirmStore = new Map<string, any>();
  const issueStore = new Map<string, any>();
  const releaseStore = new Map<string, any>();
  const revokeStore = new Map<string, any>();

  // Secondary index: order_id -> total unit count that was reserved.
  // IssueTickets only carries the order_id, so we derive the number of
  // tickets to mint from what ReserveHolds saw for that order. For GA
  // items that's the quantity; for reserved-seat items it's the number
  // of seat_ids. If the same order reserves twice, the later reserve
  // overwrites (this matches real fulfillment-core semantics: a replay
  // with the same key wins the original count; a new reserve with a new
  // key replaces). For the integration tests we only ever reserve once.
  const reservedUnitsByOrder = new Map<string, number>();
  function unitsFromItems(items: any[] | undefined): number {
    if (!items || items.length === 0) return 1;
    let total = 0;
    for (const it of items) {
      if (it?.ga?.quantity != null) {
        total += Number(it.ga.quantity) || 0;
      } else if (it?.seats?.seat_ids?.length != null) {
        total += it.seats.seat_ids.length;
      } else {
        total += 1;
      }
    }
    return total > 0 ? total : 1;
  }

  function record(method: string, req: any) {
    calls.push({
      method,
      idempotencyKey: req?.ctx?.idempotency_key ?? "",
      request: req ?? {},
    });
  }

  server.addService(svcDef, {
    ReserveHolds: (call: any, cb: any) => {
      const req = call.request;
      record("ReserveHolds", req);
      const key = req.ctx?.idempotency_key ?? "";
      if (reserveStore.has(key)) {
        const orig = reserveStore.get(key);
        return cb(null, { ...orig, was_already_reserved: true });
      }
      // One hold id per item; deterministic over (order_id, item index).
      const items = req.items ?? [];
      const hold_ids = items.map((_: unknown, i: number) =>
        deterministicId("hold", req.order_id, String(i)),
      );
      const resp = {
        hold_ids,
        expires_at: {
          seconds: Math.floor(Date.now() / 1000) + (req.ttl_seconds ?? 600),
          nanos: 0,
        },
        was_already_reserved: false,
      };
      reserveStore.set(key, resp);
      // Record the unit count so a later IssueTickets for this order
      // mints the right number of tickets. Real fulfillment-core tracks
      // this via event_seats / holds; the mock just memoizes.
      if (req.order_id) {
        reservedUnitsByOrder.set(req.order_id, unitsFromItems(items));
      }
      cb(null, resp);
    },

    ReleaseHolds: (call: any, cb: any) => {
      const req = call.request;
      record("ReleaseHolds", req);
      const key = req.ctx?.idempotency_key ?? "";
      if (releaseStore.has(key)) {
        const orig = releaseStore.get(key);
        return cb(null, { ...orig, was_already_released: true });
      }
      const resp = {
        released_count: (req.hold_ids?.length ?? 0) || 1,
        was_already_released: false,
      };
      releaseStore.set(key, resp);
      cb(null, resp);
    },

    ConfirmHolds: (call: any, cb: any) => {
      const req = call.request;
      record("ConfirmHolds", req);
      const key = req.ctx?.idempotency_key ?? "";
      if (confirmStore.has(key)) {
        const orig = confirmStore.get(key);
        return cb(null, { ...orig, was_already_confirmed: true });
      }
      const resp = {
        confirmation_id: deterministicId("cnf", req.order_id),
        was_already_confirmed: false,
      };
      confirmStore.set(key, resp);
      cb(null, resp);
    },

    IssueTickets: (call: any, cb: any) => {
      const req = call.request;
      record("IssueTickets", req);
      const key = req.ctx?.idempotency_key ?? "";
      if (issueStore.has(key)) {
        const orig = issueStore.get(key);
        return cb(null, { ...orig, was_already_issued: true });
      }
      // Cross-reference the prior reserve to determine how many
      // tickets to mint. The saga's IssueTickets call carries only
      // order_id, so we memoize the unit count at reserve time and
      // read it back here. Defaults to 1 if no prior reserve was seen
      // (tests that drive IssueTickets directly, without going through
      // the full saga).
      let units = reservedUnitsByOrder.get(req.order_id) ?? 1;
      if (handle.forcePartialIssue && units > 1) units -= 1;
      const tickets = Array.from({ length: units }, (_v, i) => ({
        ticket_id: deterministicId("tkt", req.order_id, String(i)),
        order_id: req.order_id,
        event_id: "",
        tier_id: "",
        seat_id: "",
        status: "TICKET_VALID",
        redemption_token: deterministicId("rdt", req.order_id, String(i)),
        version: 1,
        issued_at: nowTs(),
      }));
      const resp = { tickets, was_already_issued: false };
      issueStore.set(key, resp);
      cb(null, resp);
    },

    RevokeTickets: (call: any, cb: any) => {
      const req = call.request;
      record("RevokeTickets", req);
      const key = req.ctx?.idempotency_key ?? "";
      if (revokeStore.has(key)) {
        const orig = revokeStore.get(key);
        return cb(null, { ...orig, was_already_revoked: true });
      }
      const resp = {
        revoked_count: (req.ticket_ids?.length ?? 0) || 1,
        was_already_revoked: false,
      };
      revokeStore.set(key, resp);
      cb(null, resp);
    },

    ListTicketsForOrder: (call: any, cb: any) => {
      const req = call.request;
      record("ListTicketsForOrder", req);
      // Reflect any tickets we issued for this order_id.
      const tickets: any[] = [];
      for (const v of issueStore.values()) {
        for (const t of v.tickets ?? []) {
          if (t.order_id === req.order_id) tickets.push(t);
        }
      }
      cb(null, { tickets });
    },

    ListAvailableSeats: (call: any, cb: any) => {
      const req = call.request;
      record("ListAvailableSeats", req);
      // Deterministic stub seat list for box-office integration tests.
      // Real fulfillment-core populates this from event_seats; we just
      // need something stable for the mock.
      const limit = Number(req.limit ?? 10) || 10;
      const seats = Array.from({ length: Math.min(limit, 5) }, (_v, i) => ({
        seat_id: deterministicId("seat", req.event_id, String(i)),
        section_id: deterministicId("sec", req.event_id),
        seat_label: `A${i + 1}`,
        tier_id: req.tier_id || deterministicId("tier", req.event_id),
      }));
      cb(null, { seats });
    },

    // The remaining methods are not exercised by box-office's test
    // matrix but are listed here so the service is fully implemented
    // (grpc-js complains otherwise).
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

  handle.port = port;
  handle.address = `127.0.0.1:${port}`;
  handle.stop = () =>
    new Promise<void>((resolve) => {
      server.tryShutdown(() => resolve());
    });
  return handle;
}
