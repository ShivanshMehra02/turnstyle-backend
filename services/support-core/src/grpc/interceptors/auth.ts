// Auth gate. Two principal kinds:
//
//   user principal     : Authorization: Bearer <jwt> verified via auth-gateway JWKS
//   service principal  : x-service-token: <shared-secret> + x-caller-service: <name>
//
// Service principals bypass JWT entirely; they are how box-office /
// fulfillment-core / identity-core call us. Treat the shared secret as a
// dev convenience — production should use mTLS at the mesh layer instead,
// or rotated short-lived tokens. Either way, this single chokepoint is
// where you'd swap it.
import type { Metadata } from "@grpc/grpc-js";
import env from "../../config/env";
import { UnauthenticatedError } from "../../lib/errors";
import { verifyJwt, type VerifiedPrincipal } from "../../lib/auth/jwt";
import { getBearer, getCallerService, getServiceToken } from "../utils/metadata";

export type Principal =
  | { kind: "user"; user: VerifiedPrincipal }
  | { kind: "service"; service: string };

export async function authenticate(md: Metadata): Promise<Principal> {
  const serviceToken = getServiceToken(md);
  if (serviceToken) {
    if (serviceToken !== env.SERVICE_SHARED_SECRET) {
      throw new UnauthenticatedError("invalid service token");
    }
    const service = getCallerService(md);
    if (!service) {
      throw new UnauthenticatedError("missing x-caller-service");
    }
    return { kind: "service", service };
  }
  const token = getBearer(md);
  if (!token) {
    throw new UnauthenticatedError("missing credentials");
  }
  const user = await verifyJwt(token);
  return { kind: "user", user };
}
