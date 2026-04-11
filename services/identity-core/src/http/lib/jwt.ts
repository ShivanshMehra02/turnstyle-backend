// JWT verification using jose (same library box-office uses).
// aws-jwt-verify's JwtRsaVerifier rejects http: JWKS URLs which
// breaks in dev where AUTH_GATEWAY_JWKS_URL is http://auth-gateway:3000.

import { createRemoteJWKSet, jwtVerify } from 'jose';
import env from '@env';

export interface VerifiedPrincipal {
  sub: string;
  kind: 'staff' | 'buyer' | 'unknown';
  groups: string[];
  email?: string;
  raw: Record<string, unknown>;
}

let jwks: ReturnType<typeof createRemoteJWKSet> | null = null;

function getJwks() {
  if (jwks) return jwks;
  jwks = createRemoteJWKSet(new URL(env.AUTH_GATEWAY_JWKS_URL));
  return jwks;
}

export async function verifyJwt(token: string): Promise<VerifiedPrincipal> {
  const { payload } = await jwtVerify(token, getJwks(), {
    issuer: env.JWT_ISSUER,
    audience: env.JWT_AUDIENCE,
  });
  const groupsRaw = (payload as any)['cognito:groups'];
  const groups = Array.isArray(groupsRaw) ? groupsRaw.map(String) : [];
  const kindRaw = (payload as any)['cognito:user_kind'];
  const kind: VerifiedPrincipal['kind'] =
    kindRaw === 'staff' || kindRaw === 'buyer' ? kindRaw : 'unknown';
  return {
    sub: String(payload.sub),
    kind,
    groups,
    email: typeof payload.email === 'string' ? payload.email : undefined,
    raw: payload as Record<string, unknown>,
  };
}
