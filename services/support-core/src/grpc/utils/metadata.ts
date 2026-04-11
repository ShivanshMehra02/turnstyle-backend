// Typed getters for known gRPC metadata headers.
import type { Metadata } from "@grpc/grpc-js";

export function getBearer(md: Metadata): string | null {
  const v = md.get("authorization")[0];
  if (typeof v !== "string") return null;
  if (!v.toLowerCase().startsWith("bearer ")) return null;
  return v.slice(7).trim();
}

export function getServiceToken(md: Metadata): string | null {
  const v = md.get("x-service-token")[0];
  return typeof v === "string" ? v : null;
}

export function getCallerService(md: Metadata): string | null {
  const v = md.get("x-caller-service")[0];
  return typeof v === "string" ? v : null;
}
