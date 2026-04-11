import { Op, Transaction } from 'sequelize';
import { Tenant } from '@/models';
import type { TenantStatus } from '@/models/tenant.model';

export async function createTenant(
  data: { id?: string; name: string; slug: string },
  txn: Transaction,
): Promise<Tenant> {
  // `id` is optional — bootstrap / e2e callers pre-specify the tenant uuid
  // so downstream projections can be asserted against a stable key. When
  // omitted the model default (DataType.UUIDV4) fires.
  return Tenant.create(
    {
      ...(data.id ? { id: data.id } : {}),
      name: data.name,
      slug: data.slug,
      status: 'pending',
      version: 0,
    },
    { transaction: txn },
  );
}

export async function findTenantById(
  id: string,
  txn?: Transaction,
): Promise<Tenant | null> {
  return Tenant.findByPk(id, { transaction: txn });
}

export async function findTenantBySlug(
  slug: string,
  txn?: Transaction,
): Promise<Tenant | null> {
  return Tenant.findOne({ where: { slug }, transaction: txn });
}

export async function updateTenantWithVersion(
  id: string,
  expectedVersion: number,
  patch: Partial<{ name: string; status: TenantStatus; last_sync_completed_at: Date }>,
  txn: Transaction,
): Promise<[number, Tenant[]]> {
  return Tenant.update(
    { ...patch, version: expectedVersion + 1 },
    {
      where: { id, version: expectedVersion },
      returning: true,
      transaction: txn,
    },
  );
}

export async function listTenantsModifiedSince(
  since: Date,
  pageSize: number,
  pageToken: string | undefined,
  txn?: Transaction,
): Promise<{ tenants: Tenant[]; nextPageToken: string }> {
  const offset = pageToken ? parseInt(pageToken, 10) : 0;
  const tenants = await Tenant.findAll({
    where: { updated_at: { [Op.gte]: since } } as any,
    order: [['updated_at', 'ASC']],
    limit: pageSize + 1,
    offset,
    transaction: txn,
  });
  const hasMore = tenants.length > pageSize;
  return {
    tenants: hasMore ? tenants.slice(0, pageSize) : tenants,
    nextPageToken: hasMore ? String(offset + pageSize) : '',
  };
}
