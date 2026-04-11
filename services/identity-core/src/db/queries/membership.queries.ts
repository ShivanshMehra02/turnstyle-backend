import { Transaction } from 'sequelize';
import { Membership } from '@/models';
import type { MembershipRole } from '@/models/membership.model';

export async function createMembership(
  data: { user_id: string; tenant_id: string; role: MembershipRole },
  txn: Transaction,
): Promise<Membership> {
  return Membership.create(
    { ...data, version: 0 },
    { transaction: txn },
  );
}

export async function findMembershipById(
  id: string,
  txn?: Transaction,
): Promise<Membership | null> {
  return Membership.findByPk(id, { transaction: txn });
}

export async function revokeMembershipWithVersion(
  id: string,
  expectedVersion: number,
  txn: Transaction,
): Promise<[number, Membership[]]> {
  return Membership.update(
    { revoked_at: new Date(), version: expectedVersion + 1 },
    {
      where: { id, version: expectedVersion },
      returning: true,
      transaction: txn,
    },
  );
}
