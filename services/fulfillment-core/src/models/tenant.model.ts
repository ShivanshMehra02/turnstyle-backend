// Local projection of tenants. Identity-core is authoritative.
// Updated via SyncTenant. Used as the parent FK for every tenant-scoped row.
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

@Table({ tableName: 'tenants', timestamps: true, underscored: true })
class Tenant extends Model {
  @PrimaryKey
  @Column({ type: DataType.UUID, allowNull: false })
  declare id: string;

  @Unique
  @Column({ type: DataType.STRING(255), allowNull: false })
  name!: string;

  @Index
  @Default('active')
  @Column({ type: DataType.STRING(32), allowNull: false })
  status!: string;

  @Default(0)
  @Column({ type: DataType.BIGINT, allowNull: false })
  declare version: number;

  @Column({ type: DataType.DATE, allowNull: true })
  synced_at?: Date;
}

export default Tenant;
