// Lazy JWT verifier wrapping aws-jwt-verify against the auth-gateway
// JWKS. Disabled in NODE_ENV=test so unit/integration suites don't
// need a live JWKS endpoint.

import env from "../../config/env";

let verifier: { verify: (t: string) => Promise<unknown> } | null = null;

async function getVerifier() {
  if (verifier) return verifier;
  // Defer require so tests don't hit the network at module load.
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { CognitoJwtVerifier } = require("aws-jwt-verify");
  verifier = CognitoJwtVerifier.create({
    jwksUri: env.AUTH_GATEWAY_JWKS_URL,
    tokenUse: "access",
    clientId: null,
  });
  return verifier!;
}

export async function verifyJwt(token: string): Promise<void> {
  if (env.NODE_ENV === "test") return;
  const v = await getVerifier();
  await v.verify(token);
}
