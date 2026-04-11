// Liveness + readiness. Liveness is unconditional; readiness pings the DB.
import { Hono } from "hono";
import { sql } from "drizzle-orm";
import { db } from "../../db";

export const healthRoutes = new Hono();

healthRoutes.get("/healthz", (c) => c.json({ ok: true }));

healthRoutes.get("/readyz", async (c) => {
  try {
    await db.execute(sql`SELECT 1`);
    return c.json({ ok: true });
  } catch (err) {
    return c.json({ ok: false, error: (err as Error).message }, 503);
  }
});
