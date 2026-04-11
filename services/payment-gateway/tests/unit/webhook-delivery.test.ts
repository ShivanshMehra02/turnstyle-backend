// Unit tests for the webhook delivery worker's retry-policy decision.
// The full delivery loop (db + redis + http) is exercised in
// tests/integration/webhook-delivery.test.ts.
import { describe, expect, test } from "bun:test";
import { decideOutcome, MAX_ATTEMPTS } from "@/workers/decide";

describe("decideOutcome", () => {
  test("2xx → delivered", () => {
    expect(
      decideOutcome({ status: 200, attempt: 1, forceFail: false, networkError: false }),
    ).toBe("delivered");
    expect(
      decideOutcome({ status: 204, attempt: 3, forceFail: false, networkError: false }),
    ).toBe("delivered");
  });

  test("4xx → no_retry (permanent)", () => {
    expect(
      decideOutcome({ status: 400, attempt: 1, forceFail: false, networkError: false }),
    ).toBe("no_retry");
    expect(
      decideOutcome({ status: 404, attempt: 1, forceFail: false, networkError: false }),
    ).toBe("no_retry");
  });

  test("5xx → retry until cap, then dead", () => {
    expect(
      decideOutcome({ status: 500, attempt: 1, forceFail: false, networkError: false }),
    ).toBe("retry");
    expect(
      decideOutcome({
        status: 500,
        attempt: MAX_ATTEMPTS,
        forceFail: false,
        networkError: false,
      }),
    ).toBe("dead");
  });

  test("network error → retry until cap", () => {
    expect(
      decideOutcome({ status: 0, attempt: 2, forceFail: false, networkError: true }),
    ).toBe("retry");
    expect(
      decideOutcome({
        status: 0,
        attempt: MAX_ATTEMPTS,
        forceFail: false,
        networkError: true,
      }),
    ).toBe("dead");
  });

  test("forceFail (webhook_flake) overrides 2xx", () => {
    expect(
      decideOutcome({ status: 200, attempt: 1, forceFail: true, networkError: false }),
    ).toBe("retry");
    expect(
      decideOutcome({
        status: 200,
        attempt: MAX_ATTEMPTS,
        forceFail: true,
        networkError: false,
      }),
    ).toBe("dead");
  });
});
