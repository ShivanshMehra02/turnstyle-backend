// Thin wrapper around aws-jwt-verify. The verifier instance caches JWKS
// keys in-process — auth-gateway is the issuer, support-core never makes a
// JWKS fetch on the hot path after warm-up.
//
// Verified payload shape (matches what auth-gateway issues — see
// services/auth-gateway/src/db/init.ts header notes):
//   sub                : stable user uuid
//   email
//   "cognito:groups"   : optional string[] for role gating
//   iss / aud          : checked by aws-jwt-verify against env
import { JwtRsaVerifier } from "aws-jwt-verify";
import env from "../../config/env";
import { UnauthenticatedError } from "../errors";

let verifier: ReturnType<typeof JwtRsaVerifier.create> | null = null;

function getVerifier() {
  if (!verifier) {
    verifier = JwtRsaVerifier.create({
      issuer: env.AUTH_GATEWAY_JWKS_URL.replace(/\/.well-known\/jwks\.json$/, ""),
      audience: null,
      jwksUri: env.AUTH_GATEWAY_JWKS_URL,
    });
  }
  return verifier;
}

export interface VerifiedPrincipal {
  sub: string;
  email?: string;
  groups: string[];
}

export async function verifyJwt(token: string): Promise<VerifiedPrincipal> {
  try {
    const payload = await getVerifier().verify(token);
    return {
      sub: String(payload.sub),
      email: typeof payload.email === "string" ? payload.email : undefined,
      groups: Array.isArray((payload as { "cognito:groups"?: unknown })["cognito:groups"])
        ? ((payload as { "cognito:groups": unknown[] })["cognito:groups"].map(String))
        : [],
    };
  } catch (err) {
    throw new UnauthenticatedError(
      `invalid jwt: ${(err as Error).message}`,
    );
  }
}
