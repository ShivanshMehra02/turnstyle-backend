// Phase 3a: run only the *first* Drizzle migration (0000_*). For
// support-core there is currently no admin-window seeding done between
// migrate-first and migrate, so this script is structurally identical to
// migrate.ts when only one migration exists. It exists for symmetry with
// other Drizzle services that need a bootstrap window before RLS is fully
// armed; if you add 0001+ to this service, this script will need to either
// (a) point at a curated subset folder, or (b) be replaced by a small
// migrate-up-to(N) helper. Today we just run the migrator once — drizzle
// only applies un-applied migrations, so calling migrate.ts after this is
// a no-op for 0000.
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
  // Owner role for DDL — same reasoning as src/db/setup/migrate.ts.
  const url = env.OWNER_DATABASE_URL ?? env.DATABASE_URL;
  if (!env.OWNER_DATABASE_URL) {
    console.warn(
      "[support-core db:migrate-first] OWNER_DATABASE_URL not set — falling back to DATABASE_URL",
    );
  }
  const sql = postgres(url, { max: 1, onnotice: () => {} });
  const db = drizzle(sql);
  try {
    console.log("[support-core db:migrate-first] applying 0000");
    await migrate(db, { migrationsFolder: MIGRATIONS_DIR });
    console.log("[support-core db:migrate-first] done");
  } finally {
    await sql.end({ timeout: 5 });
  }
}

if (import.meta.main) {
  main()
    .then(() => process.exit(0))
    .catch((err) => {
      console.error("[support-core db:migrate-first] failed", err);
      process.exit(1);
    });
}
