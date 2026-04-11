// Buyers projection lookups. The projection is a no-tenant table — see
// the policy in src/db/schema/buyers.ts. nucleus_services has unrestricted
// read access (the table holds nothing tenant-private; only routing data).

import { eq } from "drizzle-orm";
import type { Tx } from "../index";
import { buyers } from "../schema";

export async function getBuyerById(tx: Tx, id: string) {
  const rows = await tx.select().from(buyers).where(eq(buyers.id, id)).limit(1);
  return rows[0];
}

export async function getBuyerEmail(tx: Tx, id: string): Promise<string | null> {
  const row = await getBuyerById(tx, id);
  return row?.email ?? null;
}
