// Password-reset token mint. Same shape as refresh tokens: 32 random
// bytes, base64url-encoded plaintext sent to the user via email; only
// the sha256 hash is stored. The plaintext is the secret — once it's
// out of memory here it never comes back.
import { randomBytes } from 'node:crypto';
import { sha256Hex } from './tokens';

export const RESET_TOKEN_TTL_SECONDS = 60 * 60; // 1h

export interface MintedResetToken {
  plaintext: string;
  hash: string;
  expiresAt: Date;
}

export function mintResetToken(): MintedResetToken {
  const plaintext = randomBytes(32).toString('base64url');
  const hash = sha256Hex(plaintext);
  const expiresAt = new Date(Date.now() + RESET_TOKEN_TTL_SECONDS * 1000);
  return { plaintext, hash, expiresAt };
}
