// Stores the result of every mutating gRPC call so retries with the same
// idempotency key get back the EXACT same response — including the
// `was_already_*` flag set to true on replay.
//
// The key format is orchestrator-defined: '{op}:{order_id}:{attempt_n}'.
// We treat keys as opaque strings; uniqueness is global per (tenant, key).
import {
  Column,
  DataType,
  Default,
  Index,
  Model,
  PrimaryKey,
  Table,
} from 'sequelize-typescript';

@Table({
  tableName: 'idempotency_keys',
  timestamps: true,
  underscored: true,
  indexes: [
    { fields: ['tenant_id', 'key'], unique: true },
  ],
})
class IdempotencyKey extends Model {
  @PrimaryKey
  @Default(DataType.UUIDV4)
  @Column({ type: DataType.UUID, allowNull: false })
  declare id: string;

  @Index
  @Column({ type: DataType.UUID, allowNull: false })
  tenant_id!: string;

  @Column({ type: DataType.STRING(255), allowNull: false })
  key!: string;

  // Operation name (RPC method): 'ReserveHolds' | 'ConfirmHolds' | ...
  @Column({ type: DataType.STRING(64), allowNull: false })
  operation!: string;

  // SHA-256 hex digest of JSON.stringify(request). Used to detect
  // key reuse with a different request body (→ ALREADY_EXISTS).
  @Column({ type: DataType.STRING(64), allowNull: true })
  request_hash?: string;

  // Serialized response. Replays return this verbatim with
  // `was_already_*` set to true.
  @Column({ type: DataType.JSONB, allowNull: false })
  response!: object;

  @Column({ type: DataType.DATE, allowNull: true })
  expires_at?: Date;
}

export default IdempotencyKey;
