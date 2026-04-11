// Phase 003b: applies Drizzle migrations 0001..N. Today this is a no-op
// because only 0000 exists, but the script is wired up so adding new
// migrations doesn't require touching db:setup.

import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { join } from "node:path";
import postgres from "postgres";
import env from "@env";

const migrationsFolder = join(
  import.meta.dir,
  "../../../infra/postgres/003-drizzle",
);

const client = postgres(env.DATABASE_URL, { max: 1, prepare: false });
const db = drizzle(client);

try {
  console.log(`[db:migrate] running drizzle migrations from ${migrationsFolder}`);
  await migrate(db, { migrationsFolder });
  console.log("[db:migrate] complete");
} finally {
  await client.end({ timeout: 5 });
}
