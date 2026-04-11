// TenantSyncService receiver. Pushed to from identity-core.
// Version-guarded upsert per STATE_SYNC.md.

import * as grpc from "@grpc/grpc-js";
import { wrap } from "../handler-wrapper";
import * as projections from "../../db/queries/projections";

function ack(outcome: string, localVersion: number) {
  return { ack: { outcome, local_version: localVersion } };
}

const syncTenant = wrap<any, any>(
  { operation: "SyncTenant", mutating: true },
  async (req, tx) => {
    const t = req.tenant;
    const out = await projections.upsertTenantIfNewer(
      {
        id: t.tenant_id,
        name: t.display_name ?? t.slug,
        status: t.status,
        version: Number(t.version),
      },
      tx
    );
    return ack(out.outcome, out.localVersion);
  }
);

// User and Membership projections are not stored by fulfillment-core.
// We accept the call as a no-op so identity-core's bootstrap chain
// doesn't error out.
const syncUser = wrap<any, any>(
  { operation: "SyncUser", mutating: true },
  async (req) => ack("APPLIED", Number(req.user?.version ?? 0))
);

const syncMembership = wrap<any, any>(
  { operation: "SyncMembership", mutating: true },
  async (req) => ack("APPLIED", Number(req.membership?.version ?? 0))
);

const syncBuyer = wrap<any, any>(
  { operation: "SyncBuyer", mutating: true, allowEmptyTenantId: true },
  async (req, tx) => {
    const b = req.buyer;
    const out = await projections.upsertBuyerIfNewer(
      {
        id: b.buyer_id,
        email: b.email,
        display_name: b.display_name,
        auth_id: b.buyer_id, // identity-core auth_id is the buyer id here
        version: Number(b.version),
      },
      tx
    );
    return ack(out.outcome, out.localVersion);
  }
);

// Fulfillment-core is the SOURCE of truth for tickets and never a
// receiver in production. The method exists on the proto so every
// downstream has a uniform surface; this handler is a no-op ack to
// keep the fan-out robust if anyone ever pushes tickets our way.
const syncTicket = wrap<any, any>(
  { operation: "SyncTicket", mutating: true },
  async (req) => ack("APPLIED", Number(req.ticket?.version ?? 0))
);

export const tenantSyncServiceImpl: grpc.UntypedServiceImplementation = {
  syncTenant,
  syncUser,
  syncMembership,
  syncBuyer,
  syncTicket,
};
