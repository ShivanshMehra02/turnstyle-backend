// identity-core is the AUTHORITATIVE source for tenants. Every other
// service holds a projection synced via TenantSyncService.
//
// Lifecycle: pending -> active -> suspended.
// `version` is monotonic per row and bumped on every update; downstream
// receivers idempotently no-op when incoming version <= local version.
import {
  Column,
  DataType,
  Default,
  HasMany,
  Index,
  Model,
  PrimaryKey,
  Table,
  Unique,
} from 'sequelize-typescript';
import Membership from './membership.model';

export type TenantStatus = 'pending' | 'active' | 'suspended';

@Table({ tableName: 'tenants', timestamps: true, underscored: true })
class Tenant extends Model {
  @PrimaryKey
  @Default(DataType.UUIDV4)
  @Column({ type: DataType.UUID, allowNull: false })
  id!: string;

  @Unique
  @Index
  @Column({ type: DataType.STRING(255), allowNull: false })
  name!: string;

  // URL-safe slug used in public buyer URLs (`/o/{slug}/events`).
  @Unique
  @Column({ type: DataType.STRING(64), allowNull: false })
  slug!: string;

  @Default('pending')
  @Index
  @Column({ type: DataType.STRING(32), allowNull: false })
  status!: TenantStatus;

  @Default(0)
  @Column({ type: DataType.BIGINT, allowNull: false })
  version!: number;

  // Timestamp of the last successful sync chain pass. Used by the hourly
  // pull-based reconciler to detect stale projections.
  @Column({ type: DataType.DATE, allowNull: true })
  last_sync_completed_at?: Date;

  @HasMany(() => Membership)
  memberships?: Membership[];
}

export default Tenant;
