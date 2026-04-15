// Thin TenantSyncService client wrappers, one per downstream receiver.
// The provisioning saga walks these in the order defined in
// SYNC_CHAIN (support-core first).
//
// URL resolution is per-call (via process.env), not import-time. This
// is what lets the integration mocks under tests/mocks/ override the
// receiver URL after the application code has been imported. The
// client cache is keyed by URL, so changing the env causes the next
// call to construct a fresh client against the new endpoint. In
// production both lookups resolve to the same value, so the cost is
// one map lookup per RPC.

import * as grpc from '@grpc/grpc-js';
import { getSyncServiceClient } from '../proto-loader';
import type { RequestContext } from '@/middlewares/with-rls-context';
import env from '../../config/env';

export type SyncOutcome = 'APPLIED' | 'NOOP_STALE' | 'PARENT_MISSING';

export interface SyncAck {
  outcome: SyncOutcome;
  local_version: number;
}

const RECEIVER_ENV_VAR: Record<string, string> = {
  'support-core': 'SUPPORT_CORE_GRPC_URL',
  'box-office': 'BOX_OFFICE_GRPC_URL',
  'fulfillment-core': 'FULFILLMENT_CORE_GRPC_URL',
  'scanner-ingest': 'SCANNER_INGEST_GRPC_URL',
};

// Keyed by URL, not by receiver name, so that flipping
// SUPPORT_CORE_GRPC_URL between tests gives a fresh client.
const clientCache = new Map<string, grpc.Client>();

function getClient(receiver: string): any {
  const envVar = RECEIVER_ENV_VAR[receiver];
  if (!envVar) throw new Error(`unknown sync receiver: ${receiver}`);
  const url = process.env[envVar];
  if (!url) throw new Error(`missing env var ${envVar}`);
  const cached = clientCache.get(url);
  if (cached) return cached;
  const Ctor = getSyncServiceClient();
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

interface TenantProjection {
  tenant_id: string;
  display_name: string;
  slug: string;
  status: string;
  version: number;
  updated_at: { seconds: number; nanos: number };
}

function toTimestamp(d: Date): { seconds: number; nanos: number } {
  const ms = d.getTime();
  return { seconds: Math.floor(ms / 1000), nanos: (ms % 1000) * 1e6 };
}

export async function syncTenant(
  receiver: string,
  ctx: RequestContext,
  tenant: {
    id: string;
    name: string;
    slug: string;
    status: string;
    version: number;
    updated_at: Date;
  },
): Promise<SyncAck> {
  const client = getClient(receiver);
  const projection: TenantProjection = {
    tenant_id: tenant.id,
    display_name: tenant.name,
    slug: tenant.slug,
    status: tenant.status,
    version: tenant.version,
    updated_at: toTimestamp(tenant.updated_at),
  };
  const res: any = await callUnary(client, 'SyncTenant', { ctx, tenant: projection });
  return res.ack as SyncAck;
}

export async function syncMembership(
  receiver: string,
  ctx: RequestContext,
  m: {
    id: string;
    tenant_id: string;
    user_id: string;
    role: string;
    version: number;
    revoked: boolean;
  },
): Promise<SyncAck> {
  const client = getClient(receiver);
  const projection = {
    membership_id: m.id,
    tenant_id: m.tenant_id,
    user_id: m.user_id,
    roles: [m.role],
    version: m.version,
    revoked: m.revoked,
  };
  const res: any = await callUnary(client, 'SyncMembership', { ctx, membership: projection });
  return res.ack as SyncAck;
}

export async function syncBuyer(
  receiver: string,
  ctx: RequestContext,
  b: { id: string; email: string; display_name: string; auth_id: string; version: number },
): Promise<SyncAck> {
  const client = getClient(receiver);
  const projection = {
    buyer_id: b.id,
    email: b.email,
    display_name: b.display_name,
    auth_id: b.auth_id,
    version: b.version,
  };
  const res: any = await callUnary(client, 'SyncBuyer', { ctx, buyer: projection });
  return res.ack as SyncAck;
}

export async function syncVenue(
  receiver: string,
  ctx: RequestContext,
  v: {
    id: string;
    name: string;
    slug: string;
    city: string;
    country: string;
    timezone: string;
    tenant_id: string | null;
    owner_type: string;
    version: number;
    updated_at: Date;
  },
): Promise<SyncAck> {
  const client = getClient(receiver);
  const projection = {
    venue_id: v.id,
    name: v.name,
    slug: v.slug,
    city: v.city,
    country: v.country,
    timezone: v.timezone,
    tenant_id: v.tenant_id ?? '',
    owner_type: v.owner_type,
    version: v.version,
    updated_at: toTimestamp(v.updated_at),
  };
  const res: any = await callUnary(client, 'SyncVenue', { ctx, venue: projection });
  return res.ack as SyncAck;
}

export async function syncSection(
  receiver: string,
  ctx: RequestContext,
  s: {
    id: string;
    venue_id: string;
    name: string;
    kind: string;
    capacity: number;
    version: number;
    updated_at: Date;
  },
): Promise<SyncAck> {
  const client = getClient(receiver);
  const projection = {
    section_id: s.id,
    venue_id: s.venue_id,
    name: s.name,
    kind: s.kind,
    capacity: s.capacity,
    version: s.version,
    updated_at: toTimestamp(s.updated_at),
  };
  const res: any = await callUnary(client, 'SyncSection', { ctx, section: projection });
  return res.ack as SyncAck;
}

export function closeSyncClients(): void {
  for (const c of clientCache.values()) c.close();
  clientCache.clear();
}
