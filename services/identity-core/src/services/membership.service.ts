// Membership domain service. AddMembership inserts a row and enqueues a
// SyncMembership push down the chain. RevokeMembership additionally
// disables the user's auth-gateway credential IF this was their last
// active membership — under the commit-first rule.

import { Op } from "sequelize";
import { Membership, User } from "@/models";
import type { MembershipRole } from "@/models/membership.model";
import * as q from "@/db/queries/membership.queries";
import { withTenantTxn, withOwnerTxn, RequestContext } from "@/db/session";
import { runIdempotent } from "./idempotency";
import {
  DomainError,
  ErrorCode,
  notFound,
  versionConflict,
  invalidArgument,
} from "@/lib/errors";
import { getDeps } from "./deps";
import {
  AuthGatewayError,
  AuthGatewayUnavailable,
} from "@/clients/auth-gateway-client";
import logger from "@/lib/logger";

export interface MembershipDTO {
  membership_id: string;
  tenant_id: string;
  user_id: string;
  roles: string[];
  version: number;
  revoked: boolean;
}

interface MembershipResult {
  membership: MembershipDTO;
}

function toDTO(m: Membership): MembershipDTO {
  return {
    membership_id: m.id,
    tenant_id: m.tenant_id,
    user_id: m.user_id,
    roles: [m.role],
    version: Number(m.version),
    revoked: !!m.revoked_at,
  };
}

export async function addMembership(
  ctx: RequestContext,
  input: { tenant_id: string; user_id: string; roles: string[] },
): Promise<{ membership: MembershipDTO; replayed: boolean }> {
  const result = await withTenantTxn(
    { ...ctx, tenant_id: input.tenant_id },
    async (txn) => {
      return runIdempotent<MembershipResult>(
        txn,
        ctx.idempotency_key,
        "add-membership",
        input,
        async () => {
          const role = (input.roles[0] as MembershipRole) || "agent";
          const m = await q.createMembership(
            { user_id: input.user_id, tenant_id: input.tenant_id, role },
            txn,
          );
          return { membership: toDTO(m) };
        },
      );
    },
  );

  if (!result.replayed) {
    await getDeps().enqueue.membershipSync({
      membership_id: result.value.membership.membership_id,
      correlation_id: ctx.correlation_id,
    });
  }
  return { membership: result.value.membership, replayed: result.replayed };
}

export async function revokeMembership(
  ctx: RequestContext,
  input: { membership_id: string; expected_version: number },
): Promise<{ membership: MembershipDTO; replayed: boolean }> {
  // Phase A: revoke locally inside the txn. We pre-resolve the user_id so
  // the post-commit cascade has what it needs.
  const result = await withTenantTxn(ctx, async (txn) => {
    return runIdempotent<MembershipResult & { user_id: string }>(
      txn,
      ctx.idempotency_key,
      "revoke-membership",
      input,
      async () => {
        const current = await q.findMembershipById(input.membership_id, txn);
        if (!current) throw notFound("membership", input.membership_id);
        if (Number(current.version) !== input.expected_version) {
          throw versionConflict(
            "membership",
            input.expected_version,
            Number(current.version),
          );
        }
        const [, rows] = await q.revokeMembershipWithVersion(
          input.membership_id,
          input.expected_version,
          txn,
        );
        if (!rows[0]) {
          throw versionConflict(
            "membership",
            input.expected_version,
            Number(current.version),
          );
        }
        return { membership: toDTO(rows[0]), user_id: rows[0].user_id };
      },
    );
  });

  if (!result.replayed) {
    await getDeps().enqueue.membershipSync({
      membership_id: result.value.membership.membership_id,
      correlation_id: ctx.correlation_id,
    });
    // Phase B: cascade. If this user has no other live memberships, ask
    // auth-gateway to disable the credential. Commit-first: failures here
    // file a ticket but do NOT roll back the local revoke.
    await maybeDisableUser(result.value.user_id, ctx.tenant_id);
  }

  return { membership: result.value.membership, replayed: result.replayed };
}

const VALID_ROLES = ["owner", "admin", "agent", "viewer"] as const;

export interface MemberWithUser {
  membership_id: string;
  user: { user_id: string; email: string; display_name: string };
  roles: string[];
  version: number;
  created_at: string;
}

function toMemberWithUser(m: Membership): MemberWithUser {
  return {
    membership_id: m.id,
    user: {
      user_id: m.user_id,
      email: m.user?.email ?? "",
      display_name: m.user?.name ?? "",
    },
    roles: [m.role],
    version: Number(m.version),
    created_at: (m.get("createdAt") as Date).toISOString(),
  };
}

export async function listMembershipsForTenant(
  tenantId: string,
): Promise<MemberWithUser[]> {
  const rows = await withOwnerTxn(async (txn) =>
    Membership.findAll({
      where: { tenant_id: tenantId, revoked_at: { [Op.is]: null } as any },
      include: [
        { model: User, as: "user", attributes: ["id", "email", "name"] },
      ],
      order: [["created_at", "ASC"]],
      transaction: txn,
    }),
  );
  return rows.map(toMemberWithUser);
}

export async function updateMembershipRoles(
  ctx: RequestContext,
  input: {
    membership_id: string;
    roles: string[];
    expected_version: number;
    actor_user_id: string;
  },
): Promise<{ membership: MembershipDTO; replayed: boolean }> {
  if (!input.roles.length) {
    throw invalidArgument("at least one role required", "roles");
  }
  for (const r of input.roles) {
    if (!(VALID_ROLES as readonly string[]).includes(r)) {
      throw invalidArgument(`invalid role: ${r}`, "roles");
    }
  }

  const result = await withOwnerTxn(async (txn) => {
    const current = await q.findMembershipById(input.membership_id, txn);
    if (!current) throw notFound("membership", input.membership_id);
    if (current.tenant_id !== ctx.tenant_id)
      throw notFound("membership", input.membership_id);
    if (Number(current.version) !== input.expected_version) {
      throw versionConflict(
        "membership",
        input.expected_version,
        Number(current.version),
      );
    }

    // Last-owner guard: if removing 'owner' from this membership, check
    // that at least one other active owner remains.
    const wasOwner =
      current.role === "admin" || (current.role as string) === "owner";
    const willBeOwner = input.roles.includes("owner");
    if (wasOwner && !willBeOwner) {
      const ownerCount = await countActiveOwners(ctx.tenant_id, txn);
      if (ownerCount <= 1) {
        throw new DomainError(
          ErrorCode.FAILED_PRECONDITION,
          "cannot remove owner role from the last owner",
        );
      }
    }

    // Map frontend role to internal model role. The first role is the
    // primary — identity-core stores a single role per membership row.
    const primaryRole = mapToMembershipRole(input.roles[0] ?? "agent");
    const [, rows] = await Membership.update(
      { role: primaryRole, version: input.expected_version + 1 },
      {
        where: { id: input.membership_id, version: input.expected_version },
        returning: true,
        transaction: txn,
      },
    );
    if (!rows[0]) {
      throw versionConflict(
        "membership",
        input.expected_version,
        Number(current.version),
      );
    }
    return rows[0];
  });

  await getDeps().enqueue.membershipSync({
    membership_id: result.id,
    correlation_id: ctx.correlation_id,
  });

  return { membership: toDTO(result), replayed: false };
}

export async function deleteMembership(
  ctx: RequestContext,
  input: { membership_id: string; actor_user_id: string },
): Promise<{ membership: MembershipDTO }> {
  const result = await withOwnerTxn(async (txn) => {
    const current = await q.findMembershipById(input.membership_id, txn);
    if (!current) throw notFound("membership", input.membership_id);
    if (current.tenant_id !== ctx.tenant_id)
      throw notFound("membership", input.membership_id);

    // Cannot remove self.
    if (current.user_id === input.actor_user_id) {
      throw new DomainError(
        ErrorCode.FAILED_PRECONDITION,
        "cannot remove yourself",
      );
    }

    // Last-owner guard.
    if (current.role === "admin") {
      const ownerCount = await countActiveOwners(ctx.tenant_id, txn);
      if (ownerCount <= 1) {
        throw new DomainError(
          ErrorCode.FAILED_PRECONDITION,
          "cannot remove the last owner",
        );
      }
    }

    const [, rows] = await Membership.update(
      { revoked_at: new Date(), version: Number(current.version) + 1 },
      {
        where: { id: input.membership_id },
        returning: true,
        transaction: txn,
      },
    );
    return rows[0] ?? current;
  });

  await getDeps().enqueue.membershipSync({
    membership_id: result.id,
    correlation_id: ctx.correlation_id,
  });

  // Cascade: disable auth if last membership.
  await maybeDisableUser(result.user_id, ctx.tenant_id);

  return { membership: toDTO(result) };
}

async function countActiveOwners(tenantId: string, txn: any): Promise<number> {
  return Membership.count({
    where: {
      tenant_id: tenantId,
      role: "admin", // 'admin' is the internal equivalent of 'owner'
      revoked_at: { [Op.is]: null } as any,
    },
    transaction: txn,
  });
}

function mapToMembershipRole(role: string): MembershipRole {
  if (role === "owner" || role === "admin") return "admin";
  if (role === "viewer") return "viewer";
  return "agent";
}

async function maybeDisableUser(
  userId: string,
  tenantId: string,
): Promise<void> {
  // Cross-tenant read: we need to see memberships across every
  // tenant the user is in, and users is tenant-scoped — RLS would
  // hide both under a bare nucleus_services connection. withOwnerTxn
  // escalates to BYPASSRLS for this single read.
  const { live, user } = await withOwnerTxn(async (txn) => {
    const live = await Membership.count({
      where: { user_id: userId, revoked_at: { [Op.is]: null } as any },
      transaction: txn,
    });
    const user = await User.findByPk(userId, { transaction: txn });
    return { live, user };
  });
  if (live > 0) return;
  if (!user) return;

  const { authGateway, supportTickets } = getDeps();
  try {
    await authGateway.adminDisable(user.auth_id);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const isExpected =
      err instanceof AuthGatewayError || err instanceof AuthGatewayUnavailable;
    logger.error(
      { user_id: userId, err: message, expected: isExpected },
      "auth-gateway adminDisable failed; filing ticket",
    );
    await supportTickets.fileTenantProvisioningFailure({
      tenant_id: tenantId,
      user_id: userId,
      error: message,
    });
  }
}
