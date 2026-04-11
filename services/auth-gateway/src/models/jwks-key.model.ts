// Current and previous signing keys for key rotation. The
// /.well-known/jwks.json endpoint reads from this table; downstream
// services (every service in the platform) call it via aws-jwt-verify
// to verify tokens.
//
// status:
//   'active'   currently signing new tokens (exactly one row at a time)
//   'previous' only used for verification of in-flight tokens
//   'retired'  kept for forensics, no longer in JWKS response
//
// The private PEM lives in this table on purpose: the env var
// JWT_PRIVATE_KEY_PEM is the *bootstrap* secret used on first boot to
// seed an active row. After that the table is the runtime source of
// truth, so rotation can be done by writing a row instead of editing
// secrets and re-deploying.
import {
  Column,
  DataType,
  Default,
  Index,
  Model,
  PrimaryKey,
  Table,
} from 'sequelize-typescript';

export type JwksKeyStatus = 'active' | 'previous' | 'retired';

@Table({ tableName: 'jwks_keys', timestamps: false, underscored: true })
class JwksKey extends Model {
  // 'kid' header value. Tokens carry this so verifiers know which key.
  @PrimaryKey
  @Column({ type: DataType.STRING(255), allowNull: false })
  kid!: string;

  @Default('RS256')
  @Column({ type: DataType.STRING(16), allowNull: false })
  alg!: string;

  @Default('sig')
  @Column({ type: DataType.STRING(8), allowNull: false })
  use!: string;

  // Private key, PKCS8 PEM. Stays inside this service, never logged,
  // never returned by the API. The pino logger redacts this field by
  // name as a defence in depth.
  @Column({ type: DataType.TEXT, allowNull: false })
  private_pem!: string;

  // Public JWK as JSON. Served verbatim by /.well-known/jwks.json.
  @Column({ type: DataType.JSONB, allowNull: false })
  public_jwk!: Record<string, unknown>;

  @Default('active')
  @Index
  @Column({ type: DataType.STRING(16), allowNull: false })
  status!: JwksKeyStatus;

  @Default(DataType.NOW)
  @Column({ type: DataType.DATE, allowNull: false })
  created_at!: Date;

  @Column({ type: DataType.DATE, allowNull: true })
  rotated_at?: Date;
}

export default JwksKey;
