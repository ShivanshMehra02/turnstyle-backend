// Buyer JWT validation via jose + auth-gateway JWKS. jose supports HTTP
// JWKS URLs (unlike aws-jwt-verify which requires HTTPS), which is
// needed for dev where auth-gateway runs on plain HTTP.
//
// In dev/test the fallback also accepts a "dev.<base64-json>" token so
// unit tests don't need a running auth-gateway.

import { createRemoteJWKSet, jwtVerify } from "jose";
import env from "@env";

export interface BuyerClaims {
  tenantId: string;
  userId: string;
  buyerId: string;
}

let jwks: ReturnType<typeof createRemoteJWKSet> | null = null;

function getJWKS() {
  if (jwks) return jwks;
  jwks = createRemoteJWKSet(new URL(env.AUTH_GATEWAY_JWKS_URL!));
  return jwks;
}

export async function verifyBuyerJwt(token: string): Promise<BuyerClaims> {
  // Real JWT verification via JWKS when the URL is configured
  if (env.AUTH_GATEWAY_JWKS_URL) {
    const { payload } = await jwtVerify(token, getJWKS(), {
      issuer: env.AUTH_GATEWAY_ISSUER ?? "https://auth.turnstyle.local",
      audience: env.AUTH_GATEWAY_AUDIENCE ?? "turnstyle",
    });
    const sub = String(payload.sub);
    // Buyers are global — they don't carry tenant_id in the token.
    // The tenant context comes from the request body (e.g. the order's
    // tenantId). We extract it from cognito:groups if present, otherwise
    // leave it empty and let the route handler supply it.
    const groups = Array.isArray(payload["cognito:groups"])
      ? (payload["cognito:groups"] as string[])
      : [];
    const tenantEntry = groups.find((g: string) => g.startsWith("tenant:"));
    const tenantId = tenantEntry ? (tenantEntry.split(":")[1] ?? "") : "";
    const userId = sub ?? "";
    return { tenantId, userId, buyerId: userId };
  }

  // Dev fallback: accept "dev.<base64-json>" tokens
  if (env.NODE_ENV !== "production" && token.startsWith("dev.")) {
    const json = Buffer.from(token.slice(4), "base64").toString("utf8");
    const parsed = JSON.parse(json) as Record<string, string>;
    if (!parsed.tenant_id || !parsed.buyer_id || !parsed.user_id) {
      throw new Error("dev token missing required claims");
    }
    return {
      tenantId: parsed.tenant_id,
      userId: parsed.user_id,
      buyerId: parsed.buyer_id,
    };
  }

  throw new Error("invalid token format");
}

export function makeDevToken(claims: BuyerClaims): string {
  const body = Buffer.from(
    JSON.stringify({
      tenant_id: claims.tenantId,
      user_id: claims.userId,
      buyer_id: claims.buyerId,
    }),
  ).toString("base64");
  return `dev.${body}`;
}
