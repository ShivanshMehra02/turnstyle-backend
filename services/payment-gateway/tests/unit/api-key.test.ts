// Pure-function unit tests for the auth-key parser. The DB-touching
// half of `requireSecretKey` is exercised in tests/integration/api-key.test.ts.
import { describe, expect, test } from "bun:test";
import { parseSecretKey } from "@/http/middleware/auth";

describe("parseSecretKey", () => {
  test("accepts a Bearer secret key", () => {
    expect(parseSecretKey("Bearer sk_test_abc")).toBe("sk_test_abc");
  });
  test("case-insensitive scheme", () => {
    expect(parseSecretKey("bearer sk_test_abc")).toBe("sk_test_abc");
  });
  test("rejects missing header", () => {
    expect(parseSecretKey(undefined)).toBeNull();
  });
  test("rejects non-Bearer scheme", () => {
    expect(parseSecretKey("Basic sk_test_abc")).toBeNull();
  });
  test("rejects publishable key on secret-only routes", () => {
    expect(parseSecretKey("Bearer pk_test_abc")).toBeNull();
  });
  test("rejects unprefixed token", () => {
    expect(parseSecretKey("Bearer something")).toBeNull();
  });
});
