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

export interface SupportTicketFiler {
  fileTenantProvisioningFailure(args: {
    tenant_id: string;
    target_service?: string;
    user_id?: string;
    buyer_id?: string;
    error: string;
  }): Promise<{ ticket_id: string }>;
}

// Default ticket filer is a stub: logs loudly and returns a fake id. Real
// support-core integration is the next agent's job — see the gap in the
// changelog.
const defaultTicketFiler: SupportTicketFiler = {
  async fileTenantProvisioningFailure(args) {
    logger.error(args, 'TENANT_PROVISIONING_FAILURE — manual intervention required');
    return { ticket_id: randomUUID() };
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
