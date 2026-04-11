// Wire-level success mock for support-core's gRPC surface.
//
// Consumed by identity-core's integration tests when it wants to exercise
// the real gRPC client (serialization, idempotency keys, error mapping)
// against a canned-but-realistic responder. Spins up a real
// `@grpc/grpc-js` Server bound to 127.0.0.1:0 (free port) registering the
// actual `support.proto` + `sync.proto` definitions via
// `@grpc/proto-loader`. Identity-core's test points its real client at
// the returned port and gets back proto messages that match the live
// support-core happy path.
//
// IMPORTANT: this file MUST NOT import anything from
// `services/support-core/src/`. Doing so would couple identity-core's
// tests to support-core's DB layer, RLS, workers, etc. — exactly the
// thing the mock-counterparty pattern is supposed to prevent. The proto
// files are the only shared surface, and they're sacred (rule 5).
//
// State held in per-server Maps so the same `correlation_id` returns
// `was_already_filed=true` on replay. Each `startMock()` call gets a
// fresh state — tests are independent.
import {
  Server,
  ServerCredentials,
  type ServerUnaryCall,
  type ServiceDefinition,
  type UntypedServiceImplementation,
  type sendUnaryData,
  loadPackageDefinition,
} from "@grpc/grpc-js";
import { loadSync } from "@grpc/proto-loader";
import { resolve } from "node:path";
import { randomUUID } from "node:crypto";

const PROTO_DIR = resolve(import.meta.dir, "../../proto");

interface PkgRoot {
  turnstyle: {
    support: { v1: { SupportService: { service: ServiceDefinition } } };
    sync: { v1: { TenantSyncService: { service: ServiceDefinition } } };
  };
}

function loadProtos(): PkgRoot {
  return loadPackageDefinition(
    loadSync(
      [
        `${PROTO_DIR}/server/support.proto`,
        `${PROTO_DIR}/server/sync.proto`,
      ],
      {
        keepCase: false,
        longs: Number,
        enums: String,
        defaults: true,
        oneofs: true,
        includeDirs: [`${PROTO_DIR}/server`, `${PROTO_DIR}/common`],
      },
    ),
  ) as unknown as PkgRoot;
}

function nowTs() {
  const ms = Date.now();
  return { seconds: Math.floor(ms / 1000), nanos: (ms % 1000) * 1e6 };
}

interface MockHandle {
  port: number;
  stop(): Promise<void>;
}

// All RPCs in support.proto and sync.proto are unary; this alias gives
// each handler properly-typed params under noImplicitAny without having
// to annotate every arrow function inline. The impl objects are typed
// `Record<string, Unary>` and cast to `UntypedServiceImplementation`
// at registration time.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Unary = (call: ServerUnaryCall<any, any>, callback: sendUnaryData<any>) => void;

export async function startSuccessMock(): Promise<MockHandle> {
  const pkg = loadProtos();
  const server = new Server();

  // ---- SupportService ----
  // Replay map: correlation_id → canned ticket. The first call seeds it,
  // every subsequent call with the same key returns the seeded payload
  // with was_already_filed=true. Mirrors the real handler's idempotency
  // semantics without requiring a database.
  const filedByCorrelation = new Map<string, Record<string, unknown>>();

  const supportImpl: Record<string, Unary> = {
    fileTicket: (call, callback) => {
      const req = call.request as {
        ctx?: { correlation_id?: string; tenant_id?: string };
        category?: string;
        priority?: string;
        subject?: string;
        description?: string;
        subject_ref?: string;
      };
      const correlationId = req.ctx?.correlation_id ?? randomUUID();
      const existing = filedByCorrelation.get(correlationId);
      if (existing) {
        callback(null, { ticket: existing, was_already_filed: true });
        return;
      }
      const ticket = {
        ticket_id: randomUUID(),
        tenant_id: req.ctx?.tenant_id ?? "",
        category: req.category ?? "TICKET_CATEGORY_UNSPECIFIED",
        status: "OPEN",
        priority: req.priority ?? "NORMAL",
        subject: req.subject ?? "",
        description: req.description ?? "",
        subject_ref: req.subject_ref ?? "",
        assignee_user_id: "",
        created_at: nowTs(),
        updated_at: nowTs(),
        sla_due_at: nowTs(),
        version: 1,
      };
      filedByCorrelation.set(correlationId, ticket);
      callback(null, { ticket, was_already_filed: false });
    },
    getTicket: (_call, callback) => {
      // Stub: tests that need a specific ticket should file it first; this
      // path is here for round-trip testing of the read RPC.
      callback(null, {
        ticket: {
          ticket_id: "TUR-1",
          tenant_id: "",
          category: "MANUAL_REVIEW",
          status: "OPEN",
          priority: "NORMAL",
          subject: "stub",
          description: "",
          subject_ref: "",
          assignee_user_id: "",
          created_at: nowTs(),
          updated_at: nowTs(),
          sla_due_at: nowTs(),
          version: 1,
        },
      });
    },
    updateTicketStatus: (_call, callback) => {
      callback(null, {
        ticket: {
          ticket_id: "TUR-1",
          status: "IN_PROGRESS",
          version: 2,
          tenant_id: "",
          category: "MANUAL_REVIEW",
          priority: "NORMAL",
          subject: "stub",
          description: "",
          subject_ref: "",
          assignee_user_id: "",
          created_at: nowTs(),
          updated_at: nowTs(),
          sla_due_at: nowTs(),
        },
      });
    },
    assignTicket: (_call, callback) => {
      callback(null, {
        ticket: {
          ticket_id: "TUR-1",
          status: "OPEN",
          version: 2,
          tenant_id: "",
          category: "MANUAL_REVIEW",
          priority: "NORMAL",
          subject: "stub",
          description: "",
          subject_ref: "",
          assignee_user_id: "",
          created_at: nowTs(),
          updated_at: nowTs(),
          sla_due_at: nowTs(),
        },
      });
    },
    addComment: (_call, callback) => {
      callback(null, {
        comment_id: randomUUID(),
        ticket: {
          ticket_id: "TUR-1",
          status: "OPEN",
          version: 1,
          tenant_id: "",
          category: "MANUAL_REVIEW",
          priority: "NORMAL",
          subject: "stub",
          description: "",
          subject_ref: "",
          assignee_user_id: "",
          created_at: nowTs(),
          updated_at: nowTs(),
          sla_due_at: nowTs(),
        },
      });
    },
    listTickets: (_call, callback) => {
      callback(null, { tickets: [], page: { next_page_token: "" } });
    },
    listTicketEvents: (_call, callback) => {
      callback(null, { events: [], page: { next_page_token: "" } });
    },
  };

  server.addService(
    pkg.turnstyle.support.v1.SupportService.service,
    supportImpl as unknown as UntypedServiceImplementation,
  );

  // ---- TenantSyncService ----
  // Per-entity local version map; each successful Sync* call advances
  // the local version, and a stale incoming version returns NOOP_STALE.
  // This mirrors the real receiver's version-guard behavior so identity-
  // core's reconciler tests can exercise both paths against the mock.
  const tenantVersions = new Map<string, number>();
  const userVersions = new Map<string, number>();
  const membershipVersions = new Map<string, number>();
  const buyerVersions = new Map<string, number>();
  const ticketVersions = new Map<string, number>();

  function applyVersion(
    map: Map<string, number>,
    key: string,
    incoming: number,
  ): { outcome: "APPLIED" | "NOOP_STALE"; localVersion: number } {
    const local = map.get(key) ?? 0;
    if (incoming > local) {
      map.set(key, incoming);
      return { outcome: "APPLIED", localVersion: incoming };
    }
    return { outcome: "NOOP_STALE", localVersion: local };
  }

  const syncImpl: Record<string, Unary> = {
    syncTenant: (call, callback) => {
      const req = call.request as { tenant?: { tenant_id?: string; version?: number } };
      if (!req.tenant?.tenant_id) {
        callback(null, { ack: { outcome: "NOOP_STALE", local_version: -1 } });
        return;
      }
      const ack = applyVersion(
        tenantVersions,
        req.tenant.tenant_id,
        req.tenant.version ?? 0,
      );
      callback(null, {
        ack: { outcome: ack.outcome, local_version: ack.localVersion },
      });
    },
    syncUser: (call, callback) => {
      const req = call.request as { user?: { user_id?: string; version?: number } };
      if (!req.user?.user_id) {
        callback(null, { ack: { outcome: "NOOP_STALE", local_version: -1 } });
        return;
      }
      const ack = applyVersion(
        userVersions,
        req.user.user_id,
        req.user.version ?? 0,
      );
      callback(null, {
        ack: { outcome: ack.outcome, local_version: ack.localVersion },
      });
    },
    syncMembership: (call, callback) => {
      const req = call.request as {
        membership?: { membership_id?: string; version?: number };
      };
      if (!req.membership?.membership_id) {
        callback(null, { ack: { outcome: "NOOP_STALE", local_version: -1 } });
        return;
      }
      const ack = applyVersion(
        membershipVersions,
        req.membership.membership_id,
        req.membership.version ?? 0,
      );
      callback(null, {
        ack: { outcome: ack.outcome, local_version: ack.localVersion },
      });
    },
    syncBuyer: (call, callback) => {
      const req = call.request as { buyer?: { buyer_id?: string; version?: number } };
      if (!req.buyer?.buyer_id) {
        callback(null, { ack: { outcome: "NOOP_STALE", local_version: -1 } });
        return;
      }
      const ack = applyVersion(
        buyerVersions,
        req.buyer.buyer_id,
        req.buyer.version ?? 0,
      );
      callback(null, {
        ack: { outcome: ack.outcome, local_version: ack.localVersion },
      });
    },
    syncTicket: (call, callback) => {
      const req = call.request as { ticket?: { ticket_id?: string; version?: number } };
      if (!req.ticket?.ticket_id) {
        callback(null, { ack: { outcome: "NOOP_STALE", local_version: -1 } });
        return;
      }
      const ack = applyVersion(
        ticketVersions,
        req.ticket.ticket_id,
        req.ticket.version ?? 0,
      );
      callback(null, {
        ack: { outcome: ack.outcome, local_version: ack.localVersion },
      });
    },
  };

  server.addService(
    pkg.turnstyle.sync.v1.TenantSyncService.service,
    syncImpl as unknown as UntypedServiceImplementation,
  );

  // Bind to a free port (0 → kernel-assigned).
  const port = await new Promise<number>((res, rej) => {
    server.bindAsync(
      "127.0.0.1:0",
      ServerCredentials.createInsecure(),
      (err, p) => (err ? rej(err) : res(p)),
    );
  });

  return {
    port,
    stop: () =>
      new Promise<void>((res) => server.tryShutdown(() => res())),
  };
}
