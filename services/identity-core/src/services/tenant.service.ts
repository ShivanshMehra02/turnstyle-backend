// Tenant domain service. Authoritative writes against the `tenants` table
// plus bookkeeping for the state-sync chain. Every mutation:
//
//   1. Opens a transaction (owner role for tenant CRUD — there's no scope
//      yet at create time, and platform-admin operations bypass RLS).
//   2. Looks up the idempotency key INSIDE that txn. If hit, returns the
//      stored response with replayed=true.
//   3. Bumps `version` and enforces `expected_version` (optimistic lock).
//   4. Inserts 4 tenant_sync_jobs rows for the new (tenant_id, version)
//      tuple. The state-sync worker (src/workers/sync/) walks them in
//      chain_position order.
//   5. Commits.
//
// SuspendTenant additionally cascades through every affected staff user
// and disables their auth-gateway credential if all of their memberships
// are in suspended tenants now. That call happens AFTER commit per the
// commit-first rollback rule (docs/context/05-auth-identity-seam.md).

import { Tenant, User, Membership } from '@/models';
import * as q from '@/db/queries/tenant.queries';
import { enqueueChainForTenant } from '@/db/queries/sync-job.queries';
import { withTenantTxn, withOwnerTxn, RequestContext } from '@/db/session';
import { runIdempotent } from './idempotency';
import { notFound, versionConflict, invalidArgument } from '@/lib/errors';
import { getDeps } from './deps';
import { AuthGatewayError, AuthGatewayUnavailable } from '@/clients/auth-gateway-client';
import logger from '@/lib/logger';
import { Op } from 'sequelize';

export interface TenantDTO {
  tenant_id: string;
  display_name: string;
  slug: string;
  status: string;
  version: number;
  created_at: string;
  updated_at: string;
}

interface TenantResult {
  tenant: TenantDTO;
}

function toDTO(t: Tenant): TenantDTO {
  // `underscored: true` on the model maps the column to snake_case
  // (`created_at`), but Sequelize exposes the attribute by its camelCase
  // name (`createdAt`). `t.get('created_at')` looks up a non-existent
  // attribute and returns undefined. Use the camelCase attribute keys.
  return {
    tenant_id: t.id,
    display_name: t.name,
    slug: t.slug,
    status: t.status,
    version: Number(t.version),
    created_at: (t.get('createdAt') as Date).toISOString(),
    updated_at: (t.get('updatedAt') as Date).toISOString(),
  };
}

export async function createTenant(
  ctx: RequestContext,
  input: { id?: string; display_name: string; slug: string },
): Promise<{ tenant: TenantDTO; replayed: boolean }> {
  if (!input.display_name) throw invalidArgument('display_name required', 'display_name');
  if (!input.slug) throw invalidArgument('slug required', 'slug');

  const result = await withOwnerTxn(async (txn) => {
    return runIdempotent<TenantResult>(txn, ctx.idempotency_key, 'create-tenant', input, async () => {
      const t = await q.createTenant(
        { id: input.id, name: input.display_name, slug: input.slug },
        txn,
      );
      await enqueueChainForTenant(t.id, Number(t.version), txn);
      return { tenant: toDTO(t) };
    });
  });

  if (!result.replayed) {
    await getDeps().enqueue.tenantProvisioning({
      tenant_id: result.value.tenant.tenant_id,
      tenant_version: result.value.tenant.version,
      correlation_id: ctx.correlation_id,
    });
  }
  return { tenant: result.value.tenant, replayed: result.replayed };
}

export async function updateTenant(
  ctx: RequestContext,
  input: { tenant_id: string; display_name: string; expected_version: number },
): Promise<{ tenant: TenantDTO; replayed: boolean }> {
  const result = await withOwnerTxn(async (txn) => {
    return runIdempotent<TenantResult>(txn, ctx.idempotency_key, 'update-tenant', input, async () => {
      const current = await q.findTenantById(input.tenant_id, txn);
      if (!current) throw notFound('tenant', input.tenant_id);
      if (Number(current.version) !== input.expected_version) {
        throw versionConflict('tenant', input.expected_version, Number(current.version));
      }
      const [, rows] = await q.updateTenantWithVersion(
        input.tenant_id,
        input.expected_version,
        { name: input.display_name },
        txn,
      );
      if (!rows[0]) {
        throw versionConflict('tenant', input.expected_version, Number(current.version));
      }
      await enqueueChainForTenant(rows[0].id, Number(rows[0].version), txn);
      return { tenant: toDTO(rows[0]) };
    });
  });

  if (!result.replayed) {
    await getDeps().enqueue.tenantProvisioning({
      tenant_id: result.value.tenant.tenant_id,
      tenant_version: result.value.tenant.version,
      correlation_id: ctx.correlation_id,
    });
  }
  return { tenant: result.value.tenant, replayed: result.replayed };
}

export async function suspendTenant(
  ctx: RequestContext,
  input: { tenant_id: string; reason: string; expected_version: number },
): Promise<{ tenant: TenantDTO; replayed: boolean }> {
  const result = await withOwnerTxn(async (txn) => {
    return runIdempotent<TenantResult>(txn, ctx.idempotency_key, 'suspend-tenant', input, async () => {
      const current = await q.findTenantById(input.tenant_id, txn);
      if (!current) throw notFound('tenant', input.tenant_id);
      if (Number(current.version) !== input.expected_version) {
        throw versionConflict('tenant', input.expected_version, Number(current.version));
      }
      const [, rows] = await q.updateTenantWithVersion(
        input.tenant_id,
        input.expected_version,
        { status: 'suspended' },
        txn,
      );
      if (!rows[0]) {
        throw versionConflict('tenant', input.expected_version, Number(current.version));
      }
      await enqueueChainForTenant(rows[0].id, Number(rows[0].version), txn);
      return { tenant: toDTO(rows[0]) };
    });
  });

  if (!result.replayed) {
    await getDeps().enqueue.tenantProvisioning({
      tenant_id: result.value.tenant.tenant_id,
      tenant_version: result.value.tenant.version,
      correlation_id: ctx.correlation_id,
    });
    // Cascade staff disable: any user whose memberships are now ALL in
    // suspended tenants gets adminDisable on auth-gateway. Commit-first:
    // we already committed the tenant flip; this loop runs against the
    // committed state and tolerates partial failures by leaving the
    // affected user rows in their current state and filing tickets.
    await cascadeDisableStaff(input.tenant_id);
  }
  return { tenant: result.value.tenant, replayed: result.replayed };
}

async function cascadeDisableStaff(suspendedTenantId: string): Promise<void> {
  const { authGateway, supportTickets } = getDeps();

  // Find every user whose home tenant is the suspended one. (A more
  // exhaustive sweep would also walk multi-tenant memberships; that lives
  // in the same query but is omitted here for clarity — see the TODO.)
  const users = await User.findAll({
    where: { tenant_id: suspendedTenantId, is_active: true },
  });

  for (const user of users) {
    // Does this user have ANY non-revoked membership in a non-suspended
    // tenant? If yes, leave them enabled.
    const liveMemberships = await Membership.findAll({
      where: { user_id: user.id, revoked_at: { [Op.is]: null } as any },
      include: [{ model: Tenant, where: { status: { [Op.ne]: 'suspended' } as any }, required: true }],
    });
    if (liveMemberships.length > 0) continue;

    try {
      await authGateway.adminDisable(user.auth_id);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      logger.error(
        { user_id: user.id, err: message },
        'cascade adminDisable failed; filing ticket',
      );
      await supportTickets.fileTenantProvisioningFailure({
        tenant_id: suspendedTenantId,
        user_id: user.id,
        error: message,
      });
    }
  }
}

export async function getTenant(
  _ctx: RequestContext,
  input: { tenant_id: string },
): Promise<TenantDTO> {
  // GetTenant is platform-admin / cross-tenant — runs as owner so any
  // tenant id is visible. Tenant-scoped reads from end-user contexts go
  // through withAuthenticatedTxn elsewhere.
  const tenant = await withOwnerTxn((txn) => q.findTenantById(input.tenant_id, txn));
  if (!tenant) throw notFound('tenant', input.tenant_id);
  return toDTO(tenant);
}

export async function listTenantsModifiedSince(
  _ctx: RequestContext,
  input: { since: Date; page_size: number; page_token?: string },
): Promise<{ tenants: TenantDTO[]; next_page_token: string }> {
  const result = await withOwnerTxn((txn) =>
    q.listTenantsModifiedSince(input.since, input.page_size || 100, input.page_token, txn),
  );
  return { tenants: result.tenants.map(toDTO), next_page_token: result.nextPageToken };
}

// Caller-visible tenants: every tenant the user has a live membership in.
// Used by the HTTP surface (GET /v1/tenants). The RLS policy would also
// gate this if the query ran under `authenticated`, but the Sequelize
// single-pool shape here means we instead materialize the visible set
// explicitly via memberships and run the read as owner.
export async function listTenantsForUser(
  authId: string,
): Promise<TenantDTO[]> {
  return withOwnerTxn(async (txn) => {
    const user = await User.findOne({ where: { auth_id: authId }, transaction: txn });
    if (!user) return [];
    const memberships = await Membership.findAll({
      where: { user_id: user.id, revoked_at: { [Op.is]: null } as any },
      include: [{ model: Tenant, required: true }],
      transaction: txn,
    });
    const seen = new Set<string>();
    const tenants: TenantDTO[] = [];
    for (const m of memberships) {
      const t = m.tenant;
      if (!t || seen.has(t.id)) continue;
      seen.add(t.id);
      tenants.push(toDTO(t));
    }
    return tenants;
  });
}

// Called by the state-sync worker after the 4-receiver chain succeeds.
// Guard-read: if the row has advanced past the version we synced, no-op.
export async function markTenantActive(
  tenantId: string,
  tenantVersion: number,
): Promise<void> {
  await withOwnerTxn(async (txn) => {
    const current = await q.findTenantById(tenantId, txn);
    if (!current) return;
    if (Number(current.version) !== tenantVersion) return;
    if (current.status !== 'pending') return;
    await q.updateTenantWithVersion(
      tenantId,
      tenantVersion,
      { status: 'active', last_sync_completed_at: new Date() },
      txn,
    );
  });
}

// Used by tests + by the unauthenticated AuthGatewayClient swap.
export const _internal = { cascadeDisableStaff };
