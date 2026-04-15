// Thin VenueQueryService client wrapper. box-office is the only
// receiver — identity-core calls it when it needs to check whether a
// section is referenced by any event (the `event_tier_sections` table
// lives on box-office, not here).
//
// URL resolution is per-call (via process.env) so integration mocks
// can override the endpoint after the module graph has loaded, matching
// the pattern in sync.client.ts.

import * as grpc from '@grpc/grpc-js';
import { getVenueQueryServiceClient } from '../proto-loader';
import env from '../../config/env';

const clientCache = new Map<string, grpc.Client>();

function getClient(): any {
  const url = process.env.BOX_OFFICE_GRPC_URL;
  if (!url) throw new Error('missing env var BOX_OFFICE_GRPC_URL');
  const cached = clientCache.get(url);
  if (cached) return cached;
  const Ctor = getVenueQueryServiceClient();
  const client = new Ctor(url, grpc.credentials.createInsecure());
  clientCache.set(url, client);
  return client;
}

function buildServiceMetadata(): grpc.Metadata {
  const md = new grpc.Metadata();
  md.set('x-service-token', env.SERVICE_SHARED_SECRET);
  md.set('x-caller-service', 'identity-core');
  return md;
}

function callUnary<TReq, TRes>(client: any, method: string, req: TReq): Promise<TRes> {
  return new Promise((resolve, reject) => {
    client[method](req, buildServiceMetadata(), (err: grpc.ServiceError | null, res: TRes) => {
      if (err) return reject(err);
      resolve(res);
    });
  });
}

export async function isSectionInUse(sectionId: string): Promise<boolean> {
  const client = getClient();
  const res: any = await callUnary(client, 'IsSectionInUse', { section_id: sectionId });
  return Boolean(res?.in_use);
}

export function closeVenueQueryClients(): void {
  for (const c of clientCache.values()) c.close();
  clientCache.clear();
}
