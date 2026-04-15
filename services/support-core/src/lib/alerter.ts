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

/**
 * Production-ready alerter stub. POSTs the alert payload as JSON to a
 * configurable webhook URL (PagerDuty, Slack incoming webhook, Opsgenie,
 * etc.). On HTTP error the throw propagates to the SLA worker's catch
 * block, which logs and retries on the next tick.
 */
export class WebhookAlerter implements Alerter {
  constructor(private readonly webhookUrl: string) {}

  async pageOnCall(alert: BreachAlert): Promise<void> {
    const res = await fetch(this.webhookUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        event: "sla_breach",
        tenant_id: alert.tenantId,
        ticket_id: alert.ticketId,
        public_id: alert.publicId,
        breach_kind: alert.kind,
        new_severity: alert.newSeverity,
        timestamp: new Date().toISOString(),
      }),
    });

    if (!res.ok) {
      const body = await res.text().catch(() => "<unreadable>");
      throw new Error(
        `WebhookAlerter: POST ${this.webhookUrl} returned ${res.status}: ${body}`,
      );
    }
  }
}
