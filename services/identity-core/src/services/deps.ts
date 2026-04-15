// Tiny dependency shim. Lets tests swap out the AuthGatewayClient, the
// support-core ticket filer, and the BullMQ enqueue calls without
// monkey-patching imports or jest.mock-ing internal modules. Real
// service code uses the defaults; tests reach in via setDeps().
//
// The `enqueue` member exists so unit tests can avoid pulling Redis
// into the process. The default impl lazy-requires `@/workers/queue`
// (which lazy-connects ioredis) so importing this file does not open
// a Redis socket.

import AuthGatewayClient from '@/clients/auth-gateway-client';
import logger from '@/lib/logger';
import type {
  TenantProvisioningJob,
  MembershipSyncJob,
  BuyerSyncJob,
} from '@/workers/queue';
import { randomUUID } from 'node:crypto';
import * as supportClient from '@/grpc/clients/support.client';

export interface SupportTicketFiler {
  fileTenantProvisioningFailure(args: {
    tenant_id: string;
    target_service?: string;
    user_id?: string;
    buyer_id?: string;
    error: string;
  }): Promise<{ ticket_id: string }>;
}

// Files a real TENANT_PROVISIONING_FAILURE ticket in support-core via gRPC.
const defaultTicketFiler: SupportTicketFiler = {
  async fileTenantProvisioningFailure(args) {
    const correlationId = randomUUID();
    const idemKey = `file_ticket:tenant_prov_fail:${args.tenant_id}:${args.target_service ?? 'unknown'}`;
    const result = await supportClient.fileTicket({
      tenant_id: args.tenant_id,
      correlation_id: correlationId,
      idempotency_key: idemKey,
      subject: `Tenant provisioning failed at ${args.target_service ?? 'unknown'}`,
      description: args.error,
      subject_ref: `tenant:${args.tenant_id}`,
    });
    logger.warn(
      { ticket_id: result.ticket_id, tenant_id: args.tenant_id, target_service: args.target_service },
      'TENANT_PROVISIONING_FAILURE ticket filed in support-core',
    );
    return result;
  },
};

export interface Enqueuer {
  tenantProvisioning(job: TenantProvisioningJob): Promise<void>;
  membershipSync(job: MembershipSyncJob): Promise<void>;
  buyerSync(job: BuyerSyncJob): Promise<void>;
}

// Default enqueuer wraps the BullMQ queue. Lazy-required so unit tests
// that swap this out via setDeps() never touch ioredis.
const defaultEnqueuer: Enqueuer = {
  async tenantProvisioning(job) {
    const q = require('@/workers/queue') as typeof import('@/workers/queue');
    await q.enqueueTenantProvisioning(job);
  },
  async membershipSync(job) {
    const q = require('@/workers/queue') as typeof import('@/workers/queue');
    await q.enqueueMembershipSync(job);
  },
  async buyerSync(job) {
    const q = require('@/workers/queue') as typeof import('@/workers/queue');
    await q.enqueueBuyerSync(job);
  },
};

export interface Deps {
  authGateway: AuthGatewayClient;
  supportTickets: SupportTicketFiler;
  enqueue: Enqueuer;
}

let _deps: Deps | null = null;

export function getDeps(): Deps {
  if (!_deps) {
    _deps = {
      authGateway: new AuthGatewayClient(),
      supportTickets: defaultTicketFiler,
      enqueue: defaultEnqueuer,
    };
  }
  return _deps;
}

export function setDeps(deps: Partial<Deps>): void {
  _deps = { ...getDeps(), ...deps };
}

export function resetDeps(): void {
  _deps = null;
}
