import { describe, expect, test } from "bun:test";
import { signWebhook, verifyWebhook } from "@/lib/hmac";

describe("hmac", () => {
  test("sign is deterministic", () => {
    const a = signWebhook("secret", 1000, "{}");
    const b = signWebhook("secret", 1000, "{}");
    expect(a).toBe(b);
    expect(a).toMatch(/^t=1000,v1=[a-f0-9]{64}$/);
  });

  test("verify roundtrip", () => {
    const ts = Math.floor(Date.now() / 1000);
    const header = signWebhook("s3cret", ts, '{"x":1}');
    expect(verifyWebhook("s3cret", header, '{"x":1}')).toBe(true);
  });

  test("verify rejects tampered body", () => {
    const ts = Math.floor(Date.now() / 1000);
    const header = signWebhook("s3cret", ts, '{"x":1}');
    expect(verifyWebhook("s3cret", header, '{"x":2}')).toBe(false);
  });

  test("verify rejects stale timestamp", () => {
    const header = signWebhook("s3cret", 1000, "body");
    expect(verifyWebhook("s3cret", header, "body")).toBe(false);
  });

  test("verify rejects wrong secret", () => {
    const ts = Math.floor(Date.now() / 1000);
    const header = signWebhook("s3cret", ts, "body");
    expect(verifyWebhook("other", header, "body")).toBe(false);
  });
});
