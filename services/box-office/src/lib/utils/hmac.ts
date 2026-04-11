// HMAC verification for the payment-gateway webhook. The gateway signs
// `${timestamp}.${raw_body}` with a shared secret and ships the result
// in the `x-payment-signature` header alongside the timestamp in
// `x-payment-timestamp`. We MUST verify on the raw body, not on parsed
// JSON, because re-serializing changes whitespace and breaks the
// signature.
//
// Skew window: ±5 minutes. Anything outside is rejected even if the
// signature is otherwise valid — the cost of letting an attacker replay
// a stolen signed payload from yesterday is too high.

import { createHmac, timingSafeEqual } from "node:crypto";

export const MAX_SKEW_SECONDS = 5 * 60;

export function signBody(rawBody: string, secret: string): string {
  return createHmac("sha256", secret).update(rawBody).digest("hex");
}

export function signTimestampedBody(
  rawBody: string,
  timestamp: number,
  secret: string,
): string {
  return signBody(`${timestamp}.${rawBody}`, secret);
}

export function verifySignature(
  rawBody: string,
  signature: string,
  secret: string,
): boolean {
  const expected = signBody(rawBody, secret);
  if (expected.length !== signature.length) return false;
  try {
    return timingSafeEqual(Buffer.from(expected), Buffer.from(signature));
  } catch {
    return false;
  }
}

export interface VerifyTimestampedArgs {
  rawBody: string;
  signature: string;
  timestamp: number;
  secret: string;
  now?: number; // seconds since epoch; default Date.now()/1000. Tests inject this.
}

// Returns one of:
//   { ok: true }
//   { ok: false, reason: 'bad_signature' | 'skewed' }
export function verifyTimestampedSignature(
  args: VerifyTimestampedArgs,
): { ok: true } | { ok: false; reason: "bad_signature" | "skewed" } {
  const now = args.now ?? Math.floor(Date.now() / 1000);
  if (Math.abs(now - args.timestamp) > MAX_SKEW_SECONDS) {
    return { ok: false, reason: "skewed" };
  }
  const expected = signTimestampedBody(args.rawBody, args.timestamp, args.secret);
  if (expected.length !== args.signature.length) {
    return { ok: false, reason: "bad_signature" };
  }
  try {
    const eq = timingSafeEqual(Buffer.from(expected), Buffer.from(args.signature));
    return eq ? { ok: true } : { ok: false, reason: "bad_signature" };
  } catch {
    return { ok: false, reason: "bad_signature" };
  }
}
