// JWT issuance and refresh-token minting.
//
// Tokens are byte-compatible with AWS Cognito's shape: every
// downstream service verifies them with `aws-jwt-verify` pointed at
// our /.well-known/jwks.json. The shape is what makes the
// "swap for real Cognito" property hold — keep it pinned.
//
// Refresh tokens are NOT JWTs. They're 32 random bytes encoded
// base64url; we store sha256(token) in the sessions table and the
// plaintext lives only in the caller's wallet / browser.
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { SignJWT, importPKCS8 } from 'jose';
import env from '../config/env';
import { getActiveSigningKey } from './keys';

export const ACCESS_TOKEN_TTL_SECONDS = 60 * 60; // 1h
export const REFRESH_TOKEN_TTL_SECONDS = 60 * 60 * 24 * 30; // 30d

export interface AccessTokenInput {
  sub: string;
  groups: string[];
  kind: 'staff' | 'buyer';
}

export interface SignedAccessToken {
  token: string;
  expiresIn: number;
}

export async function signAccessToken(
  input: AccessTokenInput,
): Promise<SignedAccessToken> {
  const key = await getActiveSigningKey();
  const privateKey = await importPKCS8(key.privatePem, key.alg);
  const now = Math.floor(Date.now() / 1000);
  const token = await new SignJWT({
    'cognito:groups': input.groups,
    'cognito:user_kind': input.kind,
    token_use: 'access',
  })
    .setProtectedHeader({ alg: key.alg, kid: key.kid, typ: 'JWT' })
    .setIssuer(env.JWT_ISSUER)
    .setAudience(env.JWT_AUDIENCE)
    .setSubject(input.sub)
    .setIssuedAt(now)
    .setExpirationTime(now + ACCESS_TOKEN_TTL_SECONDS)
    .setJti(randomUUID())
    .sign(privateKey);
  return { token, expiresIn: ACCESS_TOKEN_TTL_SECONDS };
}

export interface MintedRefreshToken {
  plaintext: string;
  hash: string;
  expiresAt: Date;
}

export function mintRefreshToken(): MintedRefreshToken {
  const plaintext = randomBytes(32).toString('base64url');
  const hash = sha256Hex(plaintext);
  const expiresAt = new Date(Date.now() + REFRESH_TOKEN_TTL_SECONDS * 1000);
  return { plaintext, hash, expiresAt };
}

export function sha256Hex(input: string): string {
  return createHash('sha256').update(input).digest('hex');
}
