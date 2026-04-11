import { test, expect, describe } from "bun:test";
import {
  signBody,
  signTimestampedBody,
  verifySignature,
  verifyTimestampedSignature,
  MAX_SKEW_SECONDS,
} from "../../src/lib/utils/hmac";

describe("plain signBody/verifySignature", () => {
  test("signBody is stable", () => {
    expect(signBody("hello", "secret")).toBe(signBody("hello", "secret"));
  });

  test("verifySignature accepts a valid sig", () => {
    const sig = signBody("payload", "shh");
    expect(verifySignature("payload", sig, "shh")).toBe(true);
  });

  test("verifySignature rejects a tampered body", () => {
    const sig = signBody("payload", "shh");
    expect(verifySignature("payloads", sig, "shh")).toBe(false);
  });

  test("verifySignature rejects the wrong secret", () => {
    const sig = signBody("payload", "shh");
    expect(verifySignature("payload", sig, "no")).toBe(false);
  });
});

describe("verifyTimestampedSignature", () => {
  const secret = "topsecret";
  const body = '{"event":"payment_intent.succeeded","id":"evt_1"}';
  const ts = 1_700_000_000;
  const sig = signTimestampedBody(body, ts, secret);

  test("happy path: matching ts + sig + body", () => {
    expect(
      verifyTimestampedSignature({ rawBody: body, signature: sig, timestamp: ts, secret, now: ts }),
    ).toEqual({ ok: true });
  });

  test("rejects bad signature", () => {
    expect(
      verifyTimestampedSignature({
        rawBody: body,
        signature: "deadbeef".repeat(8),
        timestamp: ts,
        secret,
        now: ts,
      }),
    ).toEqual({ ok: false, reason: "bad_signature" });
  });

  test("rejects tampered body even with right ts", () => {
    expect(
      verifyTimestampedSignature({
        rawBody: body + "x",
        signature: sig,
        timestamp: ts,
        secret,
        now: ts,
      }),
    ).toEqual({ ok: false, reason: "bad_signature" });
  });

  test("rejects timestamp skew greater than MAX_SKEW_SECONDS", () => {
    expect(
      verifyTimestampedSignature({
        rawBody: body,
        signature: sig,
        timestamp: ts,
        secret,
        now: ts + MAX_SKEW_SECONDS + 1,
      }),
    ).toEqual({ ok: false, reason: "skewed" });
    expect(
      verifyTimestampedSignature({
        rawBody: body,
        signature: sig,
        timestamp: ts,
        secret,
        now: ts - MAX_SKEW_SECONDS - 1,
      }),
    ).toEqual({ ok: false, reason: "skewed" });
  });

  test("accepts timestamp skew at the boundary", () => {
    expect(
      verifyTimestampedSignature({
        rawBody: body,
        signature: sig,
        timestamp: ts,
        secret,
        now: ts + MAX_SKEW_SECONDS,
      }),
    ).toEqual({ ok: true });
  });
});
