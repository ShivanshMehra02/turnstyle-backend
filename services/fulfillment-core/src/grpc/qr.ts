// Ticket QR JWT signing. Tiny home-rolled HS256 — we don't want to
// pull in jsonwebtoken just for this and we don't want to share key
// material with the auth-gateway verifier path.
//
// The QR payload the buyer's wallet renders is a compact JWT
// `header.payload.signature` carrying { ticket_id, event_id, scan_code }.
// On scan, scanner-ingest forwards `scan_code` to fulfillment, which
// hashes it and looks up the ticket. The JWT is just a tamper-evident
// envelope — the scan_code is the actual secret.

import crypto from "crypto";
import env from "../config/env";

const HEADER_B64 = Buffer.from('{"alg":"HS256","typ":"JWT"}').toString(
  "base64url"
);

export interface QrClaims {
  ticket_id: string;
  event_id: string;
  scan_code: string;
}

export function signTicketQr(claims: QrClaims): string {
  const payload = Buffer.from(JSON.stringify(claims)).toString("base64url");
  const signingInput = `${HEADER_B64}.${payload}`;
  const sig = crypto
    .createHmac("sha256", env.TICKET_QR_HMAC_SECRET)
    .update(signingInput)
    .digest("base64url");
  return `${signingInput}.${sig}`;
}

export function verifyTicketQr(token: string): QrClaims | null {
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [h, p, s] = parts;
  const expected = crypto
    .createHmac("sha256", env.TICKET_QR_HMAC_SECRET)
    .update(`${h}.${p}`)
    .digest("base64url");
  // Constant-time compare to avoid signature-oracle timing.
  if (
    s!.length !== expected.length ||
    !crypto.timingSafeEqual(Buffer.from(s!), Buffer.from(expected))
  ) {
    return null;
  }
  try {
    return JSON.parse(Buffer.from(p!, "base64url").toString()) as QrClaims;
  } catch {
    return null;
  }
}
