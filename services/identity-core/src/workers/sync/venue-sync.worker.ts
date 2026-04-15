// Venue + section sync worker. Pushes venue/section projections through
// every chain receiver. Venues may be platform-owned (tenant_id null) or
// organizer-owned — the downstream upsert handles both; the ctx.tenant_id
// is set to '' for platform venues (matching the buyer-sync pattern).
import { randomUUID } from "node:crypto";
import { Venue, Section } from "@/models";
import { withOwnerTxn } from "@/db/session";
import { VENUE_SYNC_CHAIN } from "@/db/queries/sync-job.queries";
import * as syncClient from "@/grpc/clients/sync.client";
import logger from "@/lib/logger";
import type { VenueSyncJob, SectionSyncJob } from "../queue";

export async function runVenueSyncJob(data: VenueSyncJob): Promise<void> {
  const venue = await withOwnerTxn((txn) =>
    Venue.findByPk(data.venue_id, { transaction: txn }),
  );
  if (!venue) {
    logger.warn({ venue_id: data.venue_id }, "venue disappeared, skipping");
    return;
  }
  const ctx = {
    tenant_id: venue.tenant_id ?? "",
    actor_id: "system:identity-core",
    correlation_id: data.correlation_id || randomUUID(),
    idempotency_key: `sync_venue:${venue.id}:${venue.version}`,
  };
  for (const target of VENUE_SYNC_CHAIN) {
    const ack = await syncClient.syncVenue(target, ctx, {
      id: venue.id,
      name: venue.name,
      slug: venue.slug,
      city: venue.city,
      country: venue.country,
      timezone: venue.timezone,
      tenant_id: venue.tenant_id,
      owner_type: venue.tenant_id ? "organizer" : "platform",
      version: Number(venue.version),
      updated_at: venue.updatedAt,
    });
    if (ack.outcome === "PARENT_MISSING") {
      throw new Error(`PARENT_MISSING on ${target} for venue ${venue.id}`);
    }
  }
}

export async function runSectionSyncJob(data: SectionSyncJob): Promise<void> {
  const section = await withOwnerTxn((txn) =>
    Section.findByPk(data.section_id, {
      include: [{ model: Venue, as: "venue", attributes: ["tenant_id"] }],
      transaction: txn,
    }),
  );
  if (!section) {
    logger.warn(
      { section_id: data.section_id },
      "section disappeared, skipping",
    );
    return;
  }
  const tenantId = (section as any).venue?.tenant_id ?? "";
  const ctx = {
    tenant_id: tenantId,
    actor_id: "system:identity-core",
    correlation_id: data.correlation_id || randomUUID(),
    idempotency_key: `sync_section:${section.id}:${section.version}`,
  };
  for (const target of VENUE_SYNC_CHAIN) {
    const ack = await syncClient.syncSection(target, ctx, {
      id: section.id,
      venue_id: section.venue_id,
      name: section.name,
      kind: section.kind,
      capacity: Number(section.capacity),
      version: Number(section.version),
      updated_at: section.updatedAt,
    });
    if (ack.outcome === "PARENT_MISSING") {
      throw new Error(`PARENT_MISSING on ${target} for section ${section.id}`);
    }
  }
}
