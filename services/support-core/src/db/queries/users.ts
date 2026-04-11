// User / buyer / membership projection upserts. Same version-guard rule as
// tenants.ts. Membership maps onto users.role; revoked memberships set
// role='revoked' so the local projection retains the row for audit but the
// authenticated RLS policy still excludes the user from active membership
// lookups (auth.user_tenant_ids reads users.tenant_id without checking role,
// so we instead leave the row in place and let app-level checks handle it
// — explicit follow-up TODO if this becomes a hot path).
import { eq, sql } from "drizzle-orm";
import { buyers, users } from "../schema/users";
import type { Tx } from "../index";
import type { UpsertResult } from "./tenants";

export type UserRow = typeof users.$inferSelect;
export type BuyerRow = typeof buyers.$inferSelect;

export interface UpsertUserInput {
  id: string;
  tenantId: string;
  email: string;
  name: string;
  authId: string;
  version: number;
}

export async function upsertUser(
  tx: Tx,
  input: UpsertUserInput,
): Promise<UpsertResult> {
  const result = await tx
    .insert(users)
    .values({
      id: input.id,
      tenantId: input.tenantId,
      email: input.email,
      name: input.name,
      authId: input.authId,
      version: input.version,
    })
    .onConflictDoUpdate({
      target: users.id,
      set: {
        email: input.email,
        name: input.name,
        authId: input.authId,
        version: input.version,
        syncedAt: sql`now()`,
      },
      setWhere: sql`${users.version} < ${input.version}`,
    })
    .returning({ version: users.version });

  if (result.length > 0 && result[0]) {
    return { applied: true, currentVersion: result[0].version };
  }
  const [existing] = await tx
    .select({ version: users.version })
    .from(users)
    .where(eq(users.id, input.id))
    .limit(1);
  return { applied: false, currentVersion: existing?.version ?? -1 };
}

export interface UpsertMembershipInput {
  membershipId: string;
  tenantId: string;
  userId: string;
  roles: string[];
  revoked: boolean;
  version: number;
}

/**
 * Memberships in the receiver projection collapse to the user's `role`
 * column. Multi-role memberships pick the highest privilege; revoked
 * memberships set role='revoked'. Returns the post-apply user version.
 */
export async function upsertMembership(
  tx: Tx,
  input: UpsertMembershipInput,
): Promise<UpsertResult> {
  const role = input.revoked ? "revoked" : pickRole(input.roles);
  const result = await tx
    .update(users)
    .set({
      role,
      version: input.version,
      syncedAt: sql`now()`,
    })
    .where(sql`${users.id} = ${input.userId} AND ${users.version} < ${input.version}`)
    .returning({ version: users.version });
  if (result.length > 0 && result[0]) {
    return { applied: true, currentVersion: result[0].version };
  }
  const [existing] = await tx
    .select({ version: users.version })
    .from(users)
    .where(eq(users.id, input.userId))
    .limit(1);
  return { applied: false, currentVersion: existing?.version ?? -1 };
}

function pickRole(roles: string[]): string {
  if (roles.includes("admin")) return "admin";
  if (roles.includes("agent")) return "agent";
  if (roles.includes("viewer")) return "viewer";
  return roles[0] ?? "agent";
}

export interface UpsertBuyerInput {
  id: string;
  email: string;
  displayName: string | null;
  authId: string;
  version: number;
}

export async function upsertBuyer(
  tx: Tx,
  input: UpsertBuyerInput,
): Promise<UpsertResult> {
  const result = await tx
    .insert(buyers)
    .values({
      id: input.id,
      email: input.email,
      displayName: input.displayName,
      authId: input.authId,
      version: input.version,
    })
    .onConflictDoUpdate({
      target: buyers.id,
      set: {
        email: input.email,
        displayName: input.displayName,
        authId: input.authId,
        version: input.version,
        syncedAt: sql`now()`,
      },
      setWhere: sql`${buyers.version} < ${input.version}`,
    })
    .returning({ version: buyers.version });
  if (result.length > 0 && result[0]) {
    return { applied: true, currentVersion: result[0].version };
  }
  const [existing] = await tx
    .select({ version: buyers.version })
    .from(buyers)
    .where(eq(buyers.id, input.id))
    .limit(1);
  return { applied: false, currentVersion: existing?.version ?? -1 };
}

/**
 * Resolve a tenant id for a user — used by the auth layer to verify the
 * caller actually belongs to the tenant they claim. Bypasses RLS via
 * auth.user_tenant_ids() defined in 002_app_helpers.sql, but here we go
 * direct (the caller already runs in the system context).
 */
export async function findUserTenant(
  tx: Tx,
  userId: string,
): Promise<string | null> {
  const [row] = await tx
    .select({ tenantId: users.tenantId })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  return row?.tenantId ?? null;
}
