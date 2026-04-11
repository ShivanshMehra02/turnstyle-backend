// TenantSyncService receivers. The state-sync rule (per
// docs/context/03-state-sync.md): apply iff incoming.version > local.
// Equal-or-lower returns NOOP_STALE.
//
// **These RPCs MUST NOT throw.** support-core is FIRST in the state-sync
// chain. If SyncTenant fails here the entire platform tenant bootstrap
// stalls with no fallback — there's nowhere left to file a failure ticket
// because the failure ticket would need a tenant projection that doesn't
// exist yet. So: every error path returns a structured ack, never a
// throw. The version-guarded receivers are the protocol contract; the
// caller is identity-core's reconciler and it loops on stale acks.
//
// SyncTenant / SyncUser / SyncMembership all run in
// withTenantBoundSystemContext(req.tenant_id) — they bind app.tenant_id
// to the value carried in the proto so the per-tenant WITH CHECK clauses
// on tenants/users fire against the right value. This is the enforcement
// that stops a misrouted (or malicious) sync push from writing to the
// wrong tenant.
//
// SyncBuyer is the exception — buyers is a GLOBAL table (no tenant_id
// column, the buyers_system_access policy is `using true`), so it runs
// under withSystemContext (app.system_scan=1) which is read-permissive
// and write-permissive against unbounded `using true` policies.
//
// The auth interceptor still gates these RPCs to whitelisted service
// principals (identity-core's reconciler is the only legitimate caller);
// see grpc/interceptors/auth.ts.
import {
  withSystemContext,
  withTenantBoundSystemContext,
} from "../../db";
import * as Tenants from "../../db/queries/tenants";
import * as Users from "../../db/queries/users";
import type { ResolvedContext } from "../interceptors/request-context";
import type {
  SyncAck,
  SyncBuyerRequest,
  SyncBuyerResponse,
  SyncMembershipRequest,
  SyncMembershipResponse,
  SyncTenantRequest,
  SyncTenantResponse,
  SyncTicketRequest,
  SyncTicketResponse,
  SyncUserRequest,
  SyncUserResponse,
} from "../types";

function ackFrom(applied: boolean, currentVersion: number): SyncAck {
  return {
    outcome: applied ? "APPLIED" : "NOOP_STALE",
    localVersion: currentVersion,
  };
}

// Bad-payload guard: a missing field gets a NOOP_STALE rather than a
// throw. Identity-core's reconciler will see the no-op, log it, and the
// next push will either re-attempt with a sane payload or escalate via
// its OWN failure-handling — but our chain link stays up.
const NOOP_BAD_PAYLOAD: SyncAck = { outcome: "NOOP_STALE", localVersion: -1 };

export async function syncTenant(
  req: SyncTenantRequest,
  _ctx: ResolvedContext,
): Promise<SyncTenantResponse> {
  if (!req.tenant) return { ack: NOOP_BAD_PAYLOAD };
  // Bind app.tenant_id to the incoming row's tenantId. The
  // tenants_system_access RLS policy is
  //   USING (id = auth.get_tenant_id()) WITH CHECK (id = auth.get_tenant_id())
  // so the upsert will only succeed if we set tenant_id to the same value
  // we're inserting/updating. A bug that flips these would fail loud at the
  // RLS layer rather than silently writing to the wrong tenant.
  return withTenantBoundSystemContext(req.tenant.tenantId, async (tx) => {
    const result = await Tenants.upsertTenant(tx, {
      id: req.tenant.tenantId,
      name: req.tenant.displayName,
      status: req.tenant.status,
      version: req.tenant.version,
    });
    return { ack: ackFrom(result.applied, result.currentVersion) };
  });
}

export async function syncUser(
  req: SyncUserRequest,
  _ctx: ResolvedContext,
): Promise<SyncUserResponse> {
  if (!req.user) return { ack: NOOP_BAD_PAYLOAD };
  // SyncUser is a permissive update of an EXISTING projection row. The
  // user's tenant binding arrives via SyncMembership. If we've never seen
  // this user, we ack APPLIED with localVersion 0 — meaning "we received
  // your push but had nothing to update". The next SyncMembership will
  // create the row. We do NOT throw and do NOT return a sentinel error;
  // first-in-the-chain receivers must always ack.
  //
  // findUserTenant runs cross-tenant — but only after we've already
  // locked the row to a single tenant via the lookup. To make the
  // SELECT visible we need either app.tenant_id pre-bound (but we
  // don't know it yet) OR app.system_scan=1. We use the system_scan
  // for the lookup, then re-enter the per-tenant tx to do the upsert.
  const existingTenant = await withSystemContext((tx) =>
    Users.findUserTenant(tx, req.user.userId),
  );
  if (!existingTenant) {
    return { ack: { outcome: "APPLIED", localVersion: 0 } };
  }
  return withTenantBoundSystemContext(existingTenant, async (tx) => {
    const result = await Users.upsertUser(tx, {
      id: req.user.userId,
      tenantId: existingTenant,
      email: req.user.email,
      name: req.user.displayName,
      authId: req.user.userId,
      version: req.user.version,
    });
    return { ack: ackFrom(result.applied, result.currentVersion) };
  });
}

export async function syncMembership(
  req: SyncMembershipRequest,
  _ctx: ResolvedContext,
): Promise<SyncMembershipResponse> {
  if (!req.membership) return { ack: NOOP_BAD_PAYLOAD };
  // Membership is the row that pins user→tenant in support-core's
  // projection (the local users table is keyed by user_id with a
  // tenant_id column). If the user doesn't exist yet, we create a
  // minimal row with the membership's tenant + user; subsequent
  // SyncUser pushes will fill in real email/name. The placeholder
  // values are the trade-off: we can't ack APPLIED on a membership we
  // didn't actually persist.
  //
  // We do the existing-user lookup under system_scan because the user
  // may live in a different tenant from req.membership.tenantId
  // (cross-tenant move). The actual upsert binds to whichever tenant
  // the row currently lives in, with the new membership's tenant only
  // used to seed a brand-new placeholder row.
  const existingTenant = await withSystemContext((tx) =>
    Users.findUserTenant(tx, req.membership.userId),
  );
  const writeTenantId = existingTenant ?? req.membership.tenantId;
  return withTenantBoundSystemContext(writeTenantId, async (tx) => {
    if (!existingTenant) {
      await Users.upsertUser(tx, {
        id: req.membership.userId,
        tenantId: req.membership.tenantId,
        email: `pending-sync+${req.membership.userId}@invalid`,
        name: "(pending sync)",
        authId: req.membership.userId,
        version: 0, // version 0 so the next real SyncUser wins the version-guard
      });
    }
    const result = await Users.upsertMembership(tx, {
      membershipId: req.membership.membershipId,
      tenantId: req.membership.tenantId,
      userId: req.membership.userId,
      roles: req.membership.roles,
      revoked: req.membership.revoked,
      version: req.membership.version,
    });
    return { ack: ackFrom(result.applied, result.currentVersion) };
  });
}

export async function syncBuyer(
  req: SyncBuyerRequest,
  _ctx: ResolvedContext,
): Promise<SyncBuyerResponse> {
  if (!req.buyer) return { ack: NOOP_BAD_PAYLOAD };
  return withSystemContext(async (tx) => {
    const result = await Users.upsertBuyer(tx, {
      id: req.buyer.buyerId,
      email: req.buyer.email,
      displayName: req.buyer.displayName || null,
      authId: req.buyer.buyerId,
      version: req.buyer.version,
    });
    return { ack: ackFrom(result.applied, result.currentVersion) };
  });
}

// Support-core does not store ticket projections. Tickets (the fulfillment
// kind — redeemable QR-coded event tickets) are owned by fulfillment-core
// and are read on-demand via fulfillment RPCs when a support agent opens
// a case. The method exists here only so fulfillment-core's fan-out to
// every TenantSyncService receiver doesn't hit UNIMPLEMENTED. We ack
// APPLIED with the incoming version verbatim — there's no local row to
// compare against, and returning NOOP_STALE would make identity-core's
// (or fulfillment-core's) reconciler retry forever on pushes we never
// intend to persist.
export async function syncTicket(
  req: SyncTicketRequest,
  _ctx: ResolvedContext,
): Promise<SyncTicketResponse> {
  if (!req.ticket) return { ack: NOOP_BAD_PAYLOAD };
  return {
    ack: { outcome: "APPLIED", localVersion: req.ticket.version ?? 0 },
  };
}
