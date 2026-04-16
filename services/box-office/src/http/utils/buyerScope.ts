// Helpers for buyer-scoped order lookups. Buyers have no tenant
// context; every per-order operation derives the tenant from the order
// itself via the owner pool, gated by an explicit `buyer_id` filter so
// a buyer cannot see (or act on) another buyer's order.

import { and, eq } from "drizzle-orm";
import { createOwnerClient } from "../../db";
import { events, orders } from "../../db/schema";

// Returns the tenant_id of the event, or null if the event does not exist.
export async function resolveEventTenant(eventId: string): Promise<string | null> {
  const rows = await createOwnerClient((tx) =>
    tx
      .select({ tenantId: events.tenantId })
      .from(events)
      .where(eq(events.id, eventId))
      .limit(1),
  );
  return rows[0]?.tenantId ?? null;
}

// Returns the tenant_id of the order if `buyerId` owns it. Null if
// the order doesn't exist OR belongs to a different buyer — handlers
// collapse both to 404 so we don't leak order existence across buyers.
export async function resolveOrderTenantForBuyer(
  orderId: string,
  buyerId: string,
): Promise<string | null> {
  const rows = await createOwnerClient((tx) =>
    tx
      .select({ tenantId: orders.tenantId })
      .from(orders)
      .where(and(eq(orders.id, orderId), eq(orders.buyerId, buyerId)))
      .limit(1),
  );
  return rows[0]?.tenantId ?? null;
}
