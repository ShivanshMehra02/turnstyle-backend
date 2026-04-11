// Sequelize bootstrap + per-request RLS context helper.
//
// Every gRPC handler that touches tenant-scoped data MUST run inside
// `withRequestContext({ tenantId, userId }, fn)`. The helper opens a
// transaction, sets `app.tenant_id` / `app.user_id` GUCs via set_config
// (the function form of SET LOCAL), and the postgres RLS policies read
// those GUCs through `auth.get_tenant_id()` / `auth.get_user_id()`.
//
// Fulfillment-core is a Sequelize service. The canonical three-pool
// pattern implemented by the Drizzle services cannot be applied here
// because `sequelize-typescript` registers models on a single Sequelize
// instance via prototype mutation. Instead, we run a SINGLE pool
// logging in directly as `nucleus_services` (the runtime role) and
// never escalate — fulfillment-core has no withOwnerTxn path in the
// request hot path. Migrations run via the Sequelize CLI with the
// DB_USERNAME / DB_PASSWORD overridden to nucleus_owner by the root
// Makefile.
//
// Safety posture (see docs/context/04-rls-and-roles.md):
//   * nucleus_services is NOINHERIT, so even though it has been
//     GRANTed membership in nucleus_owner (for the identity-core
//     Sequelize escape hatch), inheritance does not auto-apply. A
//     query without explicit SET ROLE runs with only direct grants.
//   * The beforeQuery guard below rejects any query that escaped
//     withRequestContext, catching missing-GUC bugs at runtime.
//   * `make db-smoke` catches silent RLS bypass regressions in CI.

import { Sequelize, Transaction } from "sequelize";
import { Sequelize as SequelizeTS } from "sequelize-typescript";
import env from "../config/env";
import {
  Tenant,
  Buyer,
  EventInventory,
  EventTierInventory,
  EventSeat,
  Hold,
  HoldItem,
  Ticket,
  TicketRedemption,
  IdempotencyKey,
} from "../models";

// Integration tests run against the real dev DB (fulfillment_core)
// which db-migrate-all has already migrated and db-smoke has already
// validated. There is no separate _test database in the cluster
// bootstrap — that convention was dropped when we moved to the
// three-pool model and adopted `make test-all-cold` as the canonical
// pre-merge gate. Tests that need isolation reset state between cases.

// Runtime pool connects as nucleus_services with the explicit
// three-role password. DB_USERNAME / DB_PASSWORD are kept only for the
// Sequelize CLI — the runtime intentionally ignores them so nothing
// can accidentally boot as nucleus_owner because of a stale env.
export const sequelize = new SequelizeTS({
  database: env.DB_NAME,
  username: "nucleus_services",
  password: env.NUCLEUS_SERVICES_PASSWORD,
  host: env.DB_HOST,
  port: env.DB_PORT,
  dialect: "postgres",
  logging: false,
  models: [
    Tenant,
    Buyer,
    EventInventory,
    EventTierInventory,
    EventSeat,
    Hold,
    HoldItem,
    Ticket,
    TicketRedemption,
    IdempotencyKey,
  ],
});

export interface RequestContext {
  tenantId: string;
  userId?: string;
}

// Set of transactions whose RLS GUCs have been initialised by
// `withRequestContext`. We use this to refuse any query that escaped
// the wrapper — see the `beforeQuery` hook below. The shared preamble
// makes this an explicit testing requirement.
const guardedTransactions = new WeakSet<Transaction>();

// Tests need to bypass the guard for migrations, seeding, and tearing
// the schema back down. They flip this flag for the duration of the
// privileged work and flip it back. Production paths must NEVER set
// this.
let guardBypassed = false;
export function __unsafeBypassGuard<T>(fn: () => Promise<T>): Promise<T> {
  guardBypassed = true;
  return fn().finally(() => {
    guardBypassed = false;
  });
}

/**
 * Open a transaction, set RLS GUCs, run the callback, commit (or roll
 * back on throw). The transaction is the one the callback should reuse
 * for every query inside it — we pass it as the second arg.
 */
export async function withRequestContext<T>(
  ctx: RequestContext,
  fn: (tx: Transaction) => Promise<T>
): Promise<T> {
  return sequelize.transaction(async (tx) => {
    await sequelize.query(
      `SELECT set_config('app.tenant_id', $1, true)`,
      { bind: [ctx.tenantId], transaction: tx }
    );
    if (ctx.userId) {
      await sequelize.query(
        `SELECT set_config('app.user_id', $1, true)`,
        { bind: [ctx.userId], transaction: tx }
      );
    }
    guardedTransactions.add(tx);
    return fn(tx);
  });
}

// Connection-wrapper guard. Refuses any application query that runs
// outside a guarded transaction. We monkey-patch `sequelize.query`
// rather than using `addHook("beforeQuery", ...)` because the hook
// signature in sequelize 6 fires *before* the SQL string is attached
// to the Query instance, so the hook can't see what SQL is about to
// run. Wrapping `query` lets us intercept the SQL string directly
// before it hits the connection.
//
// The guard lets through:
//   - the GUC `set_config` calls inside `withRequestContext` itself
//     (whitelisted by SQL prefix);
//   - sequelize-internal transaction control (BEGIN, COMMIT, ROLLBACK,
//     SAVEPOINT, RELEASE SAVEPOINT, SET CONSTRAINTS) — these are
//     issued by the transaction machinery itself and don't touch
//     tenant data;
//   - explicit privileged work wrapped in `__unsafeBypassGuard`
//     (migrations, test schema teardown, etc).
// Anything else throws — which catches handlers that forgot to use
// `withRequestContext`.
const TX_CONTROL_PREFIXES = [
  "START TRANSACTION",
  "BEGIN",
  "COMMIT",
  "ROLLBACK",
  "SAVEPOINT",
  "RELEASE SAVEPOINT",
  "SET TRANSACTION",
  "SET CONSTRAINTS",
];

// Walk the transaction parent chain (savepoints created via nested
// `sequelize.transaction({ transaction: tx }, ...)` have a `.parent`
// pointer to the outer tx). The outer tx is the one withRequestContext
// added to `guardedTransactions`, so any savepoint underneath inherits
// the guarded status by ancestry.
function isTxGuarded(tx: Transaction | undefined): boolean {
  let cur: any = tx;
  while (cur) {
    if (guardedTransactions.has(cur)) return true;
    cur = cur.parent;
  }
  return false;
}

const _origQuery = sequelize.query.bind(sequelize);
(sequelize as unknown as Sequelize).query = (async function patchedQuery(
  this: Sequelize,
  sql: any,
  options?: any
) {
  if (!guardBypassed) {
    const sqlStr: string =
      typeof sql === "string"
        ? sql
        : typeof sql?.query === "string"
          ? sql.query
          : "";
    const isSetConfig = sqlStr.startsWith("SELECT set_config(");
    const isTxControl = TX_CONTROL_PREFIXES.some((p) => sqlStr.startsWith(p));
    if (sqlStr && !isSetConfig && !isTxControl) {
      if (!isTxGuarded(options?.transaction)) {
        throw new Error(
          `[fulfillment-core] query attempted outside withRequestContext — ` +
            `every tenant-scoped query must run inside a transaction whose ` +
            `RLS GUCs were set by withRequestContext()`
        );
      }
    }
  }
  return _origQuery(sql, options);
}) as typeof sequelize.query;

export async function pingDb(): Promise<void> {
  // `authenticate()` issues `SELECT 1+1 AS result` outside any user
  // request context — it's a connectivity check, not tenant-scoped
  // work. Bypass the guard explicitly so the startup probe doesn't
  // trip the very same hook that protects the request path.
  await __unsafeBypassGuard(async () => {
    await (sequelize as unknown as Sequelize).authenticate();
  });
}
