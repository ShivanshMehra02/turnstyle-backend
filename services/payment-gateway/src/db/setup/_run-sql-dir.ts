// Tiny helper used by setup.ts / setup-post.ts / seed.ts. Same pattern as
// box-office: read every .sql file in a directory in lexical order, split
// on Drizzle's `--> statement-breakpoint` markers, and execute. Uses a
// dedicated postgres connection so it does not collide with the runtime
// pool.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import postgres from "postgres";
import env from "@env";

export async function runSqlDir(dir: string): Promise<void> {
  const files = readdirSync(dir)
    .filter((f) => f.endsWith(".sql"))
    .sort();
  if (files.length === 0) {
    console.log(`[db:setup] no .sql files in ${dir}`);
    return;
  }
  const client = postgres(env.DATABASE_URL, { max: 1, prepare: false });
  try {
    for (const f of files) {
      const path = join(dir, f);
      const body = readFileSync(path, "utf8");
      console.log(`[db:setup] applying ${path}`);
      const stmts = body.includes("--> statement-breakpoint")
        ? body.split("--> statement-breakpoint")
        : [body];
      for (const stmt of stmts) {
        const trimmed = stmt.trim();
        if (!trimmed) continue;
        await client.unsafe(trimmed);
      }
    }
  } finally {
    await client.end({ timeout: 5 });
  }
}
