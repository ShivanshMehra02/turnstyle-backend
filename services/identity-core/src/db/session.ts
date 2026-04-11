// Per-request DB session wrapper. Every handler MUST go through one
// of these helpers.
//
// Identity-core is a Sequelize service and runs a single pool as
// nucleus_services (see db/sequelize.ts for the rationale — the
// three-pool pattern doesn't work cleanly with sequelize-typescript).
// The helpers below are the Sequelize escape hatch to the
// three-pool pattern: they use explicit `SET LOCAL ROLE` inside the
// transaction to switch roles when needed. This is safe because
// `nucleus_services` is NOINHERIT and `nucleus_owner` is BYPASSRLS
// — role membership requires explicit activation, and when owner is
// active RLS is intentionally bypassed.
//
//   withTenantTxn(ctx, fn)          — nucleus_services + auth.init_tenant
//                                     (no SET ROLE; default role is
//                                     already nucleus_services)
//   withAuthenticatedTxn(userId, fn) — authenticated (SET LOCAL ROLE)
//                                      + auth.init
//   withOwnerTxn(fn)                — nucleus_owner (SET LOCAL ROLE)
//                                     + BYPASSRLS
//
// Every call to these helpers is a review gate. New Drizzle/Python
// services must use the three-pool pattern (createSystemClient /
// createSecureClient / createOwnerClient) — these wrappers exist
// only to bridge sequelize-typescript to the same logical model.

import { Transaction } from 'sequelize';
import sequelize from './sequelize';
import { invalidArgument } from '@/lib/errors';

export interface RequestContext {
  tenant_id: string;
  actor_id: string;
  correlation_id: string;
  idempotency_key: string;
}

export async function withTenantTxn<T>(
  ctx: RequestContext,
  fn: (txn: Transaction) => Promise<T>,
  opts: { allowEmptyTenant?: boolean } = {},
): Promise<T> {
  if (!opts.allowEmptyTenant && !ctx.tenant_id) {
    throw invalidArgument('ctx.tenant_id is required', 'ctx.tenant_id');
  }
  return sequelize.transaction(async (txn) => {
    // Default role is nucleus_services (the login role). No SET ROLE.
    if (ctx.tenant_id) {
      await sequelize.query(`SELECT auth.init_tenant($1::uuid)`, {
        bind: [ctx.tenant_id],
        transaction: txn,
      });
    }
    if (ctx.actor_id) {
      await sequelize.query(
        `SELECT set_config('app.user_id', $1, true)`,
        { bind: [ctx.actor_id], transaction: txn },
      );
    }
    return fn(txn);
  });
}

export async function withAuthenticatedTxn<T>(
  userId: string,
  fn: (txn: Transaction) => Promise<T>,
): Promise<T> {
  if (!userId) throw invalidArgument('userId required', 'userId');
  return sequelize.transaction(async (txn) => {
    // Escalate to `authenticated`. nucleus_services doesn't have
    // membership in authenticated, so this requires a GRANT — see
    // the owner path below; the pattern is the same. Identity-core
    // doesn't currently use this helper in any runtime path, so
    // rather than grant an extra membership, callers should prefer
    // withTenantTxn. We keep this as a thin stub for API symmetry.
    await sequelize.query(`SET LOCAL ROLE authenticated`, { transaction: txn });
    await sequelize.query(`SELECT auth.init($1::uuid)`, {
      bind: [userId],
      transaction: txn,
    });
    return fn(txn);
  });
}

export async function withOwnerTxn<T>(
  fn: (txn: Transaction) => Promise<T>,
): Promise<T> {
  return sequelize.transaction(async (txn) => {
    // Explicit escalation. nucleus_services has been GRANTed
    // membership in nucleus_owner (see 01-roles.sql); NOINHERIT
    // means this requires explicit SET ROLE to activate. BYPASSRLS
    // on nucleus_owner exempts the resulting queries from RLS.
    await sequelize.query(`SET LOCAL ROLE nucleus_owner`, { transaction: txn });
    return fn(txn);
  });
}
