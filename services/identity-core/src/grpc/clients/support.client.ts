// gRPC client for support-core's SupportService.FileTicket RPC.
// Used by the ticket filer in deps.ts to file TENANT_PROVISIONING_FAILURE
// tickets when the sync chain exhausts retries.

import * as grpc from '@grpc/grpc-js';
import { getSupportServiceClient } from '../proto-loader';
import env from '../../config/env';

let _client: any = null;

function getClient(): any {
  if (_client) return _client;
  const url = env.SUPPORT_CORE_GRPC_URL;
  const Ctor = getSupportServiceClient();
  _client = new Ctor(url, grpc.credentials.createInsecure());
  return _client;
}

function buildServiceMetadata(): grpc.Metadata {
  const md = new grpc.Metadata();
  md.set('x-service-token', env.SERVICE_SHARED_SECRET);
  md.set('x-caller-service', 'identity-core');
  return md;
}

// Proto enum value for TENANT_PROVISIONING_FAILURE = 14
const CATEGORY_TENANT_PROVISIONING_FAILURE = 14;
// Proto enum value for HIGH = 3
const PRIORITY_HIGH = 3;

export async function fileTicket(args: {
  tenant_id: string;
  correlation_id: string;
  idempotency_key: string;
  subject: string;
  description: string;
  subject_ref: string;
}): Promise<{ ticket_id: string }> {
  const client = getClient();
  const req = {
    ctx: {
      tenant_id: args.tenant_id,
      actor_id: 'system:identity-core',
      correlation_id: args.correlation_id,
      idempotency_key: args.idempotency_key,
    },
    category: CATEGORY_TENANT_PROVISIONING_FAILURE,
    priority: PRIORITY_HIGH,
    subject: args.subject,
    description: args.description,
    subject_ref: args.subject_ref,
  };

  return new Promise((resolve, reject) => {
    client.FileTicket(req, buildServiceMetadata(), (err: grpc.ServiceError | null, res: any) => {
      if (err) return reject(err);
      resolve({ ticket_id: res.ticket?.ticket_id ?? '' });
    });
  });
}

export function closeSupportClient(): void {
  if (_client) {
    _client.close();
    _client = null;
  }
}
