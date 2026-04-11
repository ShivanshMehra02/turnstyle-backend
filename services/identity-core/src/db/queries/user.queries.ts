import { Transaction } from 'sequelize';
import { User } from '@/models';

export async function createUser(
  data: { tenant_id: string; email: string; name: string; auth_id: string },
  txn: Transaction,
): Promise<User> {
  return User.create(
    { ...data, role: 'agent', is_active: true, version: 0 },
    { transaction: txn },
  );
}

export async function findUserById(id: string, txn?: Transaction): Promise<User | null> {
  return User.findByPk(id, { transaction: txn });
}

export async function findUserByAuthId(
  authId: string,
  txn?: Transaction,
): Promise<User | null> {
  return User.findOne({ where: { auth_id: authId }, transaction: txn });
}
