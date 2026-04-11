// Buyers are global. A buyer can purchase tickets across organizers, so
// they have NO tenant_id and are not subject to tenant-scoped RLS.
// They authenticate via a separate auth-gateway flow that issues
// buyer-scoped JWTs (token_use = 'buyer').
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

@Table({ tableName: 'buyers', timestamps: true, underscored: true })
class Buyer extends Model {
  @PrimaryKey
  @Default(DataType.UUIDV4)
  @Column({ type: DataType.UUID, allowNull: false })
  id!: string;

  @Unique
  @Index
  @Column({ type: DataType.STRING(255), allowNull: false })
  email!: string;

  @Column({ type: DataType.STRING(255), allowNull: true })
  display_name?: string;

  @Unique
  @Column({ type: DataType.STRING(255), allowNull: false })
  auth_id!: string;

  // Stripe-style customer id ON THE GATEWAY. We store the gateway's id
  // for this buyer so saved-card flows can re-use it. Source of truth
  // remains the gateway.
  @Column({ type: DataType.STRING(255), allowNull: true })
  gateway_customer_id?: string;

  @Default(0)
  @Column({ type: DataType.BIGINT, allowNull: false })
  version!: number;

  // Provisioning state for the credential row in auth-gateway. See
  // user.model.ts and docs/context/05-auth-identity-seam.md. 'active'
  // and 'provisioned' are synonyms — 'active' is the canonical post-
  // provision label used by the buyer sign-up path (it's the string
  // the e2e suite asserts against), while 'provisioned' is kept for
  // backwards compatibility with older helpers / reconciler code.
  @Default('pending')
  @Column({ type: DataType.STRING(32), allowNull: false })
  provisioning_status!: 'pending' | 'active' | 'provisioned' | 'failed';

  @Column({ type: DataType.TEXT, allowNull: true })
  provisioning_error?: string;
}

export default Buyer;
