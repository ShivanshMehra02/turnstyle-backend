// Refresh-token / device registry. One row per active refresh token.
// Refresh rotation deletes the old row and inserts a new one in the
// same transaction so a stolen-in-flight refresh becomes a hard error
// rather than a silent extension.
//
// We store sha256(refresh_token) only. The plaintext lives in the
// caller's wallet / browser; a leak of this DB does not yield usable
// tokens.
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

@Table({ tableName: 'sessions', timestamps: false, underscored: true })
class Session extends Model {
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
  refresh_token_hash!: string;

  // Hint for the user-facing 'where you're signed in' list.
  @Column({ type: DataType.TEXT, allowNull: true })
  device_label?: string;

  @Column({ type: DataType.TEXT, allowNull: true })
  user_agent?: string;

  @Column({ type: DataType.INET, allowNull: true })
  ip?: string;

  @Default(DataType.NOW)
  @Column({ type: DataType.DATE, allowNull: false })
  issued_at!: Date;

  @Index
  @Column({ type: DataType.DATE, allowNull: false })
  expires_at!: Date;

  @Column({ type: DataType.DATE, allowNull: true })
  revoked_at?: Date;
}

export default Session;
