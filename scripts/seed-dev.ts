#!/usr/bin/env bun
/*
 * scripts/seed-dev.ts
 *
 * Deterministic dev fixtures for the running compose stack. Re-running
 * restores the canonical demo tenant/event inventory so `make dev` and
 * the e2e suite behave predictably against an existing stack.
 *
 * What we seed:
 *   - 1 tenant       (Acme Tickets, ID 11111111-1111-1111-1111-111111111111)
 *   - 1 staff user   (alice@acme.test, owner role on the tenant)
 *   - 2 buyers       (order-reserved@example.test, redeem@example.test —
 *                     plus any signed up at e2e runtime via the public flow)
 *   - 1 venue        (The Round Room) in box-office
 *   - 1 event        (Spring Showcase, ID 4444...) with reserved + GA tiers
 *                     in box-office
 *   - matching event_inventory + event_tier_inventory + event_seats in
 *     fulfillment-core so the order saga has something to grab.
 *
 * Why HTTP + direct SQL instead of generated gRPC clients?
 * The original draft of this script lazy-imported gRPC client modules
 * that don't exist on disk. Identity-core has a complete REST surface
 * (POST /v1/tenants, /v1/tenants/:id/staff, /v1/buyers) that we use for
 * the auth-seam writes — that's the same surface the e2e suite hits, so
 * exercising it from seed has dual coverage value. Box-office and
 * fulfillment-core have NO public write surface for venues/events; we
 * insert via direct SQL as nucleus_owner (owner_pool with BYPASSRLS).
 * This is exactly the pattern the box-office demo seed.sql already uses.
 *
 * Sequence:
 *   1. identity-core: POST /v1/tenants                (idempotent on tenantId)
 *   2. identity-core: POST /v1/tenants/:id/staff      (idempotent on email)
 *   3. auth-gateway:  POST /v1/passwords/reset        (flip alice's temp -> 'staff-pw')
 *   4. box-office:    INSERT venue + sections (ON CONFLICT DO NOTHING)
 *   5. box-office:    INSERT tenant projection (in case sync chain hasn't
 *                     caught up) + event + tiers + tier_sections
 *   6. fulfillment:   INSERT tenant projection + event_inventory +
 *                     event_tier_inventory + 12 event_seats (Floor A1..A12)
 *
 * Designed to run from the host against the published localhost ports.
 * Override target hosts/ports via env vars if you're running this against
 * a remote stack.
 */

import pg from "pg";
const { Client } = pg;

// ----- canonical fixture IDs -----
const TURNSTYLE_TENANT_ID = "d7a89b2e-3f14-4c91-a6e1-5b2d8f09c4a7";
const TENANT_ID  = "11111111-1111-1111-1111-111111111111";
const VENUE_ID   = "33333333-3333-3333-3333-333333333333";
const SECTION_FLOOR_ID = "88888888-8888-8888-8888-888888888881";
const SECTION_GA_ID    = "88888888-8888-8888-8888-888888888882";
const EVENT_ID   = "44444444-4444-4444-4444-444444444444";
const TIER_RESERVED_ID = "99999999-9999-9999-9999-999999999991";
const TIER_GA_ID       = "99999999-9999-9999-9999-999999999992";

// ----- target endpoints -----
const IDENTITY_CORE_HTTP = process.env.SEED_IDENTITY_CORE_HTTP ?? "http://localhost:3003";
const AUTH_GATEWAY_HTTP  = process.env.SEED_AUTH_GATEWAY_HTTP  ?? "http://localhost:3000";
const PG_HOST = process.env.SEED_PG_HOST ?? "localhost";
const PG_PORT = Number(process.env.SEED_PG_PORT ?? 55432);
const PG_OWNER_USER = "nucleus_owner";
const PG_OWNER_PASSWORD = process.env.NUCLEUS_OWNER_PASSWORD ?? "nucleus_owner_dev";

// Dev-admin token: identity-core's HTTP middleware accepts a verbatim
// match against env.DEV_ADMIN_BEARER for /v1/tenants and /v1/tenants/:id/staff
// when not in production. Same value the e2e helper uses.
const ADMIN_BEARER = process.env.SEED_ADMIN_BEARER ?? "dev-admin-bearer-stub";

// Known passwords — must match what tests/e2e/scenarios/* sign in with.
const STAFF_PASSWORD = "staff-pw";
const ADMIN_PW = "admin-pw";
const BUYER_PW = "buyer-pw";
const ALICE_PASSWORD = STAFF_PASSWORD;
const ALICE_EMAIL = "alice@acme.test";
const SYSADMIN_EMAIL = "sysadmin@turnstyle.local";
const BOB_EMAIL = "bob@acme.test";
const CAROL_EMAIL = "carol@acme.test";
const BUYER_EMAIL = "buyer@example.test";

interface InviteStaffResponse {
  userId: string;
  tempPassword: string;
  replayed: boolean;
}

async function step(name: string, fn: () => Promise<unknown>): Promise<void> {
  process.stdout.write(`[seed] ${name}... `);
  try {
    await fn();
    console.log("ok");
  } catch (err) {
    console.log("FAIL");
    console.error(err);
    throw err;
  }
}

async function http<T = unknown>(
  url: string,
  opts: {
    method?: "GET" | "POST";
    body?: unknown;
    headers?: Record<string, string>;
    bearer?: string;
  } = {},
): Promise<{ status: number; body: T }> {
  const headers: Record<string, string> = {
    "content-type": "application/json",
    ...(opts.headers ?? {}),
  };
  if (opts.bearer) headers.authorization = `Bearer ${opts.bearer}`;
  // Bun ships fetch natively — no need for undici. The script runs on
  // the host against the published localhost ports.
  const res = await fetch(url, {
    method: opts.method ?? "GET",
    headers,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
  const text = await res.text();
  let parsed: T;
  try {
    parsed = text ? (JSON.parse(text) as T) : (undefined as T);
  } catch {
    parsed = text as unknown as T;
  }
  return { status: res.status, body: parsed };
}

async function httpOk<T = unknown>(
  url: string,
  opts: Parameters<typeof http<T>>[1] = {},
): Promise<T> {
  const res = await http<T>(url, opts);
  if (res.status < 200 || res.status >= 300) {
    throw new Error(
      `HTTP ${res.status} ${opts.method ?? "GET"} ${url}: ${JSON.stringify(res.body)}`,
    );
  }
  return res.body;
}

async function withOwner<T>(database: string, fn: (c: Client) => Promise<T>): Promise<T> {
  const client = new Client({
    host: PG_HOST,
    port: PG_PORT,
    user: PG_OWNER_USER,
    password: PG_OWNER_PASSWORD,
    database,
  });
  await client.connect();
  try {
    return await fn(client);
  } finally {
    await client.end();
  }
}

async function waitFor<T>(
  fn: () => Promise<T | null | undefined | false>,
  description: string,
  timeoutMs = 30_000,
): Promise<T> {
  const start = Date.now();
  let lastErr: unknown = null;
  while (Date.now() - start < timeoutMs) {
    try {
      const value = await fn();
      if (value) return value as T;
    } catch (err) {
      lastErr = err;
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(
    `[seed] gave up waiting for: ${description}` +
      (lastErr ? ` (last error: ${(lastErr as Error).message})` : ""),
  );
}

async function inviteAndReset(
  tenantId: string,
  email: string,
  role: string,
  displayName: string,
  finalPassword: string,
): Promise<void> {
  const invite = await httpOk<InviteStaffResponse>(
    `${IDENTITY_CORE_HTTP}/v1/tenants/${tenantId}/staff`,
    {
      method: "POST",
      bearer: ADMIN_BEARER,
      body: { email, role, display_name: displayName },
      headers: { "idempotency-key": `seed:invite:${email}:1` },
    },
  );
  // Best-effort password reset — tolerate 401 on re-runs (already rotated).
  const res = await http(`${AUTH_GATEWAY_HTTP}/v1/passwords/reset`, {
    method: "POST",
    body: {
      email,
      currentPassword: invite.tempPassword,
      newPassword: finalPassword,
    },
  });
  if (res.status === 204) return;
  if (res.status === 401) {
    const probe = await http(`${AUTH_GATEWAY_HTTP}/v1/sessions`, {
      method: "POST",
      body: { kind: "staff", email, password: finalPassword },
    });
    if (probe.status >= 200 && probe.status < 300) return;
    throw new Error(
      `password reset 401 AND sign-in probe ${probe.status} for ${email}`,
    );
  }
  throw new Error(`unexpected reset status ${res.status} for ${email}: ${JSON.stringify(res.body)}`);
}

async function main(): Promise<void> {
  console.log("[seed] identity-core:", IDENTITY_CORE_HTTP);
  console.log("[seed] auth-gateway: ", AUTH_GATEWAY_HTTP);
  console.log(`[seed] postgres:     ${PG_HOST}:${PG_PORT}`);

  // 0. Turnstyle platform tenant — must exist before platform-admin invite.
  await step("identity-core POST /v1/tenants (Turnstyle)", async () => {
    await httpOk(`${IDENTITY_CORE_HTTP}/v1/tenants`, {
      method: "POST",
      bearer: ADMIN_BEARER,
      body: {
        tenantId: TURNSTYLE_TENANT_ID,
        name: "Turnstyle",
        slug: "turnstyle",
      },
      headers: { "idempotency-key": `seed:tenant:${TURNSTYLE_TENANT_ID}:1` },
    });
  });

  // 0b. Platform admin on Turnstyle tenant.
  await step("invite + reset sysadmin@turnstyle.local (platform-admin)", async () => {
    await inviteAndReset(
      TURNSTYLE_TENANT_ID,
      SYSADMIN_EMAIL,
      "admin",
      "Sysadmin",
      ADMIN_PW,
    );
  });

  // 1. CreateTenant via identity-core REST. Idempotent on tenantId — the
  //    server returns 200 with replayed=true on a re-run.
  await step("identity-core POST /v1/tenants (Acme Tickets)", async () => {
    await httpOk(`${IDENTITY_CORE_HTTP}/v1/tenants`, {
      method: "POST",
      bearer: ADMIN_BEARER,
      body: {
        tenantId: TENANT_ID,
        name: "Acme Tickets",
        slug: "acme-tickets",
      },
      headers: { "idempotency-key": `seed:tenant:${TENANT_ID}:1` },
    });
  });

  // 2. Wait for the sync chain to land the tenant projection in box-office
  //    and fulfillment-core. The state-sync workers fan out from
  //    identity-core after CreateTenant. Both services need the row
  //    before the inserts in step 5 / 6 succeed (FK on tenant_id).
  await step("wait for tenant projection in box-office.tenants", async () => {
    await waitFor(
      async () =>
        withOwner("box_office", async (c) => {
          const r = await c.query("SELECT 1 FROM tenants WHERE id = $1", [TENANT_ID]);
          return r.rows.length === 1;
        }),
      "box_office.tenants has Acme",
    );
  });
  await step("wait for tenant projection in fulfillment_core.tenants", async () => {
    await waitFor(
      async () =>
        withOwner("fulfillment_core", async (c) => {
          const r = await c.query("SELECT 1 FROM tenants WHERE id = $1", [TENANT_ID]);
          return r.rows.length === 1;
        }),
      "fulfillment_core.tenants has Acme",
    );
  });

  // 3. InviteStaff alice (admin/owner), bob (agent), carol (viewer).
  await step("invite + reset alice@acme.test (owner)", async () => {
    await inviteAndReset(TENANT_ID, ALICE_EMAIL, "owner", "Alice Acme", STAFF_PASSWORD);
  });

  await step("invite + reset bob@acme.test (agent)", async () => {
    await inviteAndReset(TENANT_ID, BOB_EMAIL, "agent", "Bob Acme", STAFF_PASSWORD);
  });

  await step("invite + reset carol@acme.test (viewer)", async () => {
    await inviteAndReset(TENANT_ID, CAROL_EMAIL, "viewer", "Carol Acme", STAFF_PASSWORD);
  });

  // 3d. Buyer sign-up via identity-core public endpoint.
  await step("identity-core POST /v1/buyers (buyer@example.test)", async () => {
    await httpOk(`${IDENTITY_CORE_HTTP}/v1/buyers`, {
      method: "POST",
      body: { email: BUYER_EMAIL, password: BUYER_PW, display_name: "Test Buyer" },
      headers: { "idempotency-key": `seed:buyer:${BUYER_EMAIL}:1` },
    });
  });

  // 4. Box-office venue + sections via direct SQL. ON CONFLICT DO NOTHING
  //    keeps repeated runs no-op. The seed.sql shipped with the box-office
  //    migrations already inserts a (different) demo venue — these two
  //    rows live alongside it.
  await step("box-office venue + sections", async () => {
    await withOwner("box_office", async (c) => {
      await c.query(
        `INSERT INTO venues (id, slug, name, city, country, timezone)
         VALUES ($1, 'the-round-room', 'The Round Room', 'San Francisco', 'US', 'America/Los_Angeles')
         ON CONFLICT (id) DO NOTHING`,
        [VENUE_ID],
      );
      await c.query(
        `INSERT INTO sections (id, venue_id, name, kind, capacity)
         VALUES ($1, $2, 'Floor', 'reserved', '12'),
                ($3, $2, 'GA Pit', 'ga', '500')
         ON CONFLICT (id) DO NOTHING`,
        [SECTION_FLOOR_ID, VENUE_ID, SECTION_GA_ID],
      );
    });
  });

  // 5. Box-office event + tiers + tier_sections. Before restoring the
  //    canonical event rows, clear any prior seeded-event order state so
  //    reruns don't replay stale idempotency responses or retain issued
  //    orders against the demo inventory.
  await step("box-office event + tiers + tier-sections", async () => {
    await withOwner("box_office", async (c) => {
      // Belt-and-braces tenant projection: if the sync chain hasn't yet
      // landed the row by the time we ran step 2's wait, this guarantees
      // a row exists for the events FK.
      await c.query(
        `INSERT INTO tenants (id, name, status, version)
         VALUES ($1, 'Acme Tickets', 'active', 1)
         ON CONFLICT (id) DO NOTHING`,
        [TENANT_ID],
      );
      await c.query(
        `DELETE FROM payment_webhook_inbox
          WHERE payment_intent_id IN (
            SELECT payment_intent_id
              FROM orders
             WHERE event_id = $1
               AND payment_intent_id IS NOT NULL
          )`,
        [EVENT_ID],
      );
      await c.query(
        `DELETE FROM orders WHERE event_id = $1`,
        [EVENT_ID],
      );
      await c.query(
        `DELETE FROM idempotency_keys
          WHERE tenant_id = $1
            AND scope = 'http:POST /orders'
            AND key LIKE 'e2e:%'`,
        [TENANT_ID],
      );
      await c.query(
        `INSERT INTO events (id, tenant_id, venue_id, slug, name, status, starts_at, ends_at, currency)
         VALUES ($1, $2, $3, 'spring-showcase', 'Spring Showcase', 'on_sale',
                 now() + interval '30 days', now() + interval '30 days 3 hours', 'USD')
         ON CONFLICT (id) DO UPDATE
           SET tenant_id = EXCLUDED.tenant_id,
               venue_id = EXCLUDED.venue_id,
               slug = EXCLUDED.slug,
               name = EXCLUDED.name,
               status = EXCLUDED.status,
               starts_at = EXCLUDED.starts_at,
               ends_at = EXCLUDED.ends_at,
               currency = EXCLUDED.currency`,
        [EVENT_ID, TENANT_ID, VENUE_ID],
      );
      await c.query(
        `INSERT INTO event_tiers (id, tenant_id, event_id, name, kind, price_cents, ga_capacity, sort_order)
         VALUES
           ($1, $2, $3, 'Front Reserved', 'reserved', 7500, NULL, 0),
           ($4, $2, $3, 'GA Floor',       'ga',       3500, 100,  1)
         ON CONFLICT (id) DO UPDATE
           SET tenant_id = EXCLUDED.tenant_id,
               event_id = EXCLUDED.event_id,
               name = EXCLUDED.name,
               kind = EXCLUDED.kind,
               price_cents = EXCLUDED.price_cents,
               ga_capacity = EXCLUDED.ga_capacity,
               sort_order = EXCLUDED.sort_order`,
        [TIER_RESERVED_ID, TENANT_ID, EVENT_ID, TIER_GA_ID],
      );
      await c.query(
        `INSERT INTO event_tier_sections (tenant_id, event_id, tier_id, section_id)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT DO NOTHING`,
        [TENANT_ID, EVENT_ID, TIER_RESERVED_ID, SECTION_FLOOR_ID],
      );
    });
  });

  // 6. Fulfillment-core inventory: same event/tier ids so the box-office
  //    saga's gRPC calls into fulfillment land on rows that exist. Reset
  //    prior seeded-event holds/tickets and seat state first so reruns
  //    get a fresh reserved/GA inventory snapshot.
  await step("fulfillment-core event_inventory + tier_inventory + 12 reserved seats", async () => {
    await withOwner("fulfillment_core", async (c) => {
      await c.query(
        `INSERT INTO tenants (id, name, status, version)
         VALUES ($1, 'Acme Tickets', 'active', 1)
         ON CONFLICT (id) DO NOTHING`,
        [TENANT_ID],
      );
      await c.query(
        `DELETE FROM ticket_redemptions
          WHERE ticket_id IN (
            SELECT id FROM tickets WHERE event_id = $1
          )`,
        [EVENT_ID],
      );
      await c.query(
        `DELETE FROM tickets WHERE event_id = $1`,
        [EVENT_ID],
      );
      await c.query(
        `DELETE FROM hold_items
          WHERE hold_id IN (
            SELECT id FROM holds WHERE event_id = $1
          )`,
        [EVENT_ID],
      );
      await c.query(
        `DELETE FROM holds WHERE event_id = $1`,
        [EVENT_ID],
      );
      await c.query(
        `INSERT INTO event_inventory (id, tenant_id, venue_id, status, starts_at, ends_at, version)
         VALUES ($1, $2, $3, 'open',
                 now() + interval '30 days', now() + interval '30 days 3 hours', 1)
         ON CONFLICT (id) DO UPDATE
           SET tenant_id = EXCLUDED.tenant_id,
               venue_id = EXCLUDED.venue_id,
               status = EXCLUDED.status,
               starts_at = EXCLUDED.starts_at,
               ends_at = EXCLUDED.ends_at,
               version = EXCLUDED.version`,
        [EVENT_ID, TENANT_ID, VENUE_ID],
      );
      await c.query(
        `INSERT INTO event_tier_inventory (id, tenant_id, event_id, tier_id, name, kind, ga_capacity, ga_held, ga_issued)
         VALUES
           ($1, $2, $3, $4, 'Front Reserved', 'reserved', NULL, 0, 0),
           ($5, $2, $3, $6, 'GA Floor',       'ga',       100,  0, 0)
         ON CONFLICT (id) DO UPDATE
           SET tenant_id = EXCLUDED.tenant_id,
               event_id = EXCLUDED.event_id,
               tier_id = EXCLUDED.tier_id,
               name = EXCLUDED.name,
               kind = EXCLUDED.kind,
               ga_capacity = EXCLUDED.ga_capacity,
               ga_held = EXCLUDED.ga_held,
               ga_issued = EXCLUDED.ga_issued`,
        [
          // Reuse the box-office tier UUIDs verbatim so cross-service joins work.
          TIER_RESERVED_ID, TENANT_ID, EVENT_ID, TIER_RESERVED_ID,
          TIER_GA_ID, TIER_GA_ID,
        ],
      );
      await c.query(
        `UPDATE event_seats
            SET status = 'available',
                hold_id = NULL,
                ticket_id = NULL,
                updated_at = now()
          WHERE event_id = $1`,
        [EVENT_ID],
      );
      // 12 reserved seats — Floor A1..A12. Deterministic UUIDs derived
      // from the seat label so re-runs are no-ops via the unique
      // (event_id, section_id, seat_label) index.
      const seatRows: Array<[string, string]> = [];
      for (let i = 1; i <= 12; i++) {
        const label = `A${i}`;
        // 77777777-7777-7777-7777-77777777xxxx where xxxx = i zero-padded.
        const idSuffix = i.toString().padStart(4, "0");
        const id = `77777777-7777-7777-7777-77777777${idSuffix}`;
        seatRows.push([id, label]);
      }
      const values = seatRows
        .map(
          (_, i) =>
            `($${i * 2 + 1}, $${seatRows.length * 2 + 1}, $${seatRows.length * 2 + 2}, $${seatRows.length * 2 + 3}, $${i * 2 + 2}, $${seatRows.length * 2 + 4}, 'available')`,
        )
        .join(", ");
      const params: unknown[] = [];
      for (const [id, label] of seatRows) params.push(id, label);
      params.push(TENANT_ID, EVENT_ID, SECTION_FLOOR_ID, TIER_RESERVED_ID);
      await c.query(
        `INSERT INTO event_seats (id, tenant_id, event_id, section_id, seat_label, tier_id, status)
         VALUES ${values}
         ON CONFLICT (event_id, section_id, seat_label) DO NOTHING`,
        params,
      );
    });
  });

  console.log("[seed] done — tenant:", TENANT_ID, "event:", EVENT_ID);
}

main().catch((err) => {
  console.error("[seed] FATAL", err);
  process.exit(1);
});
