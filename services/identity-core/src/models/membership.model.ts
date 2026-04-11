// Memberships are the join between users and tenants. The single source
// of truth for "what tenants can this user act on?" is queried via the
// auth.user_tenant_ids() helper, which reads this table.
//
// Most users have exactly one membership (their home tenant). Cross-tenant
// memberships exist for agency staff and platform admins.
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
import User from './user.model';

export type MembershipRole = 'admin' | 'agent' | 'viewer';

@Table({
  tableName: 'memberships',
  timestamps: true,
  underscored: true,
  indexes: [
    { unique: true, fields: ['user_id', 'tenant_id'] },
  ],
})
class Membership extends Model {
  @PrimaryKey
  @Default(DataType.UUIDV4)
  @Column({ type: DataType.UUID, allowNull: false })
  id!: string;

  @ForeignKey(() => User)
  @Index
  @Column({ type: DataType.UUID, allowNull: false })
  user_id!: string;

  @BelongsTo(() => User)
  user?: User;

  @ForeignKey(() => Tenant)
  @Index
  @Column({ type: DataType.UUID, allowNull: false })
  tenant_id!: string;

  @BelongsTo(() => Tenant)
  tenant?: Tenant;

  @Default('agent')
  @Column({ type: DataType.STRING(32), allowNull: false })
  role!: MembershipRole;

  @Column({ type: DataType.DATE, allowNull: true })
  revoked_at?: Date;

  @Default(0)
  @Column({ type: DataType.BIGINT, allowNull: false })
  version!: number;
}

export default Membership;
