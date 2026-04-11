// IdentityService gRPC handler implementations. Each method is a thin
// adapter: extract ctx, call domain service, shape proto response. The
// wrap() helper translates DomainErrors to gRPC errors and surfaces the
// IDEMPOTENT_REPLAY trailer on replays.

import * as grpc from '@grpc/grpc-js';
import { wrap } from '../interceptors/error-mapper';
import { extractCtx } from '../interceptors/request-context';
import * as tenantSvc from '@/services/tenant.service';
import * as userSvc from '@/services/user.service';
import * as memSvc from '@/services/membership.service';
import * as buyerSvc from '@/services/buyer.service';
import { getIdentityService } from '../proto-loader';

function timestamp(iso: string) {
  const ms = Date.parse(iso);
  return { seconds: Math.floor(ms / 1000), nanos: (ms % 1000) * 1e6 };
}

function tenantToProto(t: tenantSvc.TenantDTO) {
  const statusEnum =
    t.status === 'pending'
      ? 'TENANT_STATUS_PENDING'
      : t.status === 'active'
        ? 'TENANT_STATUS_ACTIVE'
        : 'TENANT_STATUS_SUSPENDED';
  return {
    tenant_id: t.tenant_id,
    display_name: t.display_name,
    slug: t.slug,
    status: statusEnum,
    version: t.version,
    created_at: timestamp(t.created_at),
    updated_at: timestamp(t.updated_at),
  };
}

function userToProto(u: userSvc.UserDTO) {
  return {
    user_id: u.user_id,
    email: u.email,
    display_name: u.display_name,
    version: u.version,
    created_at: timestamp(u.created_at),
  };
}

function membershipToProto(m: memSvc.MembershipDTO) {
  return {
    membership_id: m.membership_id,
    tenant_id: m.tenant_id,
    user_id: m.user_id,
    roles: m.roles,
    version: m.version,
  };
}

function buyerToProto(b: buyerSvc.BuyerDTO) {
  return {
    buyer_id: b.buyer_id,
    email: b.email,
    display_name: b.display_name,
    version: b.version,
    created_at: timestamp(b.created_at),
  };
}

export const identityServiceImpl = {
  CreateTenant: wrap('CreateTenant', async (call) => {
    const ctx = extractCtx(call.request, { mutating: true });
    const { display_name, slug } = call.request as any;
    const { tenant, replayed } = await tenantSvc.createTenant(ctx, { display_name, slug });
    return {
      response: { tenant: tenantToProto(tenant), was_already_created: replayed } as any,
      replayed,
    };
  }),

  UpdateTenant: wrap('UpdateTenant', async (call) => {
    const ctx = extractCtx(call.request, { mutating: true });
    const { tenant_id, display_name, expected_version } = call.request as any;
    const { tenant, replayed } = await tenantSvc.updateTenant(ctx, {
      tenant_id,
      display_name,
      expected_version: Number(expected_version),
    });
    return {
      response: { tenant: tenantToProto(tenant), was_already_updated: replayed } as any,
      replayed,
    };
  }),

  SuspendTenant: wrap('SuspendTenant', async (call) => {
    const ctx = extractCtx(call.request, { mutating: true });
    const { tenant_id, reason, expected_version } = call.request as any;
    const { tenant, replayed } = await tenantSvc.suspendTenant(ctx, {
      tenant_id,
      reason,
      expected_version: Number(expected_version),
    });
    return {
      response: { tenant: tenantToProto(tenant), was_already_updated: replayed } as any,
      replayed,
    };
  }),

  GetTenant: wrap('GetTenant', async (call) => {
    const ctx = extractCtx(call.request);
    const tenant = await tenantSvc.getTenant(ctx, { tenant_id: (call.request as any).tenant_id });
    return { response: { tenant: tenantToProto(tenant) } as any };
  }),

  ListTenantsModifiedSince: wrap('ListTenantsModifiedSince', async (call) => {
    const ctx = extractCtx(call.request);
    const req = call.request as any;
    const sinceMs = req.since
      ? Number(req.since.seconds) * 1000 + Math.floor(Number(req.since.nanos || 0) / 1e6)
      : 0;
    const result = await tenantSvc.listTenantsModifiedSince(ctx, {
      since: new Date(sinceMs),
      page_size: Number(req.page?.page_size || 100),
      page_token: req.page?.page_token,
    });
    return {
      response: {
        tenants: result.tenants.map(tenantToProto),
        page: { next_page_token: result.next_page_token },
      } as any,
    };
  }),

  CreateUser: wrap('CreateUser', async (call) => {
    const ctx = extractCtx(call.request, { mutating: true });
    const { email, display_name } = call.request as any;
    // CreateUser destructures temp_password but ignores it on the gRPC
    // surface — gRPC-facing CreateUser predates the staff-invite flow
    // and the proto has no field for it. The HTTP /v1/tenants/:id/staff
    // path is the one that surfaces tempPassword to the caller.
    const { user, replayed } = await userSvc.createUser(ctx, { email, display_name });
    return {
      response: { user: userToProto(user), was_already_created: replayed } as any,
      replayed,
    };
  }),

  GetUser: wrap('GetUser', async (call) => {
    const ctx = extractCtx(call.request);
    const user = await userSvc.getUser(ctx, { user_id: (call.request as any).user_id });
    return { response: { user: userToProto(user) } as any };
  }),

  AddMembership: wrap('AddMembership', async (call) => {
    const ctx = extractCtx(call.request, { mutating: true });
    const { tenant_id, user_id, roles } = call.request as any;
    const { membership, replayed } = await memSvc.addMembership(ctx, {
      tenant_id,
      user_id,
      roles: roles || [],
    });
    return {
      response: {
        membership: membershipToProto(membership),
        was_already_created: replayed,
      } as any,
      replayed,
    };
  }),

  RevokeMembership: wrap('RevokeMembership', async (call) => {
    const ctx = extractCtx(call.request, { mutating: true });
    const { membership_id, expected_version } = call.request as any;
    const { membership, replayed } = await memSvc.revokeMembership(ctx, {
      membership_id,
      expected_version: Number(expected_version),
    });
    return {
      response: {
        membership: membershipToProto(membership),
        was_already_updated: replayed,
      } as any,
      replayed,
    };
  }),

  UpsertBuyer: wrap('UpsertBuyer', async (call) => {
    const ctx = extractCtx(call.request, { mutating: true });
    const { email, display_name } = call.request as any;
    const { buyer, replayed } = await buyerSvc.upsertBuyer(ctx, { email, display_name });
    return {
      response: { buyer: buyerToProto(buyer), was_already_created: replayed } as any,
      replayed,
    };
  }),

  GetBuyer: wrap('GetBuyer', async (call) => {
    const ctx = extractCtx(call.request);
    const buyer = await buyerSvc.getBuyer(ctx, { buyer_id: (call.request as any).buyer_id });
    return { response: { buyer: buyerToProto(buyer) } as any };
  }),
};

export function buildGrpcServer(): grpc.Server {
  const server = new grpc.Server();
  const Service = getIdentityService();
  server.addService((Service as any).service, identityServiceImpl as any);
  return server;
}
