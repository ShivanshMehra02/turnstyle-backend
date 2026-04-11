// Tracks the sequential push chain for state sync. When a tenant is
// created/updated, identity-core enqueues one row per downstream service
// (support-core, box-office, fulfillment-core, scanner-ingest) and the
// chain runs in order. Failure of one step blocks the rest.
//
// This table is the canonical place to look during interview round 1 if
// a candidate asks "how do you know all the projections caught up?".
import {
  BelongsTo,
  Column,
  DataType,
  Default,
  ForeignKey,
  Index,
  Model,
  PrimaryKey,
  Table,
} from 'sequelize-typescript';
import Tenant from './tenant.model';

export type SyncStatus =
  | 'pending'
  | 'in_progress'
  | 'succeeded'
  | 'failed'
  | 'dead';

@Table({
  tableName: 'tenant_sync_jobs',
  timestamps: true,
  underscored: true,
  indexes: [
    { fields: ['tenant_id', 'target_service', 'tenant_version'], unique: true },
    { fields: ['status'] },
    { fields: ['next_attempt_at'] },
  ],
})
class TenantSyncJob extends Model {
  @PrimaryKey
  @Default(DataType.UUIDV4)
  @Column({ type: DataType.UUID, allowNull: false })
  id!: string;

  @ForeignKey(() => Tenant)
  @Column({ type: DataType.UUID, allowNull: false })
  tenant_id!: string;

  @BelongsTo(() => Tenant)
  tenant?: Tenant;

  // Version of the tenant row this job is syncing. Lets us idempotently
  // skip jobs whose work has already been done by a newer version.
  @Column({ type: DataType.BIGINT, allowNull: false })
  tenant_version!: number;

  // 'support-core' | 'box-office' | 'fulfillment-core' | 'scanner-ingest'
  @Column({ type: DataType.STRING(64), allowNull: false })
  target_service!: string;

  // Position in the sequential chain (0 = support-core first).
  @Column({ type: DataType.INTEGER, allowNull: false })
  chain_position!: number;

  @Default('pending')
  @Index
  @Column({ type: DataType.STRING(32), allowNull: false })
  status!: SyncStatus;

  @Default(0)
  @Column({ type: DataType.INTEGER, allowNull: false })
  attempt_count!: number;

  @Column({ type: DataType.DATE, allowNull: true })
  next_attempt_at?: Date;

  @Column({ type: DataType.DATE, allowNull: true })
  succeeded_at?: Date;

  @Column({ type: DataType.TEXT, allowNull: true })
  last_error?: string;

  // Filed when this job exceeds N retries. References tickets.id in
  // support-core (cross-service ref, no FK).
  @Column({ type: DataType.UUID, allowNull: true })
  failure_ticket_id?: string;
}

export default TenantSyncJob;
