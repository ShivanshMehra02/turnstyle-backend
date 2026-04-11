import { describe, expect, test } from "bun:test";
import {
  pickBehaviour,
  planBehaviour,
  BEHAVIOURS,
} from "@/lib/behaviours";

describe("pickBehaviour", () => {
  test("explicit values pass through", () => {
    expect(pickBehaviour("deterministic_success")).toBe("deterministic_success");
    expect(pickBehaviour("webhook_flake")).toBe("webhook_flake");
  });
  test("unknown / missing → random", () => {
    expect(pickBehaviour(undefined)).toBe("random");
    expect(pickBehaviour("nope")).toBe("random");
  });
});

describe("planBehaviour", () => {
  test("deterministic_success", () => {
    const p = planBehaviour("deterministic_success");
    expect(p.outcome).toBe("succeeded");
    expect(p.immediateStatus).toBe("succeeded");
    expect(p.webhookFlakeAttempts).toBe(0);
  });
  test("deterministic_failure", () => {
    expect(planBehaviour("deterministic_failure").outcome).toBe("failed");
  });
  test("pending_then_resolve goes through processing", () => {
    const p = planBehaviour("pending_then_resolve");
    expect(p.immediateStatus).toBe("processing");
    expect(p.outcome).toBe("pending");
    expect(p.delayMs).toBeGreaterThan(0);
  });
  test("webhook_flake forces retries", () => {
    expect(planBehaviour("webhook_flake").webhookFlakeAttempts).toBe(2);
  });
  test("random resolves to a concrete plan", () => {
    for (let i = 0; i < 20; i++) {
      const p = planBehaviour("random");
      expect(["succeeded", "failed", "pending"]).toContain(p.outcome);
    }
  });
  test("BEHAVIOURS list is closed", () => {
    expect(BEHAVIOURS.length).toBe(6);
  });
});
