// Local projection of buyers. Global, no tenant_id.
// Used as the holder of issued tickets.
import {
  Column,
  DataType,
  Default,
  Model,
  PrimaryKey,
  Table,
  Unique,
} from 'sequelize-typescript';

@Table({ tableName: 'buyers', timestamps: true, underscored: true })
class Buyer extends Model {
  @PrimaryKey
  @Column({ type: DataType.UUID, allowNull: false })
  declare id: string;

  @Unique
  @Column({ type: DataType.STRING(255), allowNull: false })
  email!: string;

  @Column({ type: DataType.STRING(255), allowNull: true })
  display_name?: string;

  @Unique
  @Column({ type: DataType.STRING(255), allowNull: false })
  auth_id!: string;

  @Default(0)
  @Column({ type: DataType.BIGINT, allowNull: false })
  declare version: number;
}

export default Buyer;
