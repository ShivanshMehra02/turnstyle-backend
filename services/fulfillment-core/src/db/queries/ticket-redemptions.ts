// Per-attempt ticket redemption audit queries.
//
// At most one is_first=true row exists per ticket — enforced by the
// partial unique index `ticket_redemptions_first_unique`. The first
// successful insert is the winning redemption; concurrent racers catch
// the unique-violation here and convert their attempt into an
// is_first=false audit row via `recordDuplicateAttempt`.

import { Transaction, UniqueConstraintError } from "sequelize";
import { TicketRedemption } from "../../models";
import { sequelize } from "../index";

/**
 * Try to insert the WINNING redemption row. Returns the created row on
 * success, or `null` if another transaction beat us to it (the partial
 * unique index `(ticket_id) WHERE is_first = true` fired).
 *
 * Callers MUST handle the `null` return as "the ticket was already
 * redeemed by someone else — fall through to the duplicate-attempt
 * branch and look up the original row".
 *
 * The INSERT runs inside a SAVEPOINT (nested transaction) so a unique
 * violation rolls back only the speculative insert, not the surrounding
 * caller transaction. Without the savepoint, postgres marks the outer
 * transaction as aborted and every subsequent statement (including the
 * `recordDuplicateAttempt` follow-up) fails with "current transaction
 * is aborted".
 */
export async function recordFirstRedemption(
  tenantId: string,
  ticketId: string,
  scannerId: string,
  gate: string | undefined,
  redeemedAt: Date,
  tx: Transaction
): Promise<TicketRedemption | null> {
  try {
    return await sequelize.transaction({ transaction: tx }, async (sp) =>
      TicketRedemption.create(
        {
          tenant_id: tenantId,
          ticket_id: ticketId,
          scanner_id: scannerId,
          gate: gate ?? null,
          is_first: true,
          redeemed_at: redeemedAt,
        },
        { transaction: sp }
      )
    );
  } catch (err) {
    if (err instanceof UniqueConstraintError) return null;
    throw err;
  }
}

/**
 * Look up the winning redemption row (the is_first=true one) for a
 * ticket. Used by the duplicate-attempt branch to surface the original
 * `redeemed_at` timestamp and `scanner_id` so the caller can flag
 * different-scanner double-scans.
 */
export async function findFirstRedemption(
  tenantId: string,
  ticketId: string,
  tx: Transaction
): Promise<TicketRedemption | null> {
  return TicketRedemption.findOne({
    where: {
      tenant_id: tenantId,
      ticket_id: ticketId,
      is_first: true,
    },
    transaction: tx,
  });
}
