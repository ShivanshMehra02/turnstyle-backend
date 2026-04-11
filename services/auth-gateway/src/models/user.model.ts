// Credential state. Mirrors what a Cognito user pool would store: a
// stable subject UUID, an email, a password hash, status, sign-in
// metadata. NO tenant_id. NO RLS. auth-gateway is tenant-agnostic and
// the boundary at "what tenants can this user act on?" lives one layer
// down in identity-core's memberships table.
//
// `sub` is caller-supplied. identity-core generates it when it
// provisions a user via the internal admin API and uses the same UUID
// in its own users.auth_id column, so the JWT's `sub` claim resolves
// straight back to the identity-core row.
//
// `kind` is the column that lets the public sign-in endpoint refuse a
// cross-surface login: a buyer-storefront token must not be usable on
// the staff console even with stolen credentials. The endpoint takes
// `kind` in the request body and refuses (as `NotAuthorizedException`,
// indistinguishable from a bad password) if it doesn't match.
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
import Session from './session.model';

export type UserKind = 'staff' | 'buyer';
export type UserStatus = 'active' | 'disabled' | 'force_password_reset';

@Table({ tableName: 'users', timestamps: true, underscored: true })
class User extends Model {
  // Stable subject id, returned in JWT 'sub' claim. Identity-core uses
  // this to find the User/Buyer row + memberships.
  @PrimaryKey
  @Column({ type: DataType.UUID, allowNull: false })
  sub!: string;

  @Unique
  @Index
  @Column({ type: DataType.STRING(255), allowNull: false })
  email!: string;

  @Default(false)
  @Column({ type: DataType.BOOLEAN, allowNull: false })
  email_verified!: boolean;

  // argon2id hash. Never plaintext, never reversible.
  @Column({ type: DataType.TEXT, allowNull: false })
  password_hash!: string;

  // 'staff' | 'buyer'. See file header for why this column exists.
  @Index
  @Column({ type: DataType.STRING(16), allowNull: false })
  kind!: UserKind;

  @Default('active')
  @Index
  @Column({ type: DataType.STRING(32), allowNull: false })
  status!: UserStatus;

  // Cognito-style groups. Surfaced as 'cognito:groups' in the JWT for
  // downstream services that key off it. Opaque to auth-gateway.
  @Default([])
  @Column({ type: DataType.ARRAY(DataType.TEXT), allowNull: false })
  groups!: string[];

  @Default(0)
  @Column({ type: DataType.INTEGER, allowNull: false })
  failed_attempts!: number;

  @Column({ type: DataType.DATE, allowNull: true })
  locked_until?: Date;

  @Column({ type: DataType.DATE, allowNull: true })
  last_sign_in_at?: Date;

  @HasMany(() => Session)
  sessions?: Session[];
}

export default User;
