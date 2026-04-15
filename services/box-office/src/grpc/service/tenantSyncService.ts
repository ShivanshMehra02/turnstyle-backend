// TenantSyncService receiver. identity-core pushes projection upserts
// here. The contract (proto/server/sync.proto) is implement-or-die for
// every downstream service that holds an identity-core projection.
//
// The single load-bearing rule is "upsert IFF incoming version is
// strictly greater than the local version". Equal-or-lower is a no-op
// that returns OUTCOME=NOOP_STALE. PARENT_MISSING is reserved for the
// case where the dependency hasn't been received yet (e.g. membership
// arrived before tenant) — box-office only stores tenants and buyers,
// neither of which has a parent dep, so we never return PARENT_MISSING.

import * as grpc from "@grpc/grpc-js";
import { sql } from "drizzle-orm";
import { withOwner } from "../../db";
import { tenants, buyers, venues, sections } from "../../db/schema";
import { syncPkg, getService } from "../utils/proto-loader";
import { toGrpcError } from "../utils/errors";
import { isSyncFailureForced } from "../../http/routes/__test__/sync-failure";

const SyncSvc = getService(syncPkg, "turnstyle.sync.v1.TenantSyncService");

type Outcome = "APPLIED" | "NOOP_STALE" | "PARENT_MISSING";

function ack(outcome: Outcome, version: number) {
  return { ack: { outcome, local_version: version } };
}

// The single load-bearing rule, as a pure function so unit tests can
// pin it down without booting Postgres. Returns the verdict + the
// version the receiver should report back to identity-core (the local
// one on noop, the incoming one on apply).
//
// Inputs are coerced through Number() because the proto delivers int64
// fields as strings under proto-loader's longs:String setting; tests
// pass plain numbers and we want both to behave identically.
export function decideVersionGuard(
  localVersion: number | string | null | undefined,
  incomingVersion: number | string | null | undefined,
): { outcome: "APPLIED" | "NOOP_STALE"; reportedVersion: number } {
  const local = localVersion == null ? null : Number(localVersion);
  const incoming = Number(incomingVersion ?? 0);
  if (local != null && local >= incoming) {
    return { outcome: "NOOP_STALE", reportedVersion: local };
  }
  return { outcome: "APPLIED", reportedVersion: incoming };
}

async function syncTenant(call: any, cb: any) {
  try {
    if (isSyncFailureForced()) {
      return cb({
        code: grpc.status.UNAVAILABLE,
        message: "forced sync failure (test affordance)",
      });
    }
    const t = call.request.tenant;
    if (!t?.tenant_id) throw new Error("tenant_id required");
    const result = await withOwner(async (tx) => {
      const rows = await tx.execute(sql`
        SELECT version FROM tenants WHERE id = ${t.tenant_id}
      `);
      const existing = (rows as unknown as Array<{ version: number }>)[0];
      const verdict = decideVersionGuard(existing?.version, t.version);
      if (verdict.outcome === "NOOP_STALE") {
        return { outcome: "NOOP_STALE" as const, version: verdict.reportedVersion };
      }
      await tx
        .insert(tenants)
        .values({
          id: t.tenant_id,
          name: t.display_name ?? t.slug ?? "unnamed",
          status: t.status ?? "active",
          version: Number(t.version),
        })
        .onConflictDoUpdate({
          target: tenants.id,
          set: {
            name: t.display_name ?? t.slug ?? "unnamed",
            status: t.status ?? "active",
            version: Number(t.version),
            syncedAt: new Date(),
          },
        });
      return { outcome: "APPLIED" as const, version: verdict.reportedVersion };
    });
    cb(null, ack(result.outcome, result.version));
  } catch (err) {
    cb(toGrpcError(err));
  }
}

async function syncBuyer(call: any, cb: any) {
  try {
    const b = call.request.buyer;
    if (!b?.buyer_id) throw new Error("buyer_id required");
    const result = await withOwner(async (tx) => {
      const rows = await tx.execute(sql`
        SELECT version FROM buyers WHERE id = ${b.buyer_id}
      `);
      const existing = (rows as unknown as Array<{ version: number }>)[0];
      const verdict = decideVersionGuard(existing?.version, b.version);
      if (verdict.outcome === "NOOP_STALE") {
        return { outcome: "NOOP_STALE" as const, version: verdict.reportedVersion };
      }
      await tx
        .insert(buyers)
        .values({
          id: b.buyer_id,
          email: b.email,
          displayName: b.display_name ?? null,
          authId: b.auth_id || b.buyer_id,
          version: Number(b.version),
        })
        .onConflictDoUpdate({
          target: buyers.id,
          set: {
            email: b.email,
            displayName: b.display_name ?? null,
            authId: b.auth_id || b.buyer_id,
            version: Number(b.version),
            syncedAt: new Date(),
          },
        });
      return { outcome: "APPLIED" as const, version: verdict.reportedVersion };
    });
    cb(null, ack(result.outcome, result.version));
  } catch (err) {
    cb(toGrpcError(err));
  }
}

// box-office does not store users or memberships locally. We accept the
// call (so identity-core's bootstrap chain doesn't get stuck) and ack
// APPLIED. If we ever start storing them, only the body changes.
async function syncUser(_call: any, cb: any) {
  cb(null, ack("APPLIED", 0));
}
async function syncMembership(_call: any, cb: any) {
  cb(null, ack("APPLIED", 0));
}

// box-office does not project tickets locally (it reads tickets
// on-demand via fulfillment-core RPCs). The method exists only so
// fulfillment-core's ticket fan-out doesn't hit UNIMPLEMENTED when the
// fleet pushes to every sync receiver uniformly. We ack APPLIED with
// the incoming version verbatim — there's no local row to compare
// against and therefore no version to advance.
async function syncTicket(call: any, cb: any) {
  const v = Number(call.request?.ticket?.version ?? 0);
  cb(null, ack("APPLIED", v));
}

async function syncVenue(call: any, cb: any) {
  try {
    const v = call.request.venue;
    if (!v?.venue_id) throw new Error("venue_id required");
    const result = await withOwner(async (tx) => {
      const rows = await tx.execute(sql`
        SELECT version FROM venues WHERE id = ${v.venue_id}
      `);
      const existing = (rows as unknown as Array<{ version: number }>)[0];
      const verdict = decideVersionGuard(existing?.version, v.version);
      if (verdict.outcome === "NOOP_STALE") {
        return { outcome: "NOOP_STALE" as const, version: verdict.reportedVersion };
      }
      await tx
        .insert(venues)
        .values({
          id: v.venue_id,
          slug: v.slug ?? "",
          name: v.name ?? "unnamed",
          city: v.city ?? "",
          country: v.country ?? "",
          timezone: v.timezone ?? "UTC",
          tenantId: v.tenant_id || null,
          ownerType: v.owner_type || "platform",
          version: Number(v.version),
        })
        .onConflictDoUpdate({
          target: venues.id,
          set: {
            slug: v.slug ?? "",
            name: v.name ?? "unnamed",
            city: v.city ?? "",
            country: v.country ?? "",
            timezone: v.timezone ?? "UTC",
            tenantId: v.tenant_id || null,
            ownerType: v.owner_type || "platform",
            version: Number(v.version),
            syncedAt: new Date(),
          },
        });
      return { outcome: "APPLIED" as const, version: verdict.reportedVersion };
    });
    cb(null, ack(result.outcome, result.version));
  } catch (err) {
    cb(toGrpcError(err));
  }
}

async function syncSection(call: any, cb: any) {
  try {
    const s = call.request.section;
    if (!s?.section_id) throw new Error("section_id required");
    const result = await withOwner(async (tx) => {
      const rows = await tx.execute(sql`
        SELECT version FROM sections WHERE id = ${s.section_id}
      `);
      const existing = (rows as unknown as Array<{ version: number }>)[0];
      const verdict = decideVersionGuard(existing?.version, s.version);
      if (verdict.outcome === "NOOP_STALE") {
        return { outcome: "NOOP_STALE" as const, version: verdict.reportedVersion };
      }
      // Check parent venue exists — if not, signal PARENT_MISSING so
      // identity-core retries after the venue sync lands.
      const venueRows = await tx.execute(sql`
        SELECT id FROM venues WHERE id = ${s.venue_id}
      `);
      if ((venueRows as unknown as Array<any>).length === 0) {
        return { outcome: "PARENT_MISSING" as const, version: 0 };
      }
      await tx
        .insert(sections)
        .values({
          id: s.section_id,
          venueId: s.venue_id,
          name: s.name ?? "unnamed",
          kind: s.kind ?? "reserved",
          capacity: String(s.capacity ?? 0),
          version: Number(s.version),
        })
        .onConflictDoUpdate({
          target: sections.id,
          set: {
            name: s.name ?? "unnamed",
            kind: s.kind ?? "reserved",
            capacity: String(s.capacity ?? 0),
            version: Number(s.version),
            syncedAt: new Date(),
          },
        });
      return { outcome: "APPLIED" as const, version: verdict.reportedVersion };
    });
    cb(null, ack(result.outcome, result.version));
  } catch (err) {
    cb(toGrpcError(err));
  }
}

export function registerTenantSyncService(server: grpc.Server): void {
  server.addService(SyncSvc.service, {
    SyncTenant: syncTenant,
    SyncUser: syncUser,
    SyncMembership: syncMembership,
    SyncBuyer: syncBuyer,
    SyncTicket: syncTicket,
    SyncVenue: syncVenue,
    SyncSection: syncSection,
  });
}
