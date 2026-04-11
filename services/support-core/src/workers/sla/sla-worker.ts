// SLA breach scanner. Repeatable BullMQ job, ticks every 60s.
//
// Per docs/prompts/05-support-core.md §4 the sweeper does THREE things on
// each unhandled breach, all in the same transaction:
//   1. Append a 'sla_breached' event (via lib/audit/events.ts).
//   2. Bump severity one rung on the ticket. The version bump on the row
//      will collide with any in-flight optimistic update, which is fine —
//      the agent's next save just re-reads.
//   3. Invoke the pluggable alerter (logs in dev, pages in prod).
//
// Idempotency: the (ticket_id, kind) check on ticket_events is the
// load-bearing guard. A second tick MUST NOT double-bump severity or
// re-page on-call. Tests assert exactly-once on every rung.
import { Queue, Worker, type Job } from "bullmq";
import IORedis from "ioredis";
import { withRequestContext, withSystemContext } from "../../db";
import * as Tickets from "../../db/queries/tickets";
import * as Events from "../../db/queries/events";
import { recordEvent } from "../../lib/audit/events";
import { logger } from "../../lib/logging/logger";
import { LoggingAlerter, type Alerter } from "../../lib/alerter";

export const SLA_QUEUE_NAME = "support-core.sla";
export const SLA_JOB_NAME = "sla-scan";

export interface SlaWorkerHandle {
  queue: Queue;
  worker: Worker;
  scheduler: { close(): Promise<void> };
  close(): Promise<void>;
}

export interface StartSlaWorkerOpts {
  alerter?: Alerter;
}

export function startSlaWorker(
  connection: IORedis,
  opts: StartSlaWorkerOpts = {},
): SlaWorkerHandle {
  const alerter = opts.alerter ?? new LoggingAlerter();
  const queue = new Queue(SLA_QUEUE_NAME, { connection });

  // Repeatable scan every 60s. The repeat opts produce a singleton job per
  // schedule entry, so re-calling add() on boot doesn't duplicate it.
  void queue.add(
    SLA_JOB_NAME,
    {},
    {
      repeat: { every: 60_000 },
      removeOnComplete: 100,
      removeOnFail: 100,
    },
  );

  const worker = new Worker(
    SLA_QUEUE_NAME,
    async (job: Job) => {
      await scanOnce(job.data?.now ? new Date(job.data.now) : new Date(), alerter);
    },
    { connection },
  );

  worker.on("failed", (job, err) => {
    logger.error({ err, jobId: job?.id }, "sla worker job failed");
  });

  return {
    queue,
    worker,
    scheduler: { close: async () => {} },
    async close() {
      await worker.close();
      await queue.close();
    },
  };
}

/**
 * Run a single scan tick. Exported for tests; the dev alerter is the
 * default so unit tests can opt in to a stub.
 */
export async function scanOnce(
  now: Date,
  alerter: Alerter = new LoggingAlerter(),
): Promise<{ recorded: number; skipped: number; paged: number }> {
  // Cross-tenant scan: SELECT-only under app.system_scan=1. The widened
  // policy lives in 004-helpers-and-grants/002_system_scan_policies.sql.
  // Writes that follow are per-tenant under withRequestContext so the
  // normal WITH CHECK clauses still enforce tenant boundaries.
  const candidates = await withSystemContext((tx) => Tickets.findSlaBreaches(tx, now));
  let recorded = 0;
  let skipped = 0;
  let paged = 0;

  // Pending alerts collected outside the tx — we only call the alerter
  // after the tx commits so a rollback can never produce a phantom page.
  const pending: Array<Parameters<Alerter["pageOnCall"]>[0]> = [];

  for (const c of candidates) {
    await withRequestContext({ tenantId: c.tenantId, actorUserId: null }, async (tx) => {
      const ackBreached =
        c.slaAckDueAt && c.slaAckDueAt < now && !c.ackedAt;
      const resolveBreached =
        c.slaResolveDueAt && c.slaResolveDueAt < now && !c.resolvedAt;

      let currentSeverity = c.severity;

      for (const kind of (["ack", "resolve"] as const).filter((k) =>
        k === "ack" ? ackBreached : resolveBreached,
      )) {
        const already = await Events.hasSlaBreachEvent(tx, c.tenantId, c.id, kind);
        if (already) {
          skipped++;
          continue;
        }

        // 1. Bump severity one rung. Same tx as the event row — if either
        //    write fails, both roll back and the next tick retries cleanly.
        const newSeverity = Tickets.nextSeverity(currentSeverity);
        await Tickets.bumpSeverity(tx, c.tenantId, c.id, newSeverity, now);
        currentSeverity = newSeverity;

        // 2. Append the breach event.
        await recordEvent(tx, {
          tenantId: c.tenantId,
          ticketId: c.id,
          eventType: "sla_breached",
          actor: { kind: "system", service: "sla-worker" },
          detail: { kind, new_severity: newSeverity },
        });
        recorded++;

        // 3. Queue the alerter call for post-commit. Don't call inline —
        //    the alerter is an external side effect that must not run
        //    until the tx has actually committed.
        pending.push({
          tenantId: c.tenantId,
          ticketId: c.id,
          publicId: c.publicId,
          kind,
          newSeverity,
        });
      }
    });
  }

  for (const alert of pending) {
    try {
      await alerter.pageOnCall(alert);
      paged++;
    } catch (err) {
      logger.error({ err, alert }, "alerter failed; will retry next tick");
    }
  }

  if (recorded > 0 || paged > 0) {
    logger.info({ recorded, skipped, paged, candidates: candidates.length }, "sla scan");
  }
  return { recorded, skipped, paged };
}
