// Venues support two ownership types:
//   - Platform (tenant_id = NULL): visible to all organizers, managed by admins
//   - Organizer (tenant_id = <uuid>): private to that tenant
//
// Sections belong to venues, seats belong to sections. Both inherit
// visibility transitively through the venue's tenant scope.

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

  @Index
  @Column({ type: DataType.UUID, allowNull: true })
  tenant_id!: string | null;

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

  @Column({ type: DataType.JSONB, allowNull: false, defaultValue: {} })
  layout!: Record<string, unknown>;

  @Default(1)
  @Column({ type: DataType.INTEGER, allowNull: false })
  version!: number;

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

  // Only meaningful for GA sections. Reserved sections enumerate seats.
  @Column({ type: DataType.INTEGER, allowNull: true })
  capacity?: number;

  @Column({ type: DataType.JSONB, allowNull: false, defaultValue: {} })
  layout!: Record<string, unknown>;

  @Default(1)
  @Column({ type: DataType.INTEGER, allowNull: false })
  version!: number;

  @HasMany(() => Seat)
  seats?: Seat[];
}

@Table({ tableName: 'seats', timestamps: true, underscored: true })
class Seat extends Model {
  @PrimaryKey
  @Default(DataType.UUIDV4)
  @Column({ type: DataType.UUID, allowNull: false })
  id!: string;

  @ForeignKey(() => Section)
  @Index
  @Column({ type: DataType.UUID, allowNull: false })
  section_id!: string;

  @BelongsTo(() => Section)
  section?: Section;

  @Column({ type: DataType.STRING(16), allowNull: false })
  label!: string;

  @Column({ type: DataType.STRING(8), allowNull: false })
  row!: string;

  @Column({ type: DataType.INTEGER, allowNull: false })
  number!: number;

  @Column({ type: DataType.JSONB, allowNull: true })
  position!: { x: number; y: number } | null;
}

export { Venue, Section, Seat };
export default Venue;
