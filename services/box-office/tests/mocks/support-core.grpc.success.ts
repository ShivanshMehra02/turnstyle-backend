// In-process mock of support-core's SupportService gRPC server. Box-
// office only ever calls FileTicket (and only from compensators when
// the saga lands in pending_resolution / failed_post_payment / refund-
// failure paths). The mock implements FileTicket as an idempotent
// success that records the request, and stubs the rest of the surface
// just enough to satisfy grpc-js's "all methods registered" check.
//
// Idempotency: ctx.idempotency_key keys an in-memory Map. Replay
// returns the original FileTicketResponse with was_already_filed=true.
// This mirrors the real support-core behavior so the compensator's
// retry-on-next-sweep loop terminates without duplicating tickets.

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

export interface SupportFiledTicket {
  idempotencyKey: string;
  category: string;
  priority: string;
  subject: string;
  description: string;
  subjectRef: string;
  ticketId: string;
}

export interface SupportSuccessHandle {
  port: number;
  address: string;
  filed: SupportFiledTicket[];
  stop: () => Promise<void>;
}

function deterministicTicketId(idempotencyKey: string): string {
  const h = createHash("sha1").update(idempotencyKey).digest("hex");
  const uuid = [
    h.slice(0, 8),
    h.slice(8, 12),
    "5" + h.slice(13, 16),
    "8" + h.slice(17, 20),
    h.slice(20, 32),
  ].join("-");
  return "tkt:" + uuid;
}

export async function startSupportSuccessMock(): Promise<SupportSuccessHandle> {
  const def = loadSync(join(PROTO_DIR, "client/support.proto"), PROTO_OPTS);
  const pkg = grpc.loadPackageDefinition(def) as any;
  const svcDef = pkg.turnstyle.support.v1.SupportService.service;

  const server = new grpc.Server();
  const filed: SupportFiledTicket[] = [];
  // Idempotency: key -> stored response.
  const store = new Map<string, any>();

  server.addService(svcDef, {
    FileTicket: (call: any, cb: any) => {
      const req = call.request;
      const key: string = req?.ctx?.idempotency_key ?? "";
      const cached = store.get(key);
      if (cached) {
        return cb(null, { ticket: cached.ticket, was_already_filed: true });
      }
      const ticketId = deterministicTicketId(key || `${Date.now()}`);
      const ticket = {
        ticket_id: ticketId,
        tenant_id: req?.ctx?.tenant_id ?? "",
        category: req.category ?? "TICKET_CATEGORY_UNSPECIFIED",
        status: "OPEN",
        priority: req.priority ?? "TICKET_PRIORITY_UNSPECIFIED",
        subject: req.subject ?? "",
        description: req.description ?? "",
        subject_ref: req.subject_ref ?? "",
        assignee_user_id: "",
        created_at: { seconds: Math.floor(Date.now() / 1000), nanos: 0 },
        updated_at: { seconds: Math.floor(Date.now() / 1000), nanos: 0 },
        sla_due_at: { seconds: Math.floor(Date.now() / 1000) + 86400, nanos: 0 },
        version: 1,
      };
      store.set(key, { ticket });
      filed.push({
        idempotencyKey: key,
        category: String(req.category ?? ""),
        priority: String(req.priority ?? ""),
        subject: String(req.subject ?? ""),
        description: String(req.description ?? ""),
        subjectRef: String(req.subject_ref ?? ""),
        ticketId,
      });
      return cb(null, { ticket, was_already_filed: false });
    },
    // Stubs to satisfy the service contract — no test exercises these.
    GetTicket: (_call: any, cb: any) => cb(null, { ticket: null }),
    UpdateTicketStatus: (_call: any, cb: any) => cb(null, { ticket: null }),
    AssignTicket: (_call: any, cb: any) => cb(null, { ticket: null }),
    AddComment: (_call: any, cb: any) => cb(null, { comment_id: "", ticket: null }),
    ListTickets: (_call: any, cb: any) => cb(null, { tickets: [], page: null }),
    ListTicketEvents: (_call: any, cb: any) => cb(null, { events: [], page: null }),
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
    filed,
    stop: () =>
      new Promise<void>((resolve) => {
        server.tryShutdown(() => resolve());
      }),
  };
}
