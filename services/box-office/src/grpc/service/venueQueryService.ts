// VenueQueryService: cross-service lookups that identity-core needs but
// cannot answer locally because the relevant tables (event_tier_sections)
// live in box-office's database. Runs with the owner role because the
// question ("is this section referenced by any event, in any tenant?")
// legitimately spans tenants.

import * as grpc from "@grpc/grpc-js";
import { sql } from "drizzle-orm";
import { withOwner } from "../../db";
import { loadProto, getService } from "../utils/proto-loader";
import { toGrpcError } from "../utils/errors";

const venueQueryPkg = loadProto("server/venue_query.proto");
const VenueQuerySvc = getService(
  venueQueryPkg,
  "turnstyle.venue_query.v1.VenueQueryService",
);

async function isSectionInUse(call: any, cb: any) {
  try {
    const sectionId: string | undefined = call.request?.section_id;
    if (!sectionId) throw new Error("section_id required");
    const inUse = await withOwner(async (tx) => {
      const rows = await tx.execute(sql`
        SELECT 1 FROM event_tier_sections WHERE section_id = ${sectionId} LIMIT 1
      `);
      return (rows as unknown as Array<unknown>).length > 0;
    });
    cb(null, { in_use: inUse });
  } catch (err) {
    cb(toGrpcError(err));
  }
}

export function registerVenueQueryService(server: grpc.Server): void {
  server.addService(VenueQuerySvc.service, {
    IsSectionInUse: isSectionInUse,
  });
}
