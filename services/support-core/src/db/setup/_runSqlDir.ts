// Shared helper: execute every .sql file in a directory in lexical order.
// Used by setup.ts and setup-post.ts.
//
// Connects with the OWNER role (env.OWNER_DATABASE_URL → nucleus_owner)
// because the schema-core and post-migration .sql files do owner-level
// work — CREATE SCHEMA, CREATE FUNCTION, CREATE POLICY, GRANT, ALTER
// TABLE ENABLE RLS — that nucleus_services has no privilege to perform.
// In production this script is only invoked from migration tooling, never
// from the runtime container, so the owner credential is the right one
// to use here. The runtime pool stays nucleus_services.
//
// If OWNER_DATABASE_URL isn't set (e.g. legacy callers), fall back to
// DATABASE_URL with a warning — that's the pre-post-bootstrap behavior.
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import postgres from "postgres";
import env from "../../config/env";

export async function runSqlDir(label: string, absDir: string): Promise<void> {
  const url = env.OWNER_DATABASE_URL ?? env.DATABASE_URL;
  if (!env.OWNER_DATABASE_URL) {
    console.warn(
      `[support-core ${label}] OWNER_DATABASE_URL not set — falling back to DATABASE_URL (this will fail under nucleus_services)`,
    );
  }
  const sql = postgres(url, { max: 1, onnotice: () => {} });
  try {
    const entries = (await readdir(absDir))
      .filter((f) => f.endsWith(".sql"))
      .sort();
    if (entries.length === 0) {
      console.log(`[support-core ${label}] no .sql files in ${absDir}`);
      return;
    }
    for (const file of entries) {
      const path = join(absDir, file);
      const body = await readFile(path, "utf8");
      console.log(`[support-core ${label}] applying ${file}`);
      await sql.unsafe(body);
    }
    console.log(`[support-core ${label}] done`);
  } finally {
    await sql.end({ timeout: 5 });
  }
}
