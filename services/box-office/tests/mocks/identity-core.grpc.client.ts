// Mock counterparty for identity-core. Box-office RECEIVES SyncTenant /
// SyncBuyer / SyncUser / SyncMembership pushes; it never originates
// them. So the "mock" here is a CLIENT helper, not an in-process
// server: it builds a SyncTenantRequest (or SyncBuyerRequest, etc) and
// dials box-office's own TenantSyncService running at the supplied
// gRPC address.
//
// Used by:
//   - tests/unit/version-guard.test.ts (calls pushSyncTenant twice with
//     the same version to assert the second one returns NOOP_STALE)
//   - integration tests that need to seed a tenant projection without
//     going through migrate-first / db:seed (e.g. RLS isolation, where
//     two tenants need to exist before the test creates orders)
//
// Loaded against the box-office copy of the proto so the helper stays
// self-contained inside box-office's source tree.

import * as grpc from "@grpc/grpc-js";
import { loadSync } from "@grpc/proto-loader";
import { join } from "node:path";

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

const def = loadSync(join(PROTO_DIR, "server/sync.proto"), PROTO_OPTS);
const pkg = grpc.loadPackageDefinition(def) as any;
const SyncSvc = pkg.turnstyle.sync.v1.TenantSyncService;

export interface PushSyncTenantArgs {
  /** Box-office gRPC address, e.g. "127.0.0.1:50051". */
  grpcAddr: string;
  tenantId: string;
  displayName?: string;
  slug?: string;
  status?: "pending" | "active" | "suspended";
  version: number;
  /** Optional correlation/idempotency overrides for the RequestContext. */
  correlationId?: string;
}

export interface SyncAck {
  outcome: "APPLIED" | "NOOP_STALE" | "PARENT_MISSING";
  local_version: number;
}

function callUnary<T>(client: any, method: string, payload: object): Promise<T> {
  return new Promise((resolve, reject) => {
    client[method](payload, (err: grpc.ServiceError | null, resp: T) => {
      if (err) reject(err);
      else resolve(resp);
    });
  });
}

export async function pushSyncTenant(args: PushSyncTenantArgs): Promise<SyncAck> {
  const client = new SyncSvc(args.grpcAddr, grpc.credentials.createInsecure());
  try {
    const resp: { ack: SyncAck } = await callUnary(client, "SyncTenant", {
      ctx: {
        tenant_id: args.tenantId,
        actor_id: "service:identity-core-mock",
        correlation_id: args.correlationId ?? `mock-${Date.now()}`,
        idempotency_key: `sync_tenant:${args.tenantId}:${args.version}`,
      },
      tenant: {
        tenant_id: args.tenantId,
        display_name: args.displayName ?? `Tenant ${args.tenantId.slice(0, 8)}`,
        slug: args.slug ?? args.tenantId.slice(0, 8),
        status: args.status ?? "active",
        version: args.version,
      },
    });
    return resp.ack;
  } finally {
    client.close();
  }
}

export interface PushSyncBuyerArgs {
  grpcAddr: string;
  buyerId: string;
  email: string;
  displayName?: string;
  version: number;
}

export async function pushSyncBuyer(args: PushSyncBuyerArgs): Promise<SyncAck> {
  const client = new SyncSvc(args.grpcAddr, grpc.credentials.createInsecure());
  try {
    const resp: { ack: SyncAck } = await callUnary(client, "SyncBuyer", {
      ctx: {
        tenant_id: "",
        actor_id: "service:identity-core-mock",
        correlation_id: `mock-${Date.now()}`,
        idempotency_key: `sync_buyer:${args.buyerId}:${args.version}`,
      },
      buyer: {
        buyer_id: args.buyerId,
        email: args.email,
        display_name: args.displayName ?? "",
        version: args.version,
      },
    });
    return resp.ack;
  } finally {
    client.close();
  }
}
