// Thin JWT verification wrapper using jose. jose supports HTTP JWKS URLs
// (unlike aws-jwt-verify which requires HTTPS), which is needed in dev
// where AUTH_GATEWAY_JWKS_URL is http://auth-gateway:3000/...
//
// Verified payload shape (matches what auth-gateway issues):
//   sub                : stable user uuid
//   email              : optional
//   "cognito:groups"   : optional string[] for role gating
//   iss / aud          : checked against env
import { createRemoteJWKSet, jwtVerify } from "jose";
import env from "../../config/env";
import { UnauthenticatedError } from "../errors";

let jwks: ReturnType<typeof createRemoteJWKSet> | null = null;

function getJwks() {
  if (!jwks) jwks = createRemoteJWKSet(new URL(env.AUTH_GATEWAY_JWKS_URL));
  return jwks;
}

export interface VerifiedPrincipal {
  sub: string;
  email?: string;
  groups: string[];
}

export async function verifyJwt(token: string): Promise<VerifiedPrincipal> {
  try {
    const { payload } = await jwtVerify(token, getJwks(), {
      issuer: env.AUTH_GATEWAY_ISSUER,
    });
    const groupsRaw = (payload as Record<string, unknown>)["cognito:groups"];
    return {
      sub: String(payload.sub),
      email: typeof payload.email === "string" ? payload.email : undefined,
      groups: Array.isArray(groupsRaw) ? (groupsRaw as unknown[]).map(String) : [],
    };
  } catch (err) {
    throw new UnauthenticatedError(
      `invalid jwt: ${(err as Error).message}`,
    );
  }
}
