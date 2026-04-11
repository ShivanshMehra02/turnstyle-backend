// API key auth middleware. Stripe shape:
//   Authorization: Bearer sk_test_...
//
// We look up the row by `key_prefix` (first 16 chars of the key, which is
// the unique index column), bcrypt-verify the full key against `key_hash`,
// and stash the resolved account on the Hono context. Failed lookups,
// hash mismatches, and revoked keys all 401.
import type { Context, MiddlewareHandler } from "hono";
import { HTTPException } from "hono/http-exception";
import { eq } from "drizzle-orm";
import { withSystem } from "@/db";
import { accounts, apiKeys } from "@/db/schema/api_keys";

export type ResolvedAccount = { id: string; publicId: string };

declare module "hono" {
  interface ContextVariableMap {
    account: ResolvedAccount;
  }
}

// Pure helper extracted for unit-testability. Returns the parsed key
// or null. Bearer-only, secret-only.
export function parseSecretKey(authHeader: string | undefined): string | null {
  if (!authHeader) return null;
  const m = authHeader.match(/^Bearer\s+(\S+)$/i);
  if (!m) return null;
  const key = m[1]!;
  if (!key.startsWith("sk_")) return null;
  return key;
}

export const requireSecretKey: MiddlewareHandler = async (c, next) => {
  const key = parseSecretKey(c.req.header("authorization"));
  if (!key) throw new HTTPException(401, { message: "missing api key" });
  const prefix = key.slice(0, 16);

  const resolved = await withSystem(async (tx) => {
    const rows = await tx
      .select({
        id: apiKeys.id,
        accountId: apiKeys.accountId,
        keyHash: apiKeys.keyHash,
        revokedAt: apiKeys.revokedAt,
      })
      .from(apiKeys)
      .where(eq(apiKeys.keyPrefix, prefix))
      .limit(1);
    const found = rows[0];
    if (!found || found.revokedAt) return null;
    const ok = await Bun.password.verify(key, found.keyHash, "bcrypt");
    if (!ok) return null;
    const acct = await tx
      .select({ id: accounts.id, publicId: accounts.publicId })
      .from(accounts)
      .where(eq(accounts.id, found.accountId))
      .limit(1);
    if (!acct[0]) return null;
    // Fire-and-forget last-used update inside the same tx.
    await tx
      .update(apiKeys)
      .set({ lastUsedAt: new Date() })
      .where(eq(apiKeys.id, found.id));
    return acct[0];
  });

  if (!resolved) throw new HTTPException(401, { message: "invalid api key" });
  c.set("account", resolved);
  await next();
};

export function getAccount(c: Context): ResolvedAccount {
  const a = c.get("account");
  if (!a) throw new HTTPException(401, { message: "unauthenticated" });
  return a;
}
