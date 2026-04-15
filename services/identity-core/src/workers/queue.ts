// BullMQ queues + worker registration. Three queues:
//   - identity-core.tenant-provisioning  : tick the tenant_sync_jobs table
//   - identity-core.membership-sync      : push a membership down the chain
//   - identity-core.buyer-sync           : push a buyer down the chain
// Names use a dot separator because BullMQ reserves `:` for its own
// redis key namespace ("Queue name cannot contain :").
//
// The tenant queue is just a *trigger*. The actual work is DB-driven —
// the worker SELECTs the next pending tenant_sync_jobs row with FOR
// UPDATE SKIP LOCKED, processes it, and rescheduled itself if there's
// more work. That structure makes restart-mid-flight safe (the row lock
// is released on connection close, the next tick picks it up) and lets
// the reconciler enqueue jobs without knowing which (tenant, version)
// tuple they correspond to.

import { Queue, Worker, JobsOptions } from 'bullmq';
import IORedis, { Redis } from 'ioredis';
import env from '@env';
import logger from '@/lib/logger';

export interface TenantProvisioningJob {
  tenant_id: string;
  tenant_version: number;
  correlation_id: string;
}

export interface MembershipSyncJob {
  membership_id: string;
  correlation_id: string;
}

export interface BuyerSyncJob {
  buyer_id: string;
  correlation_id: string;
}

export interface VenueSyncJob {
  venue_id: string;
  correlation_id: string;
}

export interface SectionSyncJob {
  section_id: string;
  correlation_id: string;
}

let connection: Redis | null = null;
function conn(): Redis {
  if (!connection) {
    connection = new IORedis(env.REDIS_URL, { maxRetriesPerRequest: null });
  }
  return connection;
}

let tenantProvisioningQueue: Queue<TenantProvisioningJob> | null = null;
let membershipSyncQueue: Queue<MembershipSyncJob> | null = null;
let buyerSyncQueue: Queue<BuyerSyncJob> | null = null;
let venueSyncQueue: Queue<VenueSyncJob> | null = null;
let sectionSyncQueue: Queue<SectionSyncJob> | null = null;

const DEFAULT_OPTS: JobsOptions = {
  attempts: 8,
  backoff: { type: 'exponential', delay: 5_000 },
  removeOnComplete: { count: 1000 },
  removeOnFail: { count: 5000 },
};

export function getTenantProvisioningQueue(): Queue<TenantProvisioningJob> {
  if (!tenantProvisioningQueue) {
    tenantProvisioningQueue = new Queue('identity-core.tenant-provisioning', {
      connection: conn(),
    });
  }
  return tenantProvisioningQueue;
}

export function getMembershipSyncQueue(): Queue<MembershipSyncJob> {
  if (!membershipSyncQueue) {
    membershipSyncQueue = new Queue('identity-core.membership-sync', { connection: conn() });
  }
  return membershipSyncQueue;
}

export function getBuyerSyncQueue(): Queue<BuyerSyncJob> {
  if (!buyerSyncQueue) {
    buyerSyncQueue = new Queue('identity-core.buyer-sync', { connection: conn() });
  }
  return buyerSyncQueue;
}

export async function enqueueTenantProvisioning(data: TenantProvisioningJob): Promise<void> {
  const queue = getTenantProvisioningQueue();
  const jobId = `tenant:${data.tenant_id}:v${data.tenant_version}`;
  const existing = await queue.getJob(jobId);
  if (existing) {
    const state = await existing.getState();
    if (state === 'active' || state === 'waiting' || state === 'delayed' || state === 'waiting-children') {
      return;
    }
    await existing.remove();
  }

  await queue.add(
    jobId,
    data,
    { ...DEFAULT_OPTS, jobId },
  );
}

export async function enqueueMembershipSync(data: MembershipSyncJob): Promise<void> {
  await getMembershipSyncQueue().add(`membership:${data.membership_id}`, data, DEFAULT_OPTS);
}

export async function enqueueBuyerSync(data: BuyerSyncJob): Promise<void> {
  await getBuyerSyncQueue().add(`buyer:${data.buyer_id}`, data, DEFAULT_OPTS);
}

export function getVenueSyncQueue(): Queue<VenueSyncJob> {
  if (!venueSyncQueue) {
    venueSyncQueue = new Queue('identity-core.venue-sync', { connection: conn() });
  }
  return venueSyncQueue;
}

export function getSectionSyncQueue(): Queue<SectionSyncJob> {
  if (!sectionSyncQueue) {
    sectionSyncQueue = new Queue('identity-core.section-sync', { connection: conn() });
  }
  return sectionSyncQueue;
}

export async function enqueueVenueSync(data: VenueSyncJob): Promise<void> {
  await getVenueSyncQueue().add(`venue:${data.venue_id}`, data, DEFAULT_OPTS);
}

export async function enqueueSectionSync(data: SectionSyncJob): Promise<void> {
  await getSectionSyncQueue().add(`section:${data.section_id}`, data, DEFAULT_OPTS);
}

export function startWorkers(): Worker[] {
  // Lazy require to avoid circular imports (workers import this module).
  const { runTenantProvisioningJob } = require('./sync/tenant-provisioning.worker');
  const { runMembershipSyncJob } = require('./sync/membership-sync.worker');
  const { runBuyerSyncJob } = require('./sync/buyer-sync.worker');
  const { runVenueSyncJob, runSectionSyncJob } = require('./sync/venue-sync.worker');

  const workers: Worker[] = [];

  workers.push(
    new Worker<TenantProvisioningJob>(
      'identity-core.tenant-provisioning',
      async (job) => runTenantProvisioningJob(job.data),
      { connection: conn(), concurrency: 4 },
    ),
  );
  workers.push(
    new Worker<MembershipSyncJob>(
      'identity-core.membership-sync',
      async (job) => runMembershipSyncJob(job.data),
      { connection: conn(), concurrency: 8 },
    ),
  );
  workers.push(
    new Worker<BuyerSyncJob>(
      'identity-core.buyer-sync',
      async (job) => runBuyerSyncJob(job.data),
      { connection: conn(), concurrency: 8 },
    ),
  );
  workers.push(
    new Worker<VenueSyncJob>(
      'identity-core.venue-sync',
      async (job) => runVenueSyncJob(job.data),
      { connection: conn(), concurrency: 8 },
    ),
  );
  workers.push(
    new Worker<SectionSyncJob>(
      'identity-core.section-sync',
      async (job) => runSectionSyncJob(job.data),
      { connection: conn(), concurrency: 8 },
    ),
  );

  for (const w of workers) {
    w.on('failed', (job, err) =>
      logger.error({ jobId: job?.id, err: err.message }, 'sync worker job failed'),
    );
  }

  return workers;
}

export async function closeQueues(workers: Worker[]): Promise<void> {
  await Promise.all(workers.map((w) => w.close()));
  await Promise.all(
    [tenantProvisioningQueue, membershipSyncQueue, buyerSyncQueue, venueSyncQueue, sectionSyncQueue]
      .filter((q): q is Queue => !!q)
      .map((q) => q.close()),
  );
  if (connection) {
    await connection.quit();
    connection = null;
  }
}
