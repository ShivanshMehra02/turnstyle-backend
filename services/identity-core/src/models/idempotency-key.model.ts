// In-DB idempotency key store. The handler reads + writes this row inside
// the SAME transaction as the mutating write — that's the whole reason
// the table exists in this database instead of a Redis cache.
//
// On replay with the same key + same request body, we return
// `response_json` verbatim with `was_already_*=true`. On replay with the
// same key + a DIFFERENT request body, we throw — the caller is reusing
// a key for two different payloads, which is a client bug.
import {
  Column,
  DataType,
  Model,
  PrimaryKey,
  Table,
} from 'sequelize-typescript';

@Table({ tableName: 'idempotency_keys', timestamps: false, underscored: true })
class IdempotencyKey extends Model {
  @PrimaryKey
  @Column({ type: DataType.STRING(255), allowNull: false })
  key!: string;

  @Column({ type: DataType.STRING(64), allowNull: false })
  op!: string;

  @Column({ type: DataType.STRING(64), allowNull: false })
  request_hash!: string;

  @Column({ type: DataType.JSONB, allowNull: false })
  response_json!: unknown;

  @Column({ type: DataType.DATE, allowNull: false })
  created_at!: Date;
}

export default IdempotencyKey;
