// Phase 003a: applies Drizzle migration 0000 ONLY, then opens the
// admin-tenant bootstrap window: inserts the admin tenant row directly
// (as nucleus_owner, RLS bypassed) so that any future migration that
// references it via FK has a target.
//
// The split between migrate-first.ts and migrate.ts exists because the
// admin tenant must be present before later migrations create policies
// or tables that constrain against it. We currently only have one
// drizzle migration (0000), so this script applies it and seeds the
// admin tenant. As more migrations land, they go in `migrate.ts`.

import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { sql } from "drizzle-orm";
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
  console.log(`[db:migrate-first] running drizzle migrations from ${migrationsFolder}`);
  await migrate(db, { migrationsFolder });

  console.log("[db:migrate-first] seeding admin tenant in bootstrap window");
  await db.execute(sql`
    INSERT INTO tenants (id, name, status, version)
    VALUES (${env.ADMIN_TENANT_ID}, ${env.ADMIN_TENANT_NAME}, 'active', 1)
    ON CONFLICT (id) DO NOTHING
  `);
  console.log("[db:migrate-first] complete");
} finally {
  await client.end({ timeout: 5 });
}
