// Unit: Idempotency-Key header parsing.
//
// REST adaptation of the post-bootstrap prompt's
// `idempotency-key.test.ts`. The actual replay lookup is exercised by
// tests/integration/payment-intent-flow.test.ts ("idempotency replay")
// against a real DB; this file just locks the header parser rules so a
// future change to validation can't silently regress.
import { describe, expect, test } from "bun:test";
import {
  MAX_IDEMPOTENCY_KEY_LENGTH,
  parseIdempotencyKey,
} from "@/lib/idempotency";

describe("parseIdempotencyKey", () => {
  test("returns null for missing header", () => {
    expect(parseIdempotencyKey(undefined)).toBeNull();
    expect(parseIdempotencyKey(null)).toBeNull();
  });

  test("returns null for empty / whitespace-only header", () => {
    expect(parseIdempotencyKey("")).toBeNull();
    expect(parseIdempotencyKey("   ")).toBeNull();
    expect(parseIdempotencyKey("\t\n")).toBeNull();
  });

  test("returns the trimmed key for a normal value", () => {
    expect(parseIdempotencyKey("abc")).toBe("abc");
    expect(parseIdempotencyKey("  abc  ")).toBe("abc");
    expect(parseIdempotencyKey("order_123:attempt_1")).toBe("order_123:attempt_1");
  });

  test("preserves opaque-looking content (the gateway is not the parser)", () => {
    // Stripe-style: callers can put anything they want in the key. The
    // gateway is opaque about format — it's just a string lookup.
    expect(parseIdempotencyKey("UUID-v4-1234")).toBe("UUID-v4-1234");
    expect(parseIdempotencyKey("/weird/chars?and=more&%20")).toBe(
      "/weird/chars?and=more&%20",
    );
  });

  test("returns null for keys longer than the documented max", () => {
    const tooLong = "x".repeat(MAX_IDEMPOTENCY_KEY_LENGTH + 1);
    expect(parseIdempotencyKey(tooLong)).toBeNull();
  });

  test("accepts keys exactly at the documented max", () => {
    const justRight = "x".repeat(MAX_IDEMPOTENCY_KEY_LENGTH);
    expect(parseIdempotencyKey(justRight)).toBe(justRight);
  });

  test("max is the Stripe-documented value of 255", () => {
    // If this constant ever changes, update the README + the
    // architecture doc and review every call site.
    expect(MAX_IDEMPOTENCY_KEY_LENGTH).toBe(255);
  });
});
