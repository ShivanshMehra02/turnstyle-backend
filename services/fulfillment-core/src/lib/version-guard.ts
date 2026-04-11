// State-sync version guard. The rule, applied identically by every
// receiver in the platform: a projection upsert applies IFF the
// incoming version is STRICTLY GREATER than the locally-stored
// version. Equal-or-lower is a deliberate no-op (NOOP_STALE) — never an
// error, because identity-core retries are normal.
//
// Pulled out into its own module so unit tests can hit the predicate
// without standing up Sequelize. The DB-bound `upsertTenantIfNewer` /
// `upsertBuyerIfNewer` query helpers in
// `src/db/queries/projections.ts` apply the same comparison inline.

export type VersionGuardOutcome = "APPLY" | "NOOP_STALE";

export function decideVersionGuard(
  incomingVersion: number,
  localVersion: number | null
): VersionGuardOutcome {
  if (localVersion == null) return "APPLY";
  if (incomingVersion > localVersion) return "APPLY";
  return "NOOP_STALE";
}
