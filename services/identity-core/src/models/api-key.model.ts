// Service-to-service API keys. Used by other services to call identity-core's
// management RPCs (CreateTenant, AddMembership, etc) when no end-user JWT
// is available — for example, the daily reconciler that runs as
// nucleus_services.
//
// Stored as a hash; the plaintext is shown ONCE on creation and never again.
import {
  Column,
  DataType,
  Default,
  Index,
  Model,
  PrimaryKey,
  Table,
  Unique,
} from 'sequelize-typescript';

@Table({ tableName: 'api_keys', timestamps: true, underscored: true })
class ApiKey extends Model {
  @PrimaryKey
  @Default(DataType.UUIDV4)
  @Column({ type: DataType.UUID, allowNull: false })
  id!: string;

  @Column({ type: DataType.STRING(128), allowNull: false })
  name!: string;

  // First 12 chars of the key (e.g. 'tsk_test_a1') for fast lookup +
  // human-readable identification in audit logs.
  @Unique
  @Index
  @Column({ type: DataType.STRING(32), allowNull: false })
  key_prefix!: string;

  @Column({ type: DataType.STRING(255), allowNull: false })
  key_hash!: string;

  // Comma-separated scopes the key is allowed to call. e.g.
  // 'identity:read,identity:write,sync:trigger'.
  @Column({ type: DataType.TEXT, allowNull: false })
  scopes!: string;

  @Column({ type: DataType.DATE, allowNull: true })
  last_used_at?: Date;

  @Column({ type: DataType.DATE, allowNull: true })
  revoked_at?: Date;
}

export default ApiKey;
