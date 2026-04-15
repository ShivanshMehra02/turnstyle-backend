// Integration test for VenueQueryService.IsSectionInUse.
//
// Boots the real box-office gRPC server (via buildServer) against the
// live Postgres, then dials it with a plain gRPC client and asserts:
//   * seeded section 33333333...333 (referenced by event_tier_sections)  → in_use=true
//   * seeded section 33333333...334 (not referenced)                     → in_use=false
//   * a random UUID with no rows                                         → in_use=false
//
// REQUIRES: a live Postgres reachable via $DATABASE_URL with the
// standard seed applied.

import { test, expect, beforeAll, afterAll, describe } from "bun:test";
import * as grpc from "@grpc/grpc-js";
import { loadSync } from "@grpc/proto-loader";
import { join } from "node:path";
import { buildServer } from "../../src/grpc/server";

const hasDb = !!process.env.DATABASE_URL && !process.env.SKIP_INTEGRATION;

const SECTION_IN_USE = "33333333-3333-3333-3333-333333333333";
const SECTION_NOT_IN_USE = "33333333-3333-3333-3333-333333333334";
const SECTION_UNKNOWN = "00000000-0000-0000-0000-000000000abc";

function loadClient(addr: string): any {
  const PROTO_DIR = join(import.meta.dir, "../../proto");
  const def = loadSync(join(PROTO_DIR, "server/venue_query.proto"), {
    keepCase: true,
    longs: String,
    enums: String,
    defaults: true,
    oneofs: true,
    includeDirs: [
      join(PROTO_DIR, "common"),
      join(PROTO_DIR, "client"),
      join(PROTO_DIR, "server"),
    ],
  });
  const pkg = grpc.loadPackageDefinition(def) as any;
  const Ctor = pkg.turnstyle.venue_query.v1.VenueQueryService;
  return new Ctor(addr, grpc.credentials.createInsecure());
}

function call(client: any, sectionId: string): Promise<{ in_use: boolean }> {
  return new Promise((resolve, reject) => {
    client.IsSectionInUse(
      { section_id: sectionId },
      (err: grpc.ServiceError | null, res: { in_use: boolean }) => {
        if (err) reject(err);
        else resolve(res);
      },
    );
  });
}

describe.if(hasDb)("VenueQueryService.IsSectionInUse", () => {
  let server: grpc.Server;
  let client: any;

  beforeAll(async () => {
    server = buildServer();
    const port: number = await new Promise((resolve, reject) => {
      server.bindAsync(
        "127.0.0.1:0",
        grpc.ServerCredentials.createInsecure(),
        (err, p) => (err ? reject(err) : resolve(p)),
      );
    });
    client = loadClient(`127.0.0.1:${port}`);
  });

  afterAll(async () => {
    client?.close();
    await new Promise<void>((resolve) => server.tryShutdown(() => resolve()));
  });

  test("returns true for a seeded section referenced by event_tier_sections", async () => {
    const res = await call(client, SECTION_IN_USE);
    expect(res.in_use).toBe(true);
  });

  test("returns false for a seeded section with no event_tier_sections row", async () => {
    const res = await call(client, SECTION_NOT_IN_USE);
    expect(res.in_use).toBe(false);
  });

  test("returns false for an unknown section id", async () => {
    const res = await call(client, SECTION_UNKNOWN);
    expect(res.in_use).toBe(false);
  });

  test("errors on missing section_id", async () => {
    // The handler throws on empty section_id; toGrpcError wraps it as
    // INTERNAL at the wire layer, so we just assert the RPC rejects.
    await expect(call(client, "")).rejects.toThrow();
  });
});
