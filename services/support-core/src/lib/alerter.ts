// Pluggable alerter — invoked by the SLA sweeper when a breach lands. The
// dev impl just logs; production wires PagerDuty / Slack / whatever via the
// same interface. Keep the surface small: the sweeper has nothing useful to
// say beyond "this ticket breached this SLA kind in this tenant".
//
// Pluggability is the point. Tests inject a fake to assert call counts; the
// dev impl is a no-op-ish logger; prod swaps in the real adapter without
// touching the worker.
import { logger } from "./logging/logger";

export interface BreachAlert {
  tenantId: string;
  ticketId: string;
  publicId: string | null;
  kind: "ack" | "resolve";
  newSeverity: string;
}

export interface Alerter {
  pageOnCall(alert: BreachAlert): Promise<void>;
}

export class LoggingAlerter implements Alerter {
  async pageOnCall(alert: BreachAlert): Promise<void> {
    logger.warn({ alert }, "[sla-alerter] would page on-call");
  }
}
