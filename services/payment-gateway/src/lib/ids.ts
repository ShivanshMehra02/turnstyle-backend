// Stripe-shaped public id generators. Random base32 suffix per call.
import { randomBytes } from "node:crypto";

const ALPHABET = "abcdefghijklmnopqrstuvwxyz0123456789";

function suffix(len = 24): string {
  const bytes = randomBytes(len);
  let out = "";
  for (let i = 0; i < len; i++) out += ALPHABET[bytes[i]! % ALPHABET.length];
  return out;
}

export const newPaymentIntentId = () => `pi_test_${suffix()}`;
export const newChargeId = () => `ch_test_${suffix()}`;
export const newRefundId = () => `re_test_${suffix()}`;
export const newWebhookEventId = () => `evt_test_${suffix()}`;
export const newWebhookEndpointId = () => `we_test_${suffix()}`;
export const newAccountId = () => `acct_test_${suffix()}`;

// Stripe-shaped client secret. Format: <intent_public_id>_secret_<rand>.
// The hosted page URL embeds the public id; the client secret is the
// API-side handle that callers exchange for retrieval calls.
export const newClientSecret = (intentPublicId: string) =>
  `${intentPublicId}_secret_${suffix(16)}`;
