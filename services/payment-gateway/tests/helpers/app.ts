// Test helper: returns the live Hono app + demo seed identifiers.
// Tests assume `bun db:setup` has been run against a local Postgres + Redis.
import { createApp } from "@/http/app";
import { DEMO } from "@/db/setup/seed";

export const app = createApp();
export { DEMO };

export function authHeaders(): Record<string, string> {
  return {
    authorization: `Bearer ${DEMO.secretKey}`,
    "content-type": "application/json",
  };
}

export const BOX_OFFICE_BASE_URL =
  process.env.BOX_OFFICE_BASE_URL ?? "http://localhost:3001";
