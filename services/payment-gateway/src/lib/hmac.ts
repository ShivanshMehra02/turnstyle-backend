// Stripe-shaped webhook signing.
//
// Header format: `t=<unix>,v1=<hex>` where the hex is HMAC-SHA256 over the
// string `<unix>.<raw body>` using the endpoint's signing secret. The
// receiver reconstructs the same string and compares signatures with a
// constant-time check, then rejects requests whose timestamp is too old
// (replay protection).
import { createHmac, timingSafeEqual } from "node:crypto";

export function signWebhook(
  secret: string,
  timestampSec: number,
  rawBody: string,
): string {
  const payload = `${timestampSec}.${rawBody}`;
  const sig = createHmac("sha256", secret).update(payload).digest("hex");
  return `t=${timestampSec},v1=${sig}`;
}

export function verifyWebhook(
  secret: string,
  header: string,
  rawBody: string,
  toleranceSec = 300,
): boolean {
  const parts = Object.fromEntries(
    header.split(",").map((kv) => {
      const i = kv.indexOf("=");
      return [kv.slice(0, i), kv.slice(i + 1)];
    }),
  );
  const t = Number(parts.t);
  const v1 = parts.v1;
  if (!t || !v1) return false;
  const now = Math.floor(Date.now() / 1000);
  if (Math.abs(now - t) > toleranceSec) return false;
  const expected = createHmac("sha256", secret)
    .update(`${t}.${rawBody}`)
    .digest("hex");
  const a = Buffer.from(v1, "hex");
  const b = Buffer.from(expected, "hex");
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}
