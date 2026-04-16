#!/usr/bin/env bun
/*
 * scripts/seed-detail.ts
 *
 * Richly-populated exploration fixture. Layered ON TOP of seed-dev.ts
 * (run it first — `make seed-detail` enforces this via a Makefile dep)
 * so the Acme/Spring Showcase fixture that the e2e suite depends on
 * stays intact.
 *
 * What we seed, on top of the base fixture:
 *   - 3 tenants       (Nightshade Records, Harbor Theatre, Giggle Lounge)
 *   - 5 staff users   (owner+agent per tenant, varying)
 *   - 10 buyers       (fan1..fan10@example.test, password buyer-pw)
 *   - 3 venues        (one per tenant)
 *   - 10 events       (mix of GA-only, reserved, and mixed)
 *   - ~60 event_seats for the reserved tiers
 *   - 30 orders       with mixed statuses: 20 issued, 4 refunded,
 *                     3 payment_failed, 3 awaiting_payment
 *   - ~40 tickets     (one per issued/refunded seat or GA unit)
 *
 * Caveats — read before using downstream:
 *   - qr_payload is a placeholder string, NOT a signed JWT. These
 *     tickets will NOT validate against scanner-ingest. Fine for
 *     browsing the populated DB; not fine for e2e redemption flows.
 *   - payment_intent_id is an opaque 'pi_seed_*' string that DOES have
 *     a matching row in payment_gateway (status requires_payment_method,
 *     so the poller sees a pending intent and leaves the order alone).
 *     A saga replay still won't confirm/fail cleanly without driving
 *     the hosted page, but the poller no longer spams 404s.
 *   - Re-running this script DELETES all rows scoped to the three
 *     detail-seed tenants (orders, tickets, holds, events, tiers,
 *     seats) and re-inserts. Tenants/venues/buyers/users survive
 *     across re-runs (inserted with ON CONFLICT DO NOTHING).
 *
 * Sequence:
 *   1. Create the 3 tenants via identity-core POST /v1/tenants.
 *   2. Wait for tenant projection to land in box-office + fulfillment.
 *   3. Invite staff per tenant + password reset (same flow as seed-dev).
 *   4. Create 10 buyers via public POST /v1/buyers.
 *   5. Wait for buyer projections to land in box-office + fulfillment.
 *   6. Reset prior detail-seed state (DELETE scoped by tenant ids).
 *   7. Insert venues + sections + events + tiers + tier_sections in
 *      box-office (direct SQL, nucleus_owner).
 *   8. Insert event_inventory + event_tier_inventory + event_seats in
 *      fulfillment-core.
 *   9. Insert orders + order_items in box-office; for issued/refunded
 *      orders also insert holds + hold_items + tickets in fulfillment
 *      and update event_seats / ga counters.
 */

import { createHash } from "node:crypto";
import pg from "pg";
const { Client } = pg;

// ----- target endpoints (match seed-dev.ts) -----
const IDENTITY_CORE_HTTP = process.env.SEED_IDENTITY_CORE_HTTP ?? "http://localhost:3003";
const AUTH_GATEWAY_HTTP  = process.env.SEED_AUTH_GATEWAY_HTTP  ?? "http://localhost:3000";
const PG_HOST = process.env.SEED_PG_HOST ?? "localhost";
const PG_PORT = Number(process.env.SEED_PG_PORT ?? 55432);
const PG_OWNER_USER = "nucleus_owner";
const PG_OWNER_PASSWORD = process.env.NUCLEUS_OWNER_PASSWORD ?? "nucleus_owner_dev";
const ADMIN_BEARER = process.env.SEED_ADMIN_BEARER ?? "dev-admin-bearer-stub";

const STAFF_PASSWORD = "staff-pw";
const BUYER_PW = "buyer-pw";

// Demo account seeded by payment-gateway's phase-005 bootstrap (see
// services/payment-gateway/src/db/setup/seed.ts). All box-office tenants
// share it in dev; payment-gateway is vendor-boundary and knows nothing
// about Nucleus tenants.
const PG_DEMO_ACCOUNT_ID = "00000000-0000-0000-0000-000000000001";

// ----- deterministic UUID helper -----
// Produces a valid-looking UUID from (kind, idx). `kind` must be a
// 2-char hex string so the result is valid hex throughout. We don't
// need UUID v4 randomness — just uniqueness + idempotence across re-runs.
function uid(kind: string, idx: number): string {
  if (!/^[0-9a-f]{2}$/.test(kind)) {
    throw new Error(`uid kind must be 2 hex chars, got "${kind}"`);
  }
  const k = kind;
  // UUID layout is 8-4-4-4-12 hex chars. `k` is 2 hex chars.
  const s1 = k.repeat(4);                     // 8 chars: kkkkkkkk
  const s2 = k.repeat(2);                     // 4 chars: kkkk
  const s3 = `4${k}${k[0]}`;                  // 4 chars: 4 + 2 + 1
  const s4 = `8${k}${k[0]}`;                  // 4 chars: 8 + 2 + 1
  const idxHex = idx.toString(16).padStart(8, "0");
  const s5 = `${k.repeat(2)}${idxHex}`;       // 12 chars: 4 + 8
  return `${s1}-${s2}-${s3}-${s4}-${s5}`;
}

// Namespaces (the 2-char hex prefix per kind).
const NS = {
  tenant: "aa",
  venue:  "bb",
  section: "cc",
  event: "dd",
  tier:  "ee",
  tierSection: "fa",
  seat:  "ff",
  buyer: "ba",
  order: "cd",
  orderItem: "ce",
  hold:  "ab",
  holdItem: "bc",
  ticket: "de",
} as const;

// ----- fixture definitions -----

interface TenantDef {
  idx: number;
  id: string;
  slug: string;
  name: string;
}
const TENANTS: TenantDef[] = [
  { idx: 0, id: uid(NS.tenant, 1), slug: "nightshade-records", name: "Nightshade Records" },
  { idx: 1, id: uid(NS.tenant, 2), slug: "harbor-theatre",     name: "Harbor Theatre"     },
  { idx: 2, id: uid(NS.tenant, 3), slug: "giggle-lounge",      name: "Giggle Lounge"      },
];

interface StaffDef {
  tenantIdx: number;
  email: string;
  role: "owner" | "agent" | "viewer";
  display: string;
}
const STAFF: StaffDef[] = [
  { tenantIdx: 0, email: "owner@nightshade.test", role: "owner", display: "Riley Nightshade" },
  { tenantIdx: 0, email: "agent@nightshade.test", role: "agent", display: "Sam Scout"        },
  { tenantIdx: 1, email: "owner@harbor.test",     role: "owner", display: "Harper Cole"      },
  { tenantIdx: 1, email: "agent@harbor.test",     role: "agent", display: "Morgan Vale"      },
  { tenantIdx: 2, email: "owner@giggle.test",     role: "owner", display: "Casey Quinn"      },
];

interface BuyerDef {
  idx: number;
  id: string;
  email: string;
  display: string;
}
const BUYER_NAMES = [
  "Maya Chen", "Jordan Patel", "Alex Rivera", "Taylor Kim", "Sam Nguyen",
  "Jamie Okafor", "Robin Garcia", "Drew Park", "Elliot Singh", "Reese Martin",
];
const BUYERS: BuyerDef[] = BUYER_NAMES.map((display, i) => ({
  idx: i,
  id: uid(NS.buyer, i + 1),
  email: `fan${i + 1}@example.test`,
  display,
}));

interface VenueDef {
  tenantIdx: number;
  id: string;
  slug: string;
  name: string;
  city: string;
  country: string;
  tz: string;
}
const VENUES: VenueDef[] = [
  { tenantIdx: 0, id: uid(NS.venue, 1), slug: "the-basement",       name: "The Basement",        city: "Brooklyn", country: "US", tz: "America/New_York" },
  { tenantIdx: 1, id: uid(NS.venue, 2), slug: "harbor-main-stage",  name: "Harbor Main Stage",   city: "Boston",   country: "US", tz: "America/New_York" },
  { tenantIdx: 2, id: uid(NS.venue, 3), slug: "giggle-lounge-club", name: "Giggle Lounge Club",  city: "Chicago",  country: "US", tz: "America/Chicago"  },
];

interface SectionDef {
  idx: number;
  id: string;
  venueIdx: number;
  name: string;
  kind: "reserved" | "ga";
  capacity: number;
}
const SECTIONS: SectionDef[] = [
  // Nightshade: 1 GA section
  { idx: 0, id: uid(NS.section, 1), venueIdx: 0, name: "General Admission", kind: "ga",       capacity: 300 },
  // Harbor: 2 reserved sections
  { idx: 1, id: uid(NS.section, 2), venueIdx: 1, name: "Orchestra",         kind: "reserved", capacity: 40  },
  { idx: 2, id: uid(NS.section, 3), venueIdx: 1, name: "Mezzanine",         kind: "reserved", capacity: 20  },
  // Giggle: 1 reserved + 1 GA
  { idx: 3, id: uid(NS.section, 4), venueIdx: 2, name: "Tables",            kind: "reserved", capacity: 30  },
  { idx: 4, id: uid(NS.section, 5), venueIdx: 2, name: "Standing Room",     kind: "ga",       capacity: 50  },
];

interface TierDef {
  idxGlobal: number;       // unique across all events
  id: string;
  name: string;
  kind: "reserved" | "ga";
  priceCents: number;
  // For reserved tiers: which SECTIONS.idx values map into this tier.
  sectionIdxs: number[];
  // For GA tiers:
  gaCapacity: number | null;
}
interface EventDef {
  idx: number;
  id: string;
  tenantIdx: number;
  venueIdx: number;
  slug: string;
  name: string;
  status: "draft" | "on_sale" | "sold_out" | "completed";
  // Offset in days from now (negative = past, positive = future).
  startsOffsetDays: number;
  durationHours: number;
  tiers: TierDef[];
}

// Global tier index counter so every tier across events has a stable
// deterministic UUID.
let nextTierIdx = 1;
function tier(name: string, kind: "reserved" | "ga", priceCents: number, opts: { sectionIdxs?: number[]; gaCapacity?: number } = {}): TierDef {
  const idxGlobal = nextTierIdx++;
  return {
    idxGlobal,
    id: uid(NS.tier, idxGlobal),
    name,
    kind,
    priceCents,
    sectionIdxs: opts.sectionIdxs ?? [],
    gaCapacity: opts.gaCapacity ?? null,
  };
}

const EVENTS: EventDef[] = [
  // ----- Nightshade (GA-only shows) -----
  {
    idx: 1, id: uid(NS.event, 1), tenantIdx: 0, venueIdx: 0,
    slug: "deadsun-live", name: "DEADSUN Live at The Basement",
    status: "completed", startsOffsetDays: -30, durationHours: 3,
    tiers: [tier("General Admission", "ga", 2500, { gaCapacity: 300 })],
  },
  {
    idx: 2, id: uid(NS.event, 2), tenantIdx: 0, venueIdx: 0,
    slug: "lantern-parade", name: "Lantern Parade Tour Stop",
    status: "on_sale", startsOffsetDays: 14, durationHours: 3,
    tiers: [tier("General Admission", "ga", 3000, { gaCapacity: 300 })],
  },
  {
    idx: 3, id: uid(NS.event, 3), tenantIdx: 0, venueIdx: 0,
    slug: "moonsail-residency", name: "Moonsail Residency — Night 1",
    status: "on_sale", startsOffsetDays: 45, durationHours: 3,
    tiers: [
      tier("General Admission", "ga", 3500, { gaCapacity: 250 }),
      tier("Early Bird",        "ga", 2500, { gaCapacity: 50  }),
    ],
  },
  {
    idx: 4, id: uid(NS.event, 4), tenantIdx: 0, venueIdx: 0,
    slug: "hollow-city-album-release", name: "Hollow City — Album Release Show",
    status: "draft", startsOffsetDays: 90, durationHours: 3,
    tiers: [tier("General Admission", "ga", 4000, { gaCapacity: 300 })],
  },
  // ----- Harbor (reserved-only, formal theatre) -----
  {
    idx: 5, id: uid(NS.event, 5), tenantIdx: 1, venueIdx: 1,
    slug: "evening-with-strings", name: "An Evening with Strings",
    status: "on_sale", startsOffsetDays: 21, durationHours: 2,
    tiers: [
      tier("Orchestra", "reserved", 8500, { sectionIdxs: [1] }),
      tier("Mezzanine", "reserved", 5500, { sectionIdxs: [2] }),
    ],
  },
  {
    idx: 6, id: uid(NS.event, 6), tenantIdx: 1, venueIdx: 1,
    slug: "shakespeare-in-harbor", name: "Shakespeare in Harbor: Twelfth Night",
    status: "sold_out", startsOffsetDays: 7, durationHours: 3,
    tiers: [
      tier("Orchestra", "reserved", 9500, { sectionIdxs: [1] }),
      tier("Mezzanine", "reserved", 6500, { sectionIdxs: [2] }),
    ],
  },
  {
    idx: 7, id: uid(NS.event, 7), tenantIdx: 1, venueIdx: 1,
    slug: "harbor-holiday-gala", name: "Harbor Holiday Gala",
    status: "draft", startsOffsetDays: 120, durationHours: 3,
    tiers: [
      tier("Orchestra", "reserved", 12000, { sectionIdxs: [1] }),
      tier("Mezzanine", "reserved",  7500, { sectionIdxs: [2] }),
    ],
  },
  // ----- Giggle (mixed reserved + GA) -----
  {
    idx: 8, id: uid(NS.event, 8), tenantIdx: 2, venueIdx: 2,
    slug: "friday-headliner-jan",
    name: "Friday Headliner — January Edition",
    status: "completed", startsOffsetDays: -60, durationHours: 2,
    tiers: [
      tier("Reserved Table", "reserved", 4500, { sectionIdxs: [3] }),
      tier("Standing Room",  "ga",       2500, { gaCapacity: 50 }),
    ],
  },
  {
    idx: 9, id: uid(NS.event, 9), tenantIdx: 2, venueIdx: 2,
    slug: "open-mic-thursdays",
    name: "Open Mic Thursdays",
    status: "on_sale", startsOffsetDays: 4, durationHours: 2,
    tiers: [
      tier("Reserved Table", "reserved", 2000, { sectionIdxs: [3] }),
      tier("Standing Room",  "ga",       1000, { gaCapacity: 50 }),
    ],
  },
  {
    idx: 10, id: uid(NS.event, 10), tenantIdx: 2, venueIdx: 2,
    slug: "headliner-showcase-spring",
    name: "Headliner Showcase — Spring",
    status: "on_sale", startsOffsetDays: 30, durationHours: 2,
    tiers: [
      tier("Reserved Table", "reserved", 5500, { sectionIdxs: [3] }),
      tier("Standing Room",  "ga",       3000, { gaCapacity: 50 }),
    ],
  },
];

// Orders: declarative. `tier` is the index within event.tiers.
// Reserved tier orders take `quantity` seats from the first section
// in that tier, consumed in insertion order (cursor per tier).
interface OrderDef {
  idx: number;             // for deterministic UUID
  status: "issued" | "refunded" | "payment_failed" | "awaiting_payment";
  eventIdx: number;        // index into EVENTS (1-based matches .idx)
  tierIdxInEvent: number;  // 0-based index into event.tiers
  buyerIdx: number;        // 0-based index into BUYERS
  quantity: number;
}
const ORDERS: OrderDef[] = [
  // ========= ISSUED (20) =========
  // Nightshade: DEADSUN Live (completed) — 4 orders, 1 tier (GA)
  { idx: 1,  status: "issued", eventIdx: 1, tierIdxInEvent: 0, buyerIdx: 0, quantity: 2 },
  { idx: 2,  status: "issued", eventIdx: 1, tierIdxInEvent: 0, buyerIdx: 1, quantity: 1 },
  { idx: 3,  status: "issued", eventIdx: 1, tierIdxInEvent: 0, buyerIdx: 2, quantity: 4 },
  { idx: 4,  status: "issued", eventIdx: 1, tierIdxInEvent: 0, buyerIdx: 3, quantity: 2 },
  // Nightshade: Lantern Parade (on_sale) — 2 orders
  { idx: 5,  status: "issued", eventIdx: 2, tierIdxInEvent: 0, buyerIdx: 4, quantity: 1 },
  { idx: 6,  status: "issued", eventIdx: 2, tierIdxInEvent: 0, buyerIdx: 5, quantity: 2 },
  // Nightshade: Moonsail (on_sale, 2 tiers) — 2 orders
  { idx: 7,  status: "issued", eventIdx: 3, tierIdxInEvent: 0, buyerIdx: 6, quantity: 2 },
  { idx: 8,  status: "issued", eventIdx: 3, tierIdxInEvent: 1, buyerIdx: 7, quantity: 1 },
  // Harbor: Evening with Strings (on_sale) — 3 orders
  { idx: 9,  status: "issued", eventIdx: 5, tierIdxInEvent: 0, buyerIdx: 0, quantity: 2 }, // Orchestra
  { idx: 10, status: "issued", eventIdx: 5, tierIdxInEvent: 1, buyerIdx: 1, quantity: 1 }, // Mezzanine
  { idx: 11, status: "issued", eventIdx: 5, tierIdxInEvent: 0, buyerIdx: 8, quantity: 4 }, // Orchestra
  // Harbor: Shakespeare (sold_out) — 3 orders (fill Mezzanine fully, near-fill Orchestra)
  { idx: 12, status: "issued", eventIdx: 6, tierIdxInEvent: 0, buyerIdx: 2, quantity: 6 }, // Orchestra
  { idx: 13, status: "issued", eventIdx: 6, tierIdxInEvent: 1, buyerIdx: 3, quantity: 4 }, // Mezzanine
  { idx: 14, status: "issued", eventIdx: 6, tierIdxInEvent: 1, buyerIdx: 9, quantity: 8 }, // Mezzanine
  // Giggle: Friday Headliner Jan (completed) — 3 orders
  { idx: 15, status: "issued", eventIdx: 8, tierIdxInEvent: 0, buyerIdx: 4, quantity: 2 }, // Reserved Table
  { idx: 16, status: "issued", eventIdx: 8, tierIdxInEvent: 1, buyerIdx: 5, quantity: 3 }, // Standing Room (GA)
  { idx: 17, status: "issued", eventIdx: 8, tierIdxInEvent: 0, buyerIdx: 6, quantity: 4 }, // Reserved Table
  // Giggle: Headliner Showcase Spring — 3 orders
  { idx: 18, status: "issued", eventIdx: 10, tierIdxInEvent: 0, buyerIdx: 7, quantity: 2 }, // Reserved Table
  { idx: 19, status: "issued", eventIdx: 10, tierIdxInEvent: 1, buyerIdx: 8, quantity: 2 }, // Standing Room
  { idx: 20, status: "issued", eventIdx: 10, tierIdxInEvent: 0, buyerIdx: 9, quantity: 4 }, // Reserved Table

  // ========= REFUNDED (4) =========
  { idx: 21, status: "refunded", eventIdx: 2,  tierIdxInEvent: 0, buyerIdx: 0, quantity: 1 }, // Lantern Parade GA
  { idx: 22, status: "refunded", eventIdx: 5,  tierIdxInEvent: 1, buyerIdx: 2, quantity: 2 }, // Harbor Mezzanine
  { idx: 23, status: "refunded", eventIdx: 8,  tierIdxInEvent: 1, buyerIdx: 4, quantity: 2 }, // Giggle GA
  { idx: 24, status: "refunded", eventIdx: 10, tierIdxInEvent: 0, buyerIdx: 6, quantity: 1 }, // Giggle Reserved

  // ========= PAYMENT_FAILED (3) — no tickets, no holds =========
  { idx: 25, status: "payment_failed", eventIdx: 3,  tierIdxInEvent: 0, buyerIdx: 1, quantity: 2 }, // Moonsail
  { idx: 26, status: "payment_failed", eventIdx: 5,  tierIdxInEvent: 0, buyerIdx: 3, quantity: 1 }, // Harbor Orchestra
  { idx: 27, status: "payment_failed", eventIdx: 9,  tierIdxInEvent: 1, buyerIdx: 5, quantity: 3 }, // Giggle GA

  // ========= AWAITING_PAYMENT (3) — active holds, no tickets =========
  { idx: 28, status: "awaiting_payment", eventIdx: 2,  tierIdxInEvent: 0, buyerIdx: 7, quantity: 2 }, // Lantern Parade
  { idx: 29, status: "awaiting_payment", eventIdx: 5,  tierIdxInEvent: 0, buyerIdx: 8, quantity: 1 }, // Harbor Orchestra
  { idx: 30, status: "awaiting_payment", eventIdx: 10, tierIdxInEvent: 1, buyerIdx: 9, quantity: 4 }, // Giggle GA
];

// ----- shared helpers (duplicated from seed-dev.ts to keep that file untouched) -----

interface InviteStaffResponse {
  userId: string;
  tempPassword: string;
  replayed: boolean;
}

async function step(name: string, fn: () => Promise<unknown>): Promise<void> {
  process.stdout.write(`[seed-detail] ${name}... `);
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

async function withOwner<T>(database: string, fn: (c: pg.Client) => Promise<T>): Promise<T> {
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
    `[seed-detail] gave up waiting for: ${description}` +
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
      headers: { "idempotency-key": `seed-detail:invite:${email}:1` },
    },
  );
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

// ----- main -----

async function main(): Promise<void> {
  console.log("[seed-detail] identity-core:", IDENTITY_CORE_HTTP);
  console.log("[seed-detail] auth-gateway: ", AUTH_GATEWAY_HTTP);
  console.log(`[seed-detail] postgres:     ${PG_HOST}:${PG_PORT}`);

  const tenantIds = TENANTS.map((t) => t.id);
  const buyerIds = BUYERS.map((b) => b.id);

  // 1. Create tenants.
  for (const t of TENANTS) {
    await step(`identity-core POST /v1/tenants (${t.name})`, async () => {
      await httpOk(`${IDENTITY_CORE_HTTP}/v1/tenants`, {
        method: "POST",
        bearer: ADMIN_BEARER,
        body: { tenantId: t.id, name: t.name, slug: t.slug },
        headers: { "idempotency-key": `seed-detail:tenant:${t.id}:1` },
      });
    });
  }

  // 2. Wait for tenant projections.
  await step("wait for tenant projections in box-office + fulfillment", async () => {
    for (const db of ["box_office", "fulfillment_core"]) {
      await waitFor(
        async () =>
          withOwner(db, async (c) => {
            const r = await c.query(
              "SELECT count(*)::int AS n FROM tenants WHERE id = ANY($1)",
              [tenantIds],
            );
            return r.rows[0].n === tenantIds.length;
          }),
        `${db}.tenants has all ${tenantIds.length} detail tenants`,
      );
    }
  });

  // 3. Invite staff + reset passwords.
  for (const s of STAFF) {
    const tenant = TENANTS[s.tenantIdx];
    await step(`invite + reset ${s.email} (${s.role} on ${tenant.slug})`, async () => {
      await inviteAndReset(tenant.id, s.email, s.role, s.display, STAFF_PASSWORD);
    });
  }

  // 4. Create buyers.
  for (const b of BUYERS) {
    await step(`identity-core POST /v1/buyers (${b.email})`, async () => {
      await httpOk(`${IDENTITY_CORE_HTTP}/v1/buyers`, {
        method: "POST",
        body: { email: b.email, password: BUYER_PW, display_name: b.display },
        headers: { "idempotency-key": `seed-detail:buyer:${b.email}:1` },
      });
    });
  }

  // 5. Wait for buyer projections in box-office + fulfillment (FK target for orders/tickets).
  await step("wait for buyer projections in box-office + fulfillment", async () => {
    for (const db of ["box_office", "fulfillment_core"]) {
      await waitFor(
        async () =>
          withOwner(db, async (c) => {
            const r = await c.query(
              "SELECT count(*)::int AS n FROM buyers WHERE email = ANY($1)",
              [BUYERS.map((b) => b.email)],
            );
            return r.rows[0].n === BUYERS.length;
          }),
        `${db}.buyers has all ${BUYERS.length} detail buyers`,
      );
    }
  });

  // 6. Capture identity-core's assigned buyer IDs (identity-core generates
  //    its own UUIDs in POST /v1/buyers — ours are synced via projection).
  //    We replace BUYERS[i].id with the actual synced id so subsequent
  //    INSERTs (orders.buyer_id FK, tickets.buyer_id FK) reference real rows.
  const buyerEmailToId: Record<string, string> = {};
  await step("resolve buyer ids from box_office.buyers", async () => {
    await withOwner("box_office", async (c) => {
      const r = await c.query(
        "SELECT id, email FROM buyers WHERE email = ANY($1)",
        [BUYERS.map((b) => b.email)],
      );
      for (const row of r.rows) {
        buyerEmailToId[row.email] = row.id;
      }
    });
  });
  for (const b of BUYERS) {
    const resolved = buyerEmailToId[b.email];
    if (!resolved) throw new Error(`no synced buyer row for ${b.email}`);
    b.id = resolved;
  }

  // 7. Reset any prior detail-seed state in box-office (orders first, then events).
  await step("box-office: clear prior detail-seed state", async () => {
    await withOwner("box_office", async (c) => {
      // Order matters: order_items -> orders -> event_tier_sections -> event_tiers -> events.
      // payment_webhook_inbox rows tied to our seeded payment_intent_ids are
      // scrubbed first via the payment_intent_id LIKE pattern.
      await c.query(
        `DELETE FROM payment_webhook_inbox
          WHERE payment_intent_id LIKE 'pi_seed_detail_%'`,
      );
      await c.query(`DELETE FROM order_items WHERE tenant_id = ANY($1)`, [tenantIds]);
      await c.query(`DELETE FROM orders WHERE tenant_id = ANY($1)`, [tenantIds]);
      await c.query(`DELETE FROM event_tier_sections WHERE tenant_id = ANY($1)`, [tenantIds]);
      await c.query(`DELETE FROM event_tiers WHERE tenant_id = ANY($1)`, [tenantIds]);
      await c.query(`DELETE FROM events WHERE tenant_id = ANY($1)`, [tenantIds]);
    });
  });

  // 7b. Reset payment-gateway seeded intents for this run. Match by
  // public_id prefix so we don't touch non-seed rows (e.g. anything a
  // real e2e flow created against the demo account).
  await step("payment-gateway: clear prior detail-seed state", async () => {
    await withOwner("payment_gateway", async (c) => {
      await c.query(
        `DELETE FROM payment_intents WHERE public_id LIKE 'pi_seed_detail_%'`,
      );
    });
  });

  // 8. Reset fulfillment detail-seed state.
  await step("fulfillment-core: clear prior detail-seed state", async () => {
    await withOwner("fulfillment_core", async (c) => {
      await c.query(
        `DELETE FROM ticket_redemptions
          WHERE ticket_id IN (SELECT id FROM tickets WHERE tenant_id = ANY($1))`,
        [tenantIds],
      );
      await c.query(`DELETE FROM tickets WHERE tenant_id = ANY($1)`, [tenantIds]);
      await c.query(`DELETE FROM hold_items WHERE tenant_id = ANY($1)`, [tenantIds]);
      await c.query(`DELETE FROM holds WHERE tenant_id = ANY($1)`, [tenantIds]);
      await c.query(`DELETE FROM event_seats WHERE tenant_id = ANY($1)`, [tenantIds]);
      await c.query(`DELETE FROM event_tier_inventory WHERE tenant_id = ANY($1)`, [tenantIds]);
      await c.query(`DELETE FROM event_inventory WHERE tenant_id = ANY($1)`, [tenantIds]);
    });
  });

  // 9. Venues + sections (platform venues with tenant_id NULL — same pattern as seed-dev.ts).
  await step("box-office: insert venues + sections", async () => {
    await withOwner("box_office", async (c) => {
      for (const v of VENUES) {
        await c.query(
          `INSERT INTO venues (id, slug, name, city, country, timezone)
           VALUES ($1, $2, $3, $4, $5, $6)
           ON CONFLICT (id) DO NOTHING`,
          [v.id, v.slug, v.name, v.city, v.country, v.tz],
        );
      }
      for (const s of SECTIONS) {
        const venue = VENUES[s.venueIdx];
        await c.query(
          `INSERT INTO sections (id, venue_id, name, kind, capacity)
           VALUES ($1, $2, $3, $4, $5)
           ON CONFLICT (id) DO NOTHING`,
          [s.id, venue.id, s.name, s.kind, s.capacity.toString()],
        );
      }
    });
  });

  // 10. Events + tiers + tier_sections (box-office) and matching event_inventory +
  //     event_tier_inventory + event_seats (fulfillment-core).
  // Pre-compute seat rows per (event, tier, section) for reserved tiers.
  interface SeatRow {
    id: string;
    eventId: string;
    tenantId: string;
    sectionId: string;
    tierId: string;
    label: string;
  }
  const ALL_SEATS: SeatRow[] = [];
  // Per-(event,tier) cursor & allocated seats cache, filled below.
  const seatsByEventTier = new Map<string, SeatRow[]>();
  let nextSeatIdx = 1;
  for (const e of EVENTS) {
    const tenant = TENANTS[e.tenantIdx];
    for (const t of e.tiers) {
      if (t.kind !== "reserved") continue;
      for (const secIdx of t.sectionIdxs) {
        const sec = SECTIONS[secIdx];
        if (!sec) throw new Error(`event ${e.slug} tier ${t.name}: unknown section idx ${secIdx}`);
        const tierSeats: SeatRow[] = [];
        for (let i = 1; i <= sec.capacity; i++) {
          const label = labelForSection(sec.name, i);
          const seat: SeatRow = {
            id: uid(NS.seat, nextSeatIdx++),
            eventId: e.id,
            tenantId: tenant.id,
            sectionId: sec.id,
            tierId: t.id,
            label,
          };
          tierSeats.push(seat);
          ALL_SEATS.push(seat);
        }
        const key = `${e.id}:${t.id}`;
        const existing = seatsByEventTier.get(key) ?? [];
        seatsByEventTier.set(key, [...existing, ...tierSeats]);
      }
    }
  }

  await step("box-office: insert events + tiers + tier_sections", async () => {
    await withOwner("box_office", async (c) => {
      for (const e of EVENTS) {
        const tenant = TENANTS[e.tenantIdx];
        const venue = VENUES[e.venueIdx];
        await c.query(
          `INSERT INTO events (id, tenant_id, venue_id, slug, name, status, starts_at, ends_at, currency)
           VALUES ($1, $2, $3, $4, $5, $6,
                   now() + ($7 || ' days')::interval,
                   now() + ($7 || ' days')::interval + ($8 || ' hours')::interval,
                   'USD')
           ON CONFLICT (id) DO UPDATE
             SET tenant_id = EXCLUDED.tenant_id,
                 venue_id = EXCLUDED.venue_id,
                 slug = EXCLUDED.slug,
                 name = EXCLUDED.name,
                 status = EXCLUDED.status,
                 starts_at = EXCLUDED.starts_at,
                 ends_at = EXCLUDED.ends_at`,
          [e.id, tenant.id, venue.id, e.slug, e.name, e.status, e.startsOffsetDays, e.durationHours],
        );
        for (const [i, t] of e.tiers.entries()) {
          await c.query(
            `INSERT INTO event_tiers (id, tenant_id, event_id, name, kind, price_cents, ga_capacity, sort_order)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
             ON CONFLICT (id) DO UPDATE
               SET tenant_id = EXCLUDED.tenant_id,
                   event_id = EXCLUDED.event_id,
                   name = EXCLUDED.name,
                   kind = EXCLUDED.kind,
                   price_cents = EXCLUDED.price_cents,
                   ga_capacity = EXCLUDED.ga_capacity,
                   sort_order = EXCLUDED.sort_order`,
            [t.id, tenant.id, e.id, t.name, t.kind, t.priceCents, t.gaCapacity, i],
          );
          // Reserved tiers: insert event_tier_sections mapping.
          for (const secIdx of t.sectionIdxs) {
            const sec = SECTIONS[secIdx];
            await c.query(
              `INSERT INTO event_tier_sections (tenant_id, event_id, tier_id, section_id)
               VALUES ($1, $2, $3, $4)
               ON CONFLICT DO NOTHING`,
              [tenant.id, e.id, t.id, sec.id],
            );
          }
        }
      }
    });
  });

  await step("fulfillment-core: insert event_inventory + tier_inventory + seats", async () => {
    await withOwner("fulfillment_core", async (c) => {
      for (const e of EVENTS) {
        const tenant = TENANTS[e.tenantIdx];
        const venue = VENUES[e.venueIdx];
        // event_inventory.status: 'open' unless the event is completed (then 'closed').
        const invStatus = e.status === "completed" ? "closed" : "open";
        await c.query(
          `INSERT INTO event_inventory (id, tenant_id, venue_id, status, starts_at, ends_at, version)
           VALUES ($1, $2, $3, $4,
                   now() + ($5 || ' days')::interval,
                   now() + ($5 || ' days')::interval + ($6 || ' hours')::interval,
                   1)
           ON CONFLICT (id) DO UPDATE
             SET tenant_id = EXCLUDED.tenant_id,
                 venue_id = EXCLUDED.venue_id,
                 status = EXCLUDED.status,
                 starts_at = EXCLUDED.starts_at,
                 ends_at = EXCLUDED.ends_at`,
          [e.id, tenant.id, venue.id, invStatus, e.startsOffsetDays, e.durationHours],
        );
        for (const t of e.tiers) {
          await c.query(
            `INSERT INTO event_tier_inventory (id, tenant_id, event_id, tier_id, name, kind, ga_capacity, ga_held, ga_issued)
             VALUES ($1, $2, $3, $1, $4, $5, $6, 0, 0)
             ON CONFLICT (id) DO UPDATE
               SET tenant_id = EXCLUDED.tenant_id,
                   event_id = EXCLUDED.event_id,
                   tier_id = EXCLUDED.tier_id,
                   name = EXCLUDED.name,
                   kind = EXCLUDED.kind,
                   ga_capacity = EXCLUDED.ga_capacity,
                   ga_held = 0,
                   ga_issued = 0`,
            [t.id, tenant.id, e.id, t.name, t.kind, t.gaCapacity],
          );
        }
      }
      // Seats — batch insert.
      if (ALL_SEATS.length > 0) {
        const values: string[] = [];
        const params: unknown[] = [];
        let p = 1;
        for (const s of ALL_SEATS) {
          values.push(`($${p++}, $${p++}, $${p++}, $${p++}, $${p++}, $${p++}, 'available')`);
          params.push(s.id, s.tenantId, s.eventId, s.sectionId, s.label, s.tierId);
        }
        await c.query(
          `INSERT INTO event_seats (id, tenant_id, event_id, section_id, seat_label, tier_id, status)
           VALUES ${values.join(", ")}
           ON CONFLICT (event_id, section_id, seat_label) DO NOTHING`,
          params,
        );
      }
    });
  });

  // 11. Orders + order_items + (for issued/refunded/awaiting) holds + tickets.
  // Per-(event,tier) cursor for seat allocation.
  const seatCursor = new Map<string, number>(); // key `${eventId}:${tierId}` -> next seat idx

  await step("insert orders + items + tickets + holds", async () => {
    for (const o of ORDERS) {
      const event = EVENTS.find((e) => e.idx === o.eventIdx);
      if (!event) throw new Error(`order ${o.idx}: unknown eventIdx ${o.eventIdx}`);
      const tenant = TENANTS[event.tenantIdx];
      const tierDef = event.tiers[o.tierIdxInEvent];
      if (!tierDef) throw new Error(`order ${o.idx}: unknown tierIdxInEvent ${o.tierIdxInEvent} for event ${event.slug}`);
      const buyer = BUYERS[o.buyerIdx];

      const orderId = uid(NS.order, o.idx);
      const orderItemId = uid(NS.orderItem, o.idx);
      const unitPrice = tierDef.priceCents;
      const lineTotal = unitPrice * o.quantity;
      const feeCents = Math.round(lineTotal * 0.05);    // flat 5% fee for illustration
      const subtotal = lineTotal;
      const total = subtotal + feeCents;

      // Seat allocation (reserved only).
      let allocatedSeats: SeatRow[] = [];
      if (tierDef.kind === "reserved") {
        const key = `${event.id}:${tierDef.id}`;
        const available = seatsByEventTier.get(key) ?? [];
        const cursor = seatCursor.get(key) ?? 0;
        if (cursor + o.quantity > available.length) {
          throw new Error(
            `order ${o.idx}: not enough seats for ${event.slug} ${tierDef.name} ` +
              `(need ${o.quantity}, ${available.length - cursor} left)`,
          );
        }
        allocatedSeats = available.slice(cursor, cursor + o.quantity);
        seatCursor.set(key, cursor + o.quantity);
      }

      const paymentIntentId = `pi_seed_detail_${String(o.idx).padStart(4, "0")}`;
      const createdDaysAgo = pickCreatedOffset(event.startsOffsetDays, o.status);

      // 11a. box-office: orders + order_items.
      await withOwner("box_office", async (c) => {
        await c.query(
          `INSERT INTO orders
             (id, tenant_id, event_id, buyer_id, status,
              subtotal_cents, fee_cents, total_cents, currency,
              payment_intent_id, created_at, updated_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'USD', $9,
                   now() - ($10 || ' days')::interval,
                   now() - ($10 || ' days')::interval)
           ON CONFLICT (id) DO UPDATE
             SET tenant_id = EXCLUDED.tenant_id,
                 event_id = EXCLUDED.event_id,
                 buyer_id = EXCLUDED.buyer_id,
                 status = EXCLUDED.status,
                 subtotal_cents = EXCLUDED.subtotal_cents,
                 fee_cents = EXCLUDED.fee_cents,
                 total_cents = EXCLUDED.total_cents,
                 payment_intent_id = EXCLUDED.payment_intent_id,
                 created_at = EXCLUDED.created_at,
                 updated_at = EXCLUDED.updated_at`,
          [
            orderId, tenant.id, event.id, buyer.id, o.status,
            subtotal, feeCents, total, paymentIntentId, createdDaysAgo,
          ],
        );

        await c.query(
          `INSERT INTO order_items
             (id, tenant_id, order_id, tier_id, seat_ids, ga_quantity, unit_price_cents, quantity, line_total_cents)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
           ON CONFLICT (id) DO UPDATE
             SET tenant_id = EXCLUDED.tenant_id,
                 order_id = EXCLUDED.order_id,
                 tier_id = EXCLUDED.tier_id,
                 seat_ids = EXCLUDED.seat_ids,
                 ga_quantity = EXCLUDED.ga_quantity,
                 unit_price_cents = EXCLUDED.unit_price_cents,
                 quantity = EXCLUDED.quantity,
                 line_total_cents = EXCLUDED.line_total_cents`,
          [
            orderItemId, tenant.id, orderId, tierDef.id,
            tierDef.kind === "reserved" ? JSON.stringify(allocatedSeats.map((s) => s.id)) : null,
            tierDef.kind === "ga" ? o.quantity : null,
            unitPrice, o.quantity, lineTotal,
          ],
        );
      });

      // 11a2. payment-gateway: matching payment_intents row for
      // awaiting_payment orders so the box-office payment-poller sees a
      // pending intent (requires_payment_method) and skips silently
      // instead of logging 404s every 60s. Issued/refunded/failed orders
      // don't need an intent here — their saga is already past the point
      // where the poller would look.
      if (o.status === "awaiting_payment") {
        await withOwner("payment_gateway", async (c) => {
          await c.query(
            `INSERT INTO payment_intents
               (public_id, client_secret, account_id, status,
                amount_cents, currency, return_url, metadata)
             VALUES ($1, $2, $3::uuid, 'requires_payment_method',
                     $4, 'USD', $5, $6::jsonb)
             ON CONFLICT (public_id) DO UPDATE
               SET status = EXCLUDED.status,
                   amount_cents = EXCLUDED.amount_cents,
                   metadata = EXCLUDED.metadata,
                   updated_at = now()`,
            [
              paymentIntentId,
              `${paymentIntentId}_secret`,
              PG_DEMO_ACCOUNT_ID,
              total,
              `http://localhost:3001/v1/orders/${orderId}/return`,
              JSON.stringify({ order_id: orderId, attempt_n: 1 }),
            ],
          );
        });
      }

      // 11b. fulfillment-core: holds + hold_items + tickets (status-dependent).
      const wantHold =
        o.status === "issued" ||
        o.status === "refunded" ||
        o.status === "awaiting_payment";
      const wantTickets = o.status === "issued" || o.status === "refunded";

      if (!wantHold) {
        continue;
      }

      const holdId = uid(NS.hold, o.idx);
      const holdItemId = uid(NS.holdItem, o.idx);
      // Hold status maps to order state:
      //   issued       -> consumed (the saga has consumed the hold to mint tickets)
      //   refunded     -> consumed (hold was consumed when tickets were minted)
      //   awaiting_pay -> active   (hold is still alive, waiting for payment)
      const holdStatus =
        o.status === "awaiting_payment" ? "active" : "consumed";
      const expiresOffsetMins = o.status === "awaiting_payment" ? 15 : -60;

      await withOwner("fulfillment_core", async (c) => {
        await c.query(
          `INSERT INTO holds (id, tenant_id, event_id, order_id, status, expires_at, created_at, updated_at)
           VALUES ($1, $2, $3, $4, $5,
                   now() + ($6 || ' minutes')::interval,
                   now() - ($7 || ' days')::interval,
                   now() - ($7 || ' days')::interval)
           ON CONFLICT (id) DO UPDATE
             SET tenant_id = EXCLUDED.tenant_id,
                 event_id = EXCLUDED.event_id,
                 order_id = EXCLUDED.order_id,
                 status = EXCLUDED.status,
                 expires_at = EXCLUDED.expires_at,
                 updated_at = EXCLUDED.updated_at`,
          [holdId, tenant.id, event.id, orderId, holdStatus, expiresOffsetMins, createdDaysAgo],
        );
        await c.query(
          `INSERT INTO hold_items (id, tenant_id, hold_id, tier_id, kind, seat_ids, ga_quantity, created_at, updated_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, now(), now())
           ON CONFLICT (id) DO UPDATE
             SET tenant_id = EXCLUDED.tenant_id,
                 hold_id = EXCLUDED.hold_id,
                 tier_id = EXCLUDED.tier_id,
                 kind = EXCLUDED.kind,
                 seat_ids = EXCLUDED.seat_ids,
                 ga_quantity = EXCLUDED.ga_quantity`,
          [
            holdItemId, tenant.id, holdId, tierDef.id, tierDef.kind,
            tierDef.kind === "reserved" ? JSON.stringify(allocatedSeats.map((s) => s.id)) : null,
            tierDef.kind === "ga" ? o.quantity : null,
          ],
        );

        // Update seat / GA counters based on hold status.
        if (tierDef.kind === "reserved" && allocatedSeats.length > 0) {
          if (holdStatus === "active") {
            // awaiting_payment: seats are 'held'.
            await c.query(
              `UPDATE event_seats
                  SET status = 'held', hold_id = $1, updated_at = now()
                WHERE id = ANY($2)`,
              [holdId, allocatedSeats.map((s) => s.id)],
            );
          }
          // issued/refunded: seats become 'issued' below, after tickets exist.
        } else if (tierDef.kind === "ga") {
          if (holdStatus === "active") {
            await c.query(
              `UPDATE event_tier_inventory
                  SET ga_held = ga_held + $1, updated_at = now()
                WHERE id = $2`,
              [o.quantity, tierDef.id],
            );
          } else {
            // consumed (issued or refunded): ga_issued counts them.
            await c.query(
              `UPDATE event_tier_inventory
                  SET ga_issued = ga_issued + $1, updated_at = now()
                WHERE id = $2`,
              [o.quantity, tierDef.id],
            );
          }
        }
      });

      if (!wantTickets) continue;

      // 11c. Tickets.
      //   issued  -> ticket.status = 'issued'
      //   refunded -> ticket.status = 'revoked'
      const ticketStatus = o.status === "issued" ? "issued" : "revoked";
      // Build ticket rows: one per seat (reserved) or per GA unit (GA).
      const ticketCount = tierDef.kind === "reserved" ? allocatedSeats.length : o.quantity;
      interface TicketRow {
        id: string;
        eventSeatId: string | null;
      }
      const tickets: TicketRow[] = [];
      for (let i = 0; i < ticketCount; i++) {
        const localIdx = o.idx * 1000 + i; // unique across all orders
        tickets.push({
          id: uid(NS.ticket, localIdx),
          eventSeatId: tierDef.kind === "reserved" ? allocatedSeats[i].id : null,
        });
      }

      await withOwner("fulfillment_core", async (c) => {
        for (const t of tickets) {
          const scanHash = createHash("sha256")
            .update(`seed-detail:scan:${t.id}`)
            .digest("hex"); // 64 hex chars, fits STRING(128)
          const qrPayload = `seed-detail:ticket:${t.id}`;
          await c.query(
            `INSERT INTO tickets
               (id, tenant_id, event_id, tier_id, event_seat_id, kind, buyer_id, order_id,
                scan_code_hash, qr_payload, status, created_at, updated_at)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11,
                     now() - ($12 || ' days')::interval,
                     now() - ($12 || ' days')::interval)
             ON CONFLICT (id) DO UPDATE
               SET tenant_id = EXCLUDED.tenant_id,
                   event_id = EXCLUDED.event_id,
                   tier_id = EXCLUDED.tier_id,
                   event_seat_id = EXCLUDED.event_seat_id,
                   kind = EXCLUDED.kind,
                   buyer_id = EXCLUDED.buyer_id,
                   order_id = EXCLUDED.order_id,
                   scan_code_hash = EXCLUDED.scan_code_hash,
                   qr_payload = EXCLUDED.qr_payload,
                   status = EXCLUDED.status,
                   updated_at = EXCLUDED.updated_at`,
            [
              t.id, tenant.id, event.id, tierDef.id, t.eventSeatId,
              tierDef.kind, buyer.id, orderId,
              scanHash, qrPayload, ticketStatus, createdDaysAgo,
            ],
          );
        }

        // For reserved seats of issued/refunded orders: mark seats issued, pointing at tickets.
        if (tierDef.kind === "reserved" && tickets.length > 0) {
          for (let i = 0; i < tickets.length; i++) {
            const ticket = tickets[i];
            const seat = allocatedSeats[i];
            await c.query(
              `UPDATE event_seats
                  SET status = 'issued', hold_id = $1, ticket_id = $2, updated_at = now()
                WHERE id = $3`,
              [holdId, ticket.id, seat.id],
            );
          }
        }
      });
    }
  });

  console.log("[seed-detail] done.");
  console.log(`[seed-detail]   tenants: ${TENANTS.length}`);
  console.log(`[seed-detail]   events:  ${EVENTS.length}`);
  console.log(`[seed-detail]   buyers:  ${BUYERS.length}`);
  console.log(`[seed-detail]   orders:  ${ORDERS.length} (${orderSummary()})`);
}

function orderSummary(): string {
  const by = ORDERS.reduce<Record<string, number>>((acc, o) => {
    acc[o.status] = (acc[o.status] ?? 0) + 1;
    return acc;
  }, {});
  return Object.entries(by).map(([k, v]) => `${v} ${k}`).join(", ");
}

// Pick a plausible created_at offset (days ago) for an order given the
// event's start offset and the order's status. Orders should be created
// BEFORE the event starts; completed events' orders are older.
function pickCreatedOffset(eventStartsOffsetDays: number, status: OrderDef["status"]): number {
  // If event is in the future, orders are 1-30 days old; if past, 30-90 days old.
  const base = eventStartsOffsetDays > 0 ? 5 : 45;
  const jitter = status === "awaiting_payment" ? 0 : 2; // awaiting is very fresh
  return base + jitter;
}

// Seat label formatter — short, section-prefixed.
function labelForSection(sectionName: string, n: number): string {
  // Orchestra -> "O1", Mezzanine -> "M1", Tables -> "T1".
  const initial = sectionName[0].toUpperCase();
  return `${initial}${n}`;
}

main().catch((err) => {
  console.error("[seed-detail] FATAL", err);
  process.exit(1);
});
