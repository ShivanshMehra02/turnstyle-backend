// Organizer self-service registration. Composes tenant creation + staff
// user provisioning into a single public endpoint. The caller picks
// their own password at sign-up time, so the credential is activated
// immediately (no reset flow required).
//
// Flow:
//   1. createTenant  → new tenant row + sync chain enqueue
//   2. createUser    → staff user with admin role, credential in
//                      force_password_reset state with a temp password
//   3. adminSetPassword + adminPatchUser → swap to caller-chosen password
//                      and flip status to 'active'
//
// Idempotent on email: the idempotency keys are derived from the email
// so a retry with the same email is a replay, not a duplicate.

import * as tenantSvc from './tenant.service';
import * as userSvc from './user.service';
import type { RequestContext } from '@/db/session';
import { getDeps } from './deps';
import { invalidArgument } from '@/lib/errors';
import { User } from '@/models';
import { withOwnerTxn } from '@/db/session';
import logger from '@/lib/logger';

export interface RegisterOrganizerInput {
  email: string;
  password: string;
  display_name?: string;
  org_name: string;
}

export interface RegisterOrganizerResult {
  tenantId: string;
  userId: string;
  email: string;
  replayed: boolean;
}

function slugify(input: string, fallback: string): string {
  const base = input
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return base || fallback;
}

export async function registerOrganizer(
  ctx: RequestContext,
  input: RegisterOrganizerInput,
): Promise<RegisterOrganizerResult> {
  if (!input.email) throw invalidArgument('email required', 'email');
  if (!input.password) throw invalidArgument('password required', 'password');
  if (!input.org_name) throw invalidArgument('org_name required', 'org_name');

  const slug = slugify(input.org_name, 'org');

  // 1. Create tenant
  const tenantCtx: RequestContext = {
    ...ctx,
    idempotency_key: `organizer-register:tenant:${input.email}`,
  };
  const { tenant } = await tenantSvc.createTenant(tenantCtx, {
    display_name: input.org_name,
    slug,
  });

  // 2. Create staff user with admin role under the new tenant
  const userCtx: RequestContext = {
    ...ctx,
    tenant_id: tenant.tenant_id,
    idempotency_key: `organizer-register:user:${input.email}`,
  };
  const { user, temp_password, replayed } = await userSvc.createUser(userCtx, {
    email: input.email,
    display_name: String(input.display_name || input.email.split('@')[0]),
    role: 'admin',
  });

  // 3. Activate with caller-chosen password. createUser provisions the
  //    credential with status='force_password_reset' and a temp password.
  //    We use the internal admin API to set the real password and flip to
  //    'active' so sign-in works immediately.
  if (!replayed) {
    await activateWithPassword(user.user_id, input.password);
  }

  return {
    tenantId: tenant.tenant_id,
    userId: user.user_id,
    email: input.email,
    replayed,
  };
}

async function activateWithPassword(
  userId: string,
  password: string,
): Promise<void> {
  const { authGateway } = getDeps();

  // Look up the auth_id for this user so we can call the admin API.
  const row = await withOwnerTxn((txn) =>
    User.findByPk(userId, { attributes: ['auth_id'], transaction: txn }),
  );
  if (!row) {
    logger.warn({ userId }, 'organizer activate: user row not found');
    return;
  }

  try {
    await authGateway.adminSetPassword(row.auth_id, password);
    await authGateway.adminPatchUser(row.auth_id, { status: 'active' });
  } catch (err) {
    // Non-fatal: the user exists and can still use the password-reset
    // flow. Log and move on rather than failing the whole registration.
    const message = err instanceof Error ? err.message : String(err);
    logger.error(
      { userId, err: message },
      'organizer activate: failed to set password / activate; user can still reset manually',
    );
  }
}
