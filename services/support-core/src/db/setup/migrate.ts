// Phase 3b: run all Drizzle migrations. Idempotent — drizzle records the
// applied set in __drizzle_migrations and skips those.
//
// Connects as the OWNER role (env.OWNER_DATABASE_URL → nucleus_owner)
// because the 0000 migration does owner-level work: CREATE TABLE,
// CREATE POLICY, ALTER TABLE ENABLE RLS, etc. nucleus_services has no
// privilege for any of that. Only the runtime container connects as
// nucleus_services; migration tooling always connects as the owner.
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { resolve } from "node:path";
import postgres from "postgres";
import env from "../../config/env";

const MIGRATIONS_DIR = resolve(
  import.meta.dir,
  "../../../infra/postgres/003-drizzle",
);

async function main(): Promise<void> {
  const url = env.OWNER_DATABASE_URL ?? env.DATABASE_URL;
  if (!env.OWNER_DATABASE_URL) {
    console.warn(
      "[support-core db:migrate] OWNER_DATABASE_URL not set — falling back to DATABASE_URL (nucleus_services has no DDL privilege; this will fail)",
    );
  }
  const sql = postgres(url, { max: 1, onnotice: () => {} });
  const db = drizzle(sql);
  try {
    console.log("[support-core db:migrate] applying drizzle migrations");
    await migrate(db, { migrationsFolder: MIGRATIONS_DIR });
    console.log("[support-core db:migrate] done");
  } finally {
    await sql.end({ timeout: 5 });
  }
}

if (import.meta.main) {
  main()
    .then(() => process.exit(0))
    .catch((err) => {
      console.error("[support-core db:migrate] failed", err);
      process.exit(1);
    });
}
