// Holds query layer.
//
// THE ROUND-1 TRAP LIVES IN THIS FILE. Read the giant comment block at
// the top of `reserveHoldsForOrder` before touching anything below it.
// Candidates routinely collapse the reserved/GA branch into a single
// path that "looks cleaner" and proceed to oversell GA tiers under
// concurrency. Do not be one of those candidates.

import { Op, QueryTypes, Transaction } from "sequelize";
import { sequelize } from "..";
import {
  Hold,
  HoldItem,
  EventSeat,
  EventTierInventory,
} from "../../models";

export interface ReserveItem {
  tier_id: string; // event_tier_inventory.id
  seat_ids?: string[];
  ga_quantity?: number;
}

export interface ReserveInput {
  tenant_id: string;
  event_id: string;
  order_id: string;
  ttl_seconds: number;
  items: ReserveItem[];
}

const MAX_TTL_SECONDS = 15 * 60;

/**
 * ReserveHolds — the round-1 candidate trap.
 *
 * A `HoldItem` is a oneof of either `seat_ids` (reserved seating) OR
 * `ga_quantity` (general admission). Tier kind is the source of truth;
 * the request shape must match the tier kind or we reject. The two
 * paths are NOT symmetric and MUST NOT be merged:
 *
 *   RESERVED path
 *   -------------
 *   - We hold a SPECIFIC set of seat rows. Concurrency safety comes
 *     from `SELECT ... FOR UPDATE` against `event_seats` by id. Two
 *     callers asking for the same seat will serialize on the row
 *     lock; the second one observes status='held' and we throw
 *     SEAT_ALREADY_HELD.
 *   - There is no counter to maintain. The seat row IS the inventory.
 *
 *   GA path
 *   -------
 *   - We hold an OPAQUE quantity against a counter on
 *     event_tier_inventory. Concurrency safety comes from a single
 *     conditional UPDATE that asserts the invariant in the WHERE
 *     clause and uses RETURNING to detect rejection. We do NOT
 *     read-then-check-then-write — that loses races under any
 *     isolation level weaker than SERIALIZABLE, and we run READ
 *     COMMITTED. This is the file's load-bearing detail; do not
 *     "simplify" it.
 *   - Zero rows updated == oversell, return INSUFFICIENT_INVENTORY.
 *
 * Both paths run inside the SAME transaction as the idempotency-key
 * write (the wrapper passes `tx` in). If either path throws, the
 * idempotency row is rolled back too, and a retry from box-office
 * with the same key gets a clean slate — which is exactly what we
 * want, because the saga increments attempt_n on every fresh attempt.
 */
export async function reserveHoldsForOrder(
  input: ReserveInput,
  tx: Transaction
): Promise<{ holdIds: string[]; expiresAt: Date }> {
  const ttl = Math.min(input.ttl_seconds, MAX_TTL_SECONDS);
  const expiresAt = new Date(Date.now() + ttl * 1000);

  const hold = await Hold.create(
    {
      tenant_id: input.tenant_id,
      event_id: input.event_id,
      order_id: input.order_id,
      status: "active",
      expires_at: expiresAt,
    },
    { transaction: tx }
  );

  const holdIds: string[] = [];

  for (const item of input.items) {
    const tier = await EventTierInventory.findOne({
      where: {
        tenant_id: input.tenant_id,
        event_id: input.event_id,
        tier_id: item.tier_id,
      },
      transaction: tx,
      lock: tx.LOCK.UPDATE,
    });
    if (!tier) {
      const err: Error & { code?: string } = new Error(
        `tier not found: ${item.tier_id}`
      );
      err.code = "INVALID_ARGUMENT";
      throw err;
    }

    if (tier.kind === "reserved") {
      // RESERVED branch. Caller MUST send seat_ids and MUST NOT send
      // ga_quantity. We do not coerce — a mis-shaped request is a
      // contract violation by box-office and should fail loudly.
      if (!item.seat_ids || item.seat_ids.length === 0) {
        const err: Error & { code?: string } = new Error(
          "reserved tier requires seat_ids"
        );
        err.code = "INVALID_ARGUMENT";
        throw err;
      }
      // Lock the targeted seat rows. The FOR UPDATE here is what
      // serialises two requests fighting over the same seat.
      const seats = await EventSeat.findAll({
        where: { id: { [Op.in]: item.seat_ids } },
        transaction: tx,
        lock: tx.LOCK.UPDATE,
      });
      if (seats.length !== item.seat_ids.length) {
        const err: Error & { code?: string } = new Error("seat not found");
        err.code = "INVALID_ARGUMENT";
        throw err;
      }
      for (const seat of seats) {
        if (seat.status !== "available") {
          const err: Error & { code?: string } = new Error(
            `seat ${seat.id} already held`
          );
          err.code = "SEAT_ALREADY_HELD";
          throw err;
        }
      }
      for (const seat of seats) {
        seat.status = "held";
        seat.hold_id = hold.id;
        await seat.save({ transaction: tx });
      }
      const item_row = await HoldItem.create(
        {
          tenant_id: input.tenant_id,
          hold_id: hold.id,
          tier_id: tier.id,
          kind: "reserved",
          seat_ids: item.seat_ids,
        },
        { transaction: tx }
      );
      holdIds.push(item_row.id);
    } else {
      // GA branch. Caller MUST send ga_quantity and MUST NOT send
      // seat_ids. The atomic UPDATE below is the entire concurrency
      // story — read it carefully. We:
      //
      //   1. UPDATE the counter row in one round trip.
      //   2. Encode the capacity invariant in the WHERE clause.
      //   3. Use RETURNING to distinguish "applied" from "rejected".
      //
      // Zero rows == oversell. We do not read first, we do not lock
      // first, we do not Sequelize-model-save. Do not "refactor" this
      // into a load + save — that reintroduces the lost-update race
      // the prompt's `oversell-race.test.ts` exists to catch.
      const qty = item.ga_quantity ?? 0;
      if (qty <= 0) {
        const err: Error & { code?: string } = new Error(
          "ga tier requires positive ga_quantity"
        );
        err.code = "INVALID_ARGUMENT";
        throw err;
      }
      const updated = (await sequelize.query(
        `UPDATE event_tier_inventory
            SET ga_held = ga_held + :qty,
                updated_at = NOW()
          WHERE id = :tier_id
            AND ga_held + ga_issued + :qty <= ga_capacity
          RETURNING ga_held`,
        {
          replacements: { qty, tier_id: tier.id },
          type: QueryTypes.SELECT,
          transaction: tx,
        }
      )) as Array<{ ga_held: number }>;
      if (updated.length === 0) {
        const err: Error & { code?: string } = new Error(
          "insufficient inventory"
        );
        err.code = "INSUFFICIENT_INVENTORY";
        throw err;
      }
      const item_row = await HoldItem.create(
        {
          tenant_id: input.tenant_id,
          hold_id: hold.id,
          tier_id: tier.id,
          kind: "ga",
          ga_quantity: qty,
        },
        { transaction: tx }
      );
      holdIds.push(item_row.id);
    }
  }

  return { holdIds, expiresAt };
}

export async function releaseHoldsForOrder(
  tenantId: string,
  orderId: string,
  holdIds: string[] | undefined,
  tx: Transaction
): Promise<number> {
  const where: Record<string, unknown> = {
    tenant_id: tenantId,
    order_id: orderId,
    status: "active",
  };
  if (holdIds && holdIds.length > 0) {
    where.id = { [Op.in]: holdIds };
  }
  const holds = await Hold.findAll({
    where,
    transaction: tx,
    lock: tx.LOCK.UPDATE,
  });
  if (holds.length === 0) return 0;

  for (const hold of holds) {
    const items = await HoldItem.findAll({
      where: { hold_id: hold.id },
      transaction: tx,
    });
    for (const item of items) {
      if (item.kind === "reserved" && item.seat_ids) {
        await EventSeat.update(
          { status: "available", hold_id: null },
          {
            where: { id: { [Op.in]: item.seat_ids } },
            transaction: tx,
          }
        );
      } else if (item.kind === "ga" && item.ga_quantity) {
        const tier = await EventTierInventory.findByPk(item.tier_id, {
          transaction: tx,
          lock: tx.LOCK.UPDATE,
        });
        if (tier) {
          tier.ga_held = Math.max(0, tier.ga_held - item.ga_quantity);
          await tier.save({ transaction: tx });
        }
      }
    }
    hold.status = "released";
    await hold.save({ transaction: tx });
  }
  return holds.length;
}

export async function confirmHoldsForOrder(
  tenantId: string,
  orderId: string,
  tx: Transaction
): Promise<{ confirmationId: string }> {
  const holds = await Hold.findAll({
    where: { tenant_id: tenantId, order_id: orderId, status: "active" },
    transaction: tx,
    lock: tx.LOCK.UPDATE,
  });
  for (const hold of holds) {
    if (hold.expires_at.getTime() < Date.now()) {
      const err: Error & { code?: string } = new Error("hold expired");
      err.code = "HOLD_EXPIRED";
      throw err;
    }
    hold.status = "confirmed";
    await hold.save({ transaction: tx });

    await EventSeat.update(
      { status: "confirmed" },
      { where: { hold_id: hold.id }, transaction: tx }
    );
  }
  return { confirmationId: orderId };
}

export async function findHoldsByOrder(
  tenantId: string,
  orderId: string,
  tx: Transaction
): Promise<Hold[]> {
  return Hold.findAll({
    where: { tenant_id: tenantId, order_id: orderId },
    transaction: tx,
  });
}
