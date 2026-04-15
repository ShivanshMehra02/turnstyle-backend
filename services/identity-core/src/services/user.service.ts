// User domain service. CreateUser is the most subtle handler in this
// service because it sits on the auth seam and has to obey the
// commit-first rollback rule:
//
//   1. Open txn under the tenant scope.
//   2. Read+write the idempotency_keys row inside the txn.
//   3. Insert users + memberships rows with provisioning_status='pending'.
//   4. COMMIT.                                  <-- the locked rule
//   5. Call authGateway.adminCreateUser(...).
//   6. On success: UPDATE users SET provisioning_status='provisioned'.
//   7. On failure: UPDATE users SET provisioning_status='failed' AND
//      file a TENANT_PROVISIONING_FAILURE ticket against support-core.
//      We do NOT roll back. Return success to the caller — the local
//      row is the durable record, the ticket is the compensating signal.
//
// See docs/context/05-auth-identity-seam.md.

import { randomUUID } from "node:crypto";
import { User, Membership } from "@/models";
import type { UserRole } from "@/models/user.model";
import type { MembershipRole } from "@/models/membership.model";
import * as q from "@/db/queries/user.queries";
import { withTenantTxn, withOwnerTxn, RequestContext } from "@/db/session";
import { runIdempotent } from "./idempotency";
import { invalidArgument, notFound } from "@/lib/errors";
import { TURNSTYLE_TENANT_ID } from "@/config/constants";
import { getDeps } from "./deps";
import {
  AuthGatewayError,
  AuthGatewayUnavailable,
} from "@/clients/auth-gateway-client";
import logger from "@/lib/logger";

export interface UserDTO {
  user_id: string;
  email: string;
  display_name: string;
  version: number;
  created_at: string;
}

interface UserResult {
  user: UserDTO;
  // Pulled out so the post-commit auth-gateway call has the data without
  // re-fetching. Cached in idempotency.response_json on replay.
  auth_id: string;
  temp_password: string;
}

function toDTO(u: User): UserDTO {
  return {
    user_id: u.id,
    email: u.email,
    display_name: u.name,
    version: Number(u.version),
    created_at: (u.get("createdAt") as Date).toISOString(),
  };
}

export async function createUser(
  ctx: RequestContext,
  input: { email: string; display_name: string; role?: UserRole },
): Promise<{ user: UserDTO; temp_password: string; replayed: boolean }> {
  if (!input.email) throw invalidArgument("email required", "email");
  if (!ctx.tenant_id)
    throw invalidArgument("ctx.tenant_id required", "ctx.tenant_id");

  const role: UserRole = input.role ?? "agent";
  const membershipRole: MembershipRole =
    role === "viewer" ? "viewer" : role === "admin" ? "admin" : "agent";

  // Phase A: durable local write inside a single txn. Idempotency lookup
  // shares the txn so a replay never double-inserts.
  const result = await withTenantTxn(ctx, async (txn) => {
    return runIdempotent<UserResult>(
      txn,
      ctx.idempotency_key,
      "create-user",
      input,
      async () => {
        const auth_id = randomUUID();
        const temp_password = generateTempPassword();
        const u = await q.createUser(
          {
            tenant_id: ctx.tenant_id,
            email: input.email,
            name: input.display_name,
            auth_id,
          },
          txn,
        );
        // user.role mirrors the invite role so `/v1/me` and any staff-
        // directory read knows what the caller is without re-joining
        // memberships.
        if (role !== "agent") {
          await u.update({ role }, { transaction: txn });
        }
        // Self-membership: every staff user is a member of their home tenant.
        await Membership.create(
          {
            user_id: u.id,
            tenant_id: ctx.tenant_id,
            role: membershipRole,
            version: 0,
          },
          { transaction: txn },
        );
        return { user: toDTO(u), auth_id, temp_password };
      },
    );
  });

  // Replays skip the auth-gateway call entirely — the original attempt
  // either succeeded (provisioning_status='provisioned') or filed a
  // ticket (provisioning_status='failed'). Either way, the durable
  // result is already in the DB and the ticket is already filed.
  if (result.replayed) {
    return {
      user: result.value.user,
      temp_password: result.value.temp_password,
      replayed: true,
    };
  }

  // Phase B: post-commit auth-gateway call. NEVER inside the txn — the
  // commit-first rollback rule depends on this ordering.
  await provisionCredentialOrFile(ctx.tenant_id, membershipRole, result.value);

  return {
    user: result.value.user,
    temp_password: result.value.temp_password,
    replayed: false,
  };
}

// Groups shape matches what scanner-ingest + admin-ui expect: the
// claim is a scoped tenant membership with the active role, e.g.
// `tenant:11111111-.....:admin`. Scanner-ingest reads the first
// `tenant:<uuid>:*` entry to derive the caller's tenant. admin-ui
// switches routes on the suffix (`:admin` vs `:agent`).
export function staffGroupsFor(
  tenantId: string,
  role: MembershipRole,
  extra: string[] = [],
): string[] {
  const scoped = `tenant:${tenantId}:${role}`;
  const base = ["staff", scoped];
  if (tenantId === TURNSTYLE_TENANT_ID) base.push("platform-admin");
  for (const g of extra) if (!base.includes(g)) base.push(g);
  return base;
}

async function provisionCredentialOrFile(
  tenantId: string,
  role: MembershipRole,
  result: UserResult,
): Promise<void> {
  const { authGateway, supportTickets } = getDeps();
  try {
    await authGateway.adminCreateUser({
      sub: result.auth_id,
      email: result.user.email,
      password: result.temp_password,
      kind: "staff",
      status: "force_password_reset",
      groups: staffGroupsFor(tenantId, role),
    });
    // Bare User.update would run on nucleus_services without an
    // app.tenant_id GUC set, so RLS would filter the row out and the
    // UPDATE would silently affect 0 rows. withOwnerTxn escalates to
    // BYPASSRLS. Same reasoning for the failure path below.
    await withOwnerTxn((txn) =>
      User.update(
        { provisioning_status: "provisioned", provisioning_error: null as any },
        { where: { id: result.user.user_id }, transaction: txn },
      ),
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const isExpected =
      err instanceof AuthGatewayError || err instanceof AuthGatewayUnavailable;
    logger.error(
      { user_id: result.user.user_id, err: message, expected: isExpected },
      "auth-gateway adminCreateUser failed; marking failed and filing ticket",
    );
    await withOwnerTxn((txn) =>
      User.update(
        { provisioning_status: "failed", provisioning_error: message },
        { where: { id: result.user.user_id }, transaction: txn },
      ),
    );
    await supportTickets.fileTenantProvisioningFailure({
      tenant_id: tenantId,
      user_id: result.user.user_id,
      error: message,
    });
  }
}

function generateTempPassword(): string {
  // Throwaway password — auth-gateway is told status='force_password_reset'
  // so the user has to set a real one before sign-in works. We still need
  // *something* to put in the create call.
  return `tmp_${randomUUID()}_${Date.now()}`;
}

// Reconciler-driven recovery for users left in provisioning_status='failed'.
// The reconciler walks every such row and calls this; we re-attempt
// adminCreateUser with a fresh temp password and flip the row to
// 'provisioned' on success. On AuthGatewayError(409) we ALSO flip to
// provisioned — the credential already exists in auth-gateway from a
// prior partial attempt, so it's effectively healed. Other failures
// leave the row in 'failed' so a future tick can retry.
//
// Returns:
//   'healed'  → row is now 'provisioned'
//   'failed'  → still in 'failed'; reconciler will see it on the next tick
//   'skipped' → row was not in 'failed' state when looked up
export async function reprovisionFailedUser(
  userId: string,
): Promise<"healed" | "failed" | "skipped"> {
  // Read under owner so RLS doesn't hide the row — the reconciler
  // has no per-row tenant context to set.
  const row = await withOwnerTxn((txn) =>
    User.findByPk(userId, { transaction: txn }),
  );
  if (!row) return "skipped";
  if (row.provisioning_status !== "failed") return "skipped";

  const { authGateway } = getDeps();
  const newTemp = generateTempPassword();
  try {
    await authGateway.adminCreateUser({
      sub: row.auth_id,
      email: row.email,
      password: newTemp,
      kind: "staff",
      status: "force_password_reset",
    });
    await withOwnerTxn((txn) =>
      User.update(
        { provisioning_status: "provisioned", provisioning_error: null as any },
        { where: { id: row.id }, transaction: txn },
      ),
    );
    return "healed";
  } catch (err) {
    // 409 means the credential is already in auth-gateway from an
    // earlier partial attempt. That's effectively healed — mark
    // provisioned so the reconciler stops re-running this row.
    if (err instanceof AuthGatewayError && err.status === 409) {
      await withOwnerTxn((txn) =>
        User.update(
          {
            provisioning_status: "provisioned",
            provisioning_error: null as any,
          },
          { where: { id: row.id }, transaction: txn },
        ),
      );
      return "healed";
    }
    const message = err instanceof Error ? err.message : String(err);
    logger.warn(
      { user_id: row.id, err: message },
      "reprovisionFailedUser still failing; will retry next tick",
    );
    await withOwnerTxn((txn) =>
      User.update(
        { provisioning_error: message },
        { where: { id: row.id }, transaction: txn },
      ),
    );
    return "failed";
  }
}

export async function getUser(
  ctx: RequestContext,
  input: { user_id: string },
): Promise<UserDTO> {
  const user = await withTenantTxn(ctx, (txn) =>
    q.findUserById(input.user_id, txn),
  );
  if (!user) throw notFound("user", input.user_id);
  return toDTO(user);
}
