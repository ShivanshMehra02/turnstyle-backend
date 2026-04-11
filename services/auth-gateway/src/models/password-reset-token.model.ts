// One row per outstanding password-reset link. We store sha256(token)
// only — the plaintext exists in the email and in the user's browser
// and nowhere else. A separate table (rather than nullable columns on
// users) means multiple in-flight resets behave deterministically and
// the consumed_at trail is auditable.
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
  Unique,
} from 'sequelize-typescript';
import User from './user.model';

@Table({
  tableName: 'password_reset_tokens',
  timestamps: false,
  underscored: true,
})
class PasswordResetToken extends Model {
  @PrimaryKey
  @Default(DataType.UUIDV4)
  @Column({ type: DataType.UUID, allowNull: false })
  declare id: string;

  @ForeignKey(() => User)
  @Index
  @Column({ type: DataType.UUID, allowNull: false })
  user_sub!: string;

  @BelongsTo(() => User)
  user?: User;

  @Unique
  @Column({ type: DataType.TEXT, allowNull: false })
  token_hash!: string;

  @Default(DataType.NOW)
  @Column({ type: DataType.DATE, allowNull: false })
  issued_at!: Date;

  @Column({ type: DataType.DATE, allowNull: false })
  expires_at!: Date;

  @Column({ type: DataType.DATE, allowNull: true })
  consumed_at?: Date;
}

export default PasswordResetToken;
