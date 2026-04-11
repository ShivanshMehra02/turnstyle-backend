// Pure lookup table — no I/O. Just verifies the bump rules and the system
// category override.
import { describe, expect, test } from "bun:test";
import { slaDueDates, slaFor } from "../../src/lib/sla";

describe("slaFor", () => {
  test("low normal high urgent ordering: tighter as priority climbs", () => {
    const lo = slaFor("buyer_inquiry", "low");
    const no = slaFor("buyer_inquiry", "normal");
    const hi = slaFor("buyer_inquiry", "high");
    const ur = slaFor("buyer_inquiry", "urgent");
    expect(lo.ackMs).toBeGreaterThan(no.ackMs);
    expect(no.ackMs).toBeGreaterThan(hi.ackMs);
    expect(hi.ackMs).toBeGreaterThan(ur.ackMs);
  });

  test("system categories bump low/normal up to high", () => {
    const inquiry = slaFor("buyer_inquiry", "normal");
    const refund = slaFor("refund_failure", "normal");
    expect(refund.ackMs).toBeLessThan(inquiry.ackMs);
    // Bumped to 'high' explicitly
    expect(refund.ackMs).toEqual(slaFor("buyer_inquiry", "high").ackMs);
  });

  test("urgent stays urgent for system categories", () => {
    expect(slaFor("refund_failure", "urgent")).toEqual(
      slaFor("buyer_inquiry", "urgent"),
    );
  });
});

describe("slaDueDates", () => {
  test("computes future timestamps from now + lookup", () => {
    const now = new Date("2026-01-01T00:00:00Z");
    const { ackDueAt, resolveDueAt } = slaDueDates("buyer_inquiry", "normal", now);
    expect(ackDueAt.getTime()).toBeGreaterThan(now.getTime());
    expect(resolveDueAt.getTime()).toBeGreaterThan(ackDueAt.getTime());
  });
});
