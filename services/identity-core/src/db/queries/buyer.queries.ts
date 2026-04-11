import { Transaction } from 'sequelize';
import { Buyer } from '@/models';

export async function findBuyerByEmail(
  email: string,
  txn?: Transaction,
): Promise<Buyer | null> {
  return Buyer.findOne({ where: { email }, transaction: txn });
}

export async function findBuyerById(id: string, txn?: Transaction): Promise<Buyer | null> {
  return Buyer.findByPk(id, { transaction: txn });
}

export async function upsertBuyer(
  data: { email: string; display_name?: string; auth_id: string },
  txn: Transaction,
): Promise<{ buyer: Buyer; created: boolean }> {
  const existing = await findBuyerByEmail(data.email, txn);
  if (existing) {
    existing.display_name = data.display_name ?? existing.display_name;
    existing.version = Number(existing.version) + 1;
    await existing.save({ transaction: txn });
    return { buyer: existing, created: false };
  }
  const buyer = await Buyer.create(
    { ...data, version: 0 },
    { transaction: txn },
  );
  return { buyer, created: true };
}
