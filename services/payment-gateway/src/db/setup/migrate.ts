// Phase 003: run Drizzle migrations.
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import { join } from "node:path";
import env from "@env";

const client = postgres(env.DATABASE_URL, { max: 1, prepare: false });
const db = drizzle(client);
try {
  await migrate(db, {
    migrationsFolder: join(import.meta.dir, "../../../infra/postgres/003-drizzle"),
  });
  console.log("[db:setup] phase 003 (drizzle) complete");
} finally {
  await client.end({ timeout: 5 });
}
