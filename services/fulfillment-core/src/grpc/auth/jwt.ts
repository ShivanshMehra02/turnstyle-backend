// Lazy JWT verifier using jose. jose supports HTTP JWKS URLs (unlike
// aws-jwt-verify which requires HTTPS), which is needed in dev where
// AUTH_GATEWAY_JWKS_URL is http://auth-gateway:3000/...

import env from "../../config/env";

// jose is ESM-only; defer the import so Jest (which uses CJS) doesn't
// try to parse it at module-load time. In test mode verifyJwt returns
// early before hitting the dynamic import, so tests work without a
// transform for jose.
let joseModule: typeof import("jose") | null = null;
let jwks: ReturnType<typeof import("jose").createRemoteJWKSet> | null = null;

async function getJwks() {
  if (!joseModule) joseModule = await import("jose");
  if (!jwks) jwks = joseModule.createRemoteJWKSet(new URL(env.AUTH_GATEWAY_JWKS_URL));
  return { jwks, jose: joseModule };
}

/** Verify the bearer token against the auth-gateway JWKS.
 *  Returns the decoded payload so callers CAN use it for additional
 *  validation if needed, or null in test mode. */
export async function verifyJwt(token: string): Promise<unknown> {
  // In test mode, integration tests inject RequestContext directly on
  // the gRPC call without fronting a real JWT. The e2e suite (which
  // runs against the real stack) exercises JWT verification end-to-end.
  if (env.NODE_ENV === "test") return null;
  const { jwks: keys, jose } = await getJwks();
  return jose.jwtVerify(token, keys, {
    issuer: env.AUTH_GATEWAY_ISSUER,
  });
}
