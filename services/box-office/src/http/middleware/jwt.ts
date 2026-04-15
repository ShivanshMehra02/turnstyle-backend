// Validates the buyer JWT on every protected route. Pulls the bearer
// token, verifies it via lib/auth/jwt.ts, and stashes the resolved
// claims on c.var for the handlers.
//
// The JWT `sub` is the auth_id (assigned by identity-core for
// auth-gateway), NOT the buyer_id used in box-office's buyers table.
// We resolve the real buyer_id from buyers.auth_id so that downstream
// handlers (e.g. createOrder) use the correct FK value.
//
// ── Canonical JWT contract ──
//
// Buyer JWTs (kind: "buyer"):
//   - `sub` = auth_id (UUID assigned by identity-core for auth-gateway).
//   - Does NOT carry tenant_id. Buyers are platform-global.
//   - Tenant context comes from the X-Tenant-Id header on every request.
//   - buyer_id is resolved from buyers.auth_id using the auth_id in `sub`.
//
// Staff JWTs (kind: "staff"):
//   - `sub` = user_id (identity-core's user UUID).
//   - Carries `cognito:groups` with tenant membership/admin entries.
//   - Tenant context: extract from groups, fall back to X-Tenant-Id header.
//
// This middleware currently handles buyer JWTs only. Staff JWT support
// is handled separately where needed.

import type { MiddlewareHandler } from "hono";
import { eq } from "drizzle-orm";
import env from "@env";
import { verifyBuyerJwt } from "../../lib/auth/jwt";
import { createOwnerClient } from "../../db";
import { buyers } from "../../db/schema";
import { logger } from "../../lib/logging/logger";

interface IdentityMeResponse {
  user?: {
    user_id?: string;
    email?: string;
    display_name?: string;
    kind?: string;
  };
}

async function findBuyerIdByAuthId(authId: string): Promise<string | null> {
  return createOwnerClient(async (tx) => {
    const rows = await tx
      .select({ id: buyers.id })
      .from(buyers)
      .where(eq(buyers.authId, authId))
      .limit(1);
    return rows[0]?.id ?? null;
  });
}

async function reconcileBuyerFromIdentity(
  authId: string,
  token: string,
): Promise<string | null> {
  const res = await fetch(`${env.IDENTITY_CORE_HTTP_URL}/v1/me`, {
    headers: { authorization: `Bearer ${token}` },
  });
  if (!res.ok) return null;

  const body = (await res.json()) as IdentityMeResponse;
  if (body.user?.kind !== "buyer" || !body.user.user_id || !body.user.email) {
    return null;
  }

  await createOwnerClient(async (tx) => {
    await tx
      .insert(buyers)
      .values({
        id: body.user!.user_id!,
        email: body.user!.email!,
        displayName: body.user?.display_name ?? null,
        authId,
        version: 0,
      })
      .onConflictDoUpdate({
        target: buyers.id,
        set: {
          email: body.user!.email!,
          displayName: body.user?.display_name ?? null,
          authId,
          syncedAt: new Date(),
        },
      });
  });

  return body.user.user_id;
}

export const jwtMiddleware: MiddlewareHandler = async (c, next) => {
  const auth = c.req.header("authorization");
  if (!auth?.toLowerCase().startsWith("bearer ")) {
    return c.json({ error: "missing bearer token" }, 401);
  }
  const token = auth.slice(7).trim();
  try {
    const claims = await verifyBuyerJwt(token);
    // Buyers are platform-global — their JWT doesn't carry tenant_id.
    // Fall back to x-tenant-id header so callers can supply tenant
    // context on GET requests (POST handlers can also read it from
    // the request body).
    const tenantId = claims.tenantId || c.req.header("x-tenant-id") || "";

    // Resolve real buyer_id from auth_id (JWT sub). The buyers table
    // is global (no RLS tenant filter), so we use the owner pool.
    const authId = claims.userId; // JWT sub = auth_id
    let buyerId = await findBuyerIdByAuthId(authId);
    if (!buyerId) {
      buyerId = await reconcileBuyerFromIdentity(authId, token);
    }
    buyerId ??= authId;

    c.set("tenantId", tenantId);
    c.set("userId", claims.userId);
    c.set("buyerId", buyerId);
    await next();
  } catch (err) {
    logger.warn({ err: (err as Error).message }, "jwt verification failed");
    return c.json({ error: "invalid token" }, 401);
  }
};
