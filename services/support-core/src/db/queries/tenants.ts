// Tenant projection upsert with version-guard semantics.
//
// Rule (per docs/architecture/STATE_SYNC.md): apply the incoming row IFF
// incoming.version > local.version. Equal-or-lower is a no-op that returns
// {applied:false, currentVersion:<local>}. The handler maps that to
// SyncAck.NOOP_STALE.
import { eq, sql } from "drizzle-orm";
import { tenants } from "../schema/tenants";
import type { Tx } from "../index";

export type TenantRow = typeof tenants.$inferSelect;

export interface UpsertTenantInput {
  id: string;
  name: string;
  status: string;
  version: number;
}

export interface UpsertResult {
  applied: boolean;
  currentVersion: number;
}

export async function upsertTenant(
  tx: Tx,
  input: UpsertTenantInput,
): Promise<UpsertResult> {
  // INSERT … ON CONFLICT DO UPDATE WHERE incoming.version > existing.version.
  // RETURNING gives us the row only if applied; if the WHERE blocked the
  // UPDATE we re-read the existing row to report its version.
  const result = await tx
    .insert(tenants)
    .values({
      id: input.id,
      name: input.name,
      status: input.status,
      version: input.version,
    })
    .onConflictDoUpdate({
      target: tenants.id,
      set: {
        name: input.name,
        status: input.status,
        version: input.version,
        syncedAt: sql`now()`,
      },
      setWhere: sql`${tenants.version} < ${input.version}`,
    })
    .returning({ version: tenants.version });

  if (result.length > 0 && result[0]) {
    return { applied: true, currentVersion: result[0].version };
  }
  const [existing] = await tx
    .select({ version: tenants.version })
    .from(tenants)
    .where(eq(tenants.id, input.id))
    .limit(1);
  return { applied: false, currentVersion: existing?.version ?? -1 };
}
