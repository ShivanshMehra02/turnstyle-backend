// Users are organizer staff (admin / agent / viewer). They live inside a
// tenant and authenticate via auth-gateway-issued JWTs. A user belongs to
// EXACTLY ONE tenant — cross-tenant access is modelled via memberships
// (e.g. agency staff). For most users tenant_id == memberships.tenant_id.
//
// Buyers are NOT users. Buyers are global (see buyer.model.ts).
import {
  BelongsTo,
  Column,
  DataType,
  Default,
  ForeignKey,
  HasMany,
  Index,
  Model,
  PrimaryKey,
  Table,
  Unique,
} from 'sequelize-typescript';
import Tenant from './tenant.model';
import Membership from './membership.model';

export type UserRole = 'admin' | 'agent' | 'viewer';

@Table({ tableName: 'users', timestamps: true, underscored: true })
class User extends Model {
  @PrimaryKey
  @Default(DataType.UUIDV4)
  @Column({ type: DataType.UUID, allowNull: false })
  id!: string;

  @ForeignKey(() => Tenant)
  @Index
  @Column({ type: DataType.UUID, allowNull: false })
  tenant_id!: string;

  @BelongsTo(() => Tenant)
  tenant?: Tenant;

  @Index
  @Column({ type: DataType.STRING(255), allowNull: false })
  email!: string;

  @Column({ type: DataType.STRING(255), allowNull: false })
  name!: string;

  // External auth subject from auth-gateway (JWT `sub` claim).
  @Unique
  @Column({ type: DataType.STRING(255), allowNull: false })
  auth_id!: string;

  @Default('agent')
  @Column({ type: DataType.STRING(32), allowNull: false })
  role!: UserRole;

  @Default(true)
  @Column({ type: DataType.BOOLEAN, allowNull: false })
  is_active!: boolean;

  @Default(0)
  @Column({ type: DataType.BIGINT, allowNull: false })
  version!: number;

  // Provisioning state for the credential row in auth-gateway. The
  // identity-core row is committed BEFORE the auth-gateway call; on
  // failure we flip this to 'failed' rather than rolling back. See
  // docs/context/05-auth-identity-seam.md.
  @Default('pending')
  @Column({ type: DataType.STRING(32), allowNull: false })
  provisioning_status!: 'pending' | 'provisioned' | 'failed';

  @Column({ type: DataType.TEXT, allowNull: true })
  provisioning_error?: string;

  @HasMany(() => Membership)
  memberships?: Membership[];
}

export default User;
