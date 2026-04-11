// Venues are platform-owned (shared across tenants). Sections belong to
// venues and are immutable physical layouts. Tenants get read access via
// the SyncTenant push chain, which copies these into their own projection.
//
// No tenant_id here — these tables are global catalog.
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

@Table({ tableName: 'venues', timestamps: true, underscored: true })
class Venue extends Model {
  @PrimaryKey
  @Default(DataType.UUIDV4)
  @Column({ type: DataType.UUID, allowNull: false })
  id!: string;

  @Unique
  @Index
  @Column({ type: DataType.STRING(128), allowNull: false })
  slug!: string;

  @Column({ type: DataType.STRING(255), allowNull: false })
  name!: string;

  @Index
  @Column({ type: DataType.STRING(128), allowNull: false })
  city!: string;

  @Column({ type: DataType.STRING(2), allowNull: false })
  country!: string;

  @Column({ type: DataType.STRING(64), allowNull: false })
  timezone!: string;

  @HasMany(() => Section)
  sections?: Section[];
}

export type SectionKind = 'reserved' | 'ga';

@Table({
  tableName: 'sections',
  timestamps: true,
  underscored: true,
  indexes: [{ unique: true, fields: ['venue_id', 'name'] }],
})
class Section extends Model {
  @PrimaryKey
  @Default(DataType.UUIDV4)
  @Column({ type: DataType.UUID, allowNull: false })
  id!: string;

  @ForeignKey(() => Venue)
  @Index
  @Column({ type: DataType.UUID, allowNull: false })
  venue_id!: string;

  @BelongsTo(() => Venue)
  venue?: Venue;

  @Column({ type: DataType.STRING(128), allowNull: false })
  name!: string;

  @Column({ type: DataType.STRING(16), allowNull: false })
  kind!: SectionKind;

  // Only meaningful for GA sections. Reserved sections enumerate seats
  // in fulfillment-core's `seats` table instead.
  @Column({ type: DataType.INTEGER, allowNull: true })
  capacity?: number;
}

export { Venue, Section };
export default Venue;
