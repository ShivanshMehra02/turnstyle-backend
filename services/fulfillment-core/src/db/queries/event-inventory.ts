// Event inventory upsert. Called by box-office at event-publish time.
// Version-guarded: an incoming version <= the stored version is a no-op.

import { Transaction } from "sequelize";
import {
  EventInventory,
  EventTierInventory,
  EventSeat,
} from "../../models";

export interface TierInput {
  tier_id: string;
  display_name: string;
  kind: "reserved" | "ga";
  ga_capacity?: number;
  // For reserved tiers, list of (section_id, seat_label) pairs.
  reserved_seats?: { section_id: string; seat_label: string }[];
}

export interface UpsertInput {
  tenant_id: string;
  event_id: string;
  venue_id: string;
  starts_at: Date;
  ends_at: Date;
  version: number;
  tiers: TierInput[];
}

export async function upsertEventInventoryWithVersion(
  input: UpsertInput,
  tx: Transaction
): Promise<{ applied: boolean; version: number }> {
  const existing = await EventInventory.findOne({
    where: { id: input.event_id },
    transaction: tx,
    lock: tx.LOCK.UPDATE,
  });

  if (existing && Number(existing.version) >= input.version) {
    return { applied: false, version: Number(existing.version) };
  }

  if (!existing) {
    await EventInventory.create(
      {
        id: input.event_id,
        tenant_id: input.tenant_id,
        venue_id: input.venue_id,
        status: "open",
        starts_at: input.starts_at,
        ends_at: input.ends_at,
        version: input.version,
      },
      { transaction: tx }
    );
  } else {
    existing.venue_id = input.venue_id;
    existing.starts_at = input.starts_at;
    existing.ends_at = input.ends_at;
    existing.version = input.version;
    await existing.save({ transaction: tx });
  }

  for (const tier of input.tiers) {
    const [tierRow] = await EventTierInventory.findOrCreate({
      where: { event_id: input.event_id, tier_id: tier.tier_id },
      defaults: {
        tenant_id: input.tenant_id,
        event_id: input.event_id,
        tier_id: tier.tier_id,
        name: tier.display_name,
        kind: tier.kind,
        ga_capacity: tier.ga_capacity ?? null,
      },
      transaction: tx,
    });
    tierRow.name = tier.display_name;
    tierRow.kind = tier.kind;
    if (tier.kind === "ga") {
      tierRow.ga_capacity = tier.ga_capacity ?? 0;
    }
    await tierRow.save({ transaction: tx });

    if (tier.kind === "reserved" && tier.reserved_seats) {
      for (const seat of tier.reserved_seats) {
        await EventSeat.findOrCreate({
          where: {
            event_id: input.event_id,
            section_id: seat.section_id,
            seat_label: seat.seat_label,
          },
          defaults: {
            tenant_id: input.tenant_id,
            event_id: input.event_id,
            section_id: seat.section_id,
            seat_label: seat.seat_label,
            tier_id: tierRow.id,
            status: "available",
          },
          transaction: tx,
        });
      }
    }
  }

  return { applied: true, version: input.version };
}
