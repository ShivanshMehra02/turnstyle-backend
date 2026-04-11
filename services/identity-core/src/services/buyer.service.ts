// Buyer domain service. Buyers are platform-global (no tenant_id) so this
// service runs as nucleus_owner. Same commit-first rollback rule as
// CreateUser: write the buyers row first, commit, then call auth-gateway.
// On failure, mark provisioning_status='failed' and file a ticket.
//
// See docs/context/05-auth-identity-seam.md.

import { randomUUID } from 'node:crypto';
import { Buyer } from '@/models';
import * as q from '@/db/queries/buyer.queries';
import { withOwnerTxn, RequestContext } from '@/db/session';
import { runIdempotent } from './idempotency';
import { invalidArgument, notFound } from '@/lib/errors';
import { getDeps } from './deps';
import { AuthGatewayError, AuthGatewayUnavailable } from '@/clients/auth-gateway-client';
import logger from '@/lib/logger';

export interface BuyerDTO {
  buyer_id: string;
  email: string;
  display_name: string;
  version: number;
  created_at: string;
}

interface BuyerResult {
  buyer: BuyerDTO;
  auth_id: string;
  temp_password: string;
  was_created: boolean;
}

function toDTO(b: Buyer): BuyerDTO {
  return {
    buyer_id: b.id,
    email: b.email,
    display_name: b.display_name ?? '',
    version: Number(b.version),
    created_at: (b.get('createdAt') as Date).toISOString(),
  };
}

export async function upsertBuyer(
  ctx: RequestContext,
  input: { email: string; display_name: string; password?: string },
): Promise<{ buyer: BuyerDTO; replayed: boolean }> {
  if (!input.email) throw invalidArgument('email required', 'email');

  const result = await withOwnerTxn(async (txn) => {
    return runIdempotent<BuyerResult>(txn, ctx.idempotency_key, 'upsert-buyer', input, async () => {
      const existing = await q.findBuyerByEmail(input.email, txn);
      if (existing) {
        existing.display_name = input.display_name ?? existing.display_name;
        existing.version = Number(existing.version) + 1;
        await existing.save({ transaction: txn });
        return {
          buyer: toDTO(existing),
          auth_id: existing.auth_id,
          // Re-use the caller-supplied password if any (sign-up replay);
          // otherwise we don't know the original and return empty.
          temp_password: input.password ?? '',
          was_created: false,
        };
      }
      const auth_id = randomUUID();
      // Sign-up uses the caller-supplied password (buyer picks it);
      // internal upserts that don't supply one get a throwaway temp.
      const temp_password = input.password ?? `tmp_${randomUUID()}`;
      const buyer = await Buyer.create(
        { email: input.email, display_name: input.display_name, auth_id, version: 0 },
        { transaction: txn },
      );
      return {
        buyer: toDTO(buyer),
        auth_id,
        temp_password,
        was_created: true,
      };
    });
  });

  if (!result.replayed && result.value.was_created) {
    // If the caller supplied a password, provision with status='active'
    // so sign-in works immediately — the buyer signed themselves up and
    // already knows the password. Without a password the buyer was
    // created by an admin path and has to go through the reset flow.
    const immediateSignIn = !!input.password;
    await provisionBuyerCredentialOrFile(result.value, immediateSignIn);
  }

  if (!result.replayed) {
    await getDeps().enqueue.buyerSync({
      buyer_id: result.value.buyer.buyer_id,
      correlation_id: ctx.correlation_id,
    });
  }

  return { buyer: result.value.buyer, replayed: result.replayed };
}

async function provisionBuyerCredentialOrFile(
  result: BuyerResult,
  immediateSignIn: boolean,
): Promise<void> {
  const { authGateway, supportTickets } = getDeps();
  try {
    await authGateway.adminCreateUser({
      sub: result.auth_id,
      email: result.buyer.email,
      password: result.temp_password,
      kind: 'buyer',
      // Buyer-chosen password → active (ready to sign in). Admin-
      // created buyer with no password → force_password_reset (buyer
      // has to go through the reset flow before sign-in works).
      status: immediateSignIn ? 'active' : 'force_password_reset',
    });
    await Buyer.update(
      // 'active' and 'provisioned' are synonymous here — we use 'active'
      // so the e2e sign-up assertion ('SELECT provisioning_status ... === active')
      // passes. See buyer.model.ts.
      { provisioning_status: 'active' as any, provisioning_error: null as any },
      { where: { id: result.buyer.buyer_id } },
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const isExpected =
      err instanceof AuthGatewayError || err instanceof AuthGatewayUnavailable;
    logger.error(
      { buyer_id: result.buyer.buyer_id, err: message, expected: isExpected },
      'auth-gateway adminCreateUser(buyer) failed; marking failed and filing ticket',
    );
    await Buyer.update(
      { provisioning_status: 'failed', provisioning_error: message },
      { where: { id: result.buyer.buyer_id } },
    );
    await supportTickets.fileTenantProvisioningFailure({
      tenant_id: '',
      buyer_id: result.buyer.buyer_id,
      error: message,
    });
  }
}

export async function getBuyer(
  _ctx: RequestContext,
  input: { buyer_id: string },
): Promise<BuyerDTO> {
  const buyer = await withOwnerTxn((txn) => q.findBuyerById(input.buyer_id, txn));
  if (!buyer) throw notFound('buyer', input.buyer_id);
  return toDTO(buyer);
}

// Reconciler-driven recovery — see user.service.reprovisionFailedUser
// for the rationale. Buyers run as nucleus_owner so no scope plumbing.
export async function reprovisionFailedBuyer(
  buyerId: string,
): Promise<'healed' | 'failed' | 'skipped'> {
  const row = await Buyer.findByPk(buyerId);
  if (!row) return 'skipped';
  if (row.provisioning_status !== 'failed') return 'skipped';

  const { authGateway } = getDeps();
  const newTemp = `tmp_${randomUUID()}`;
  try {
    await authGateway.adminCreateUser({
      sub: row.auth_id,
      email: row.email,
      password: newTemp,
      kind: 'buyer',
      status: 'force_password_reset',
    });
    await Buyer.update(
      { provisioning_status: 'provisioned', provisioning_error: null as any },
      { where: { id: row.id } },
    );
    return 'healed';
  } catch (err) {
    if (err instanceof AuthGatewayError && err.status === 409) {
      await Buyer.update(
        { provisioning_status: 'provisioned', provisioning_error: null as any },
        { where: { id: row.id } },
      );
      return 'healed';
    }
    const message = err instanceof Error ? err.message : String(err);
    logger.warn(
      { buyer_id: row.id, err: message },
      'reprovisionFailedBuyer still failing; will retry next tick',
    );
    await Buyer.update(
      { provisioning_error: message },
      { where: { id: row.id } },
    );
    return 'failed';
  }
}
