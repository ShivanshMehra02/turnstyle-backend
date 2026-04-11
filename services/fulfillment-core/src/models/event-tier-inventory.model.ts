// Tier-level inventory. For RESERVED tiers, the actual seats live in
// `event_seats` (one row per physical seat for this event). For GA tiers,
// we keep a single counter row here: `ga_capacity` total, `ga_held`
// currently held in non-expired holds, `ga_issued` issued in tickets.
//
// The branch on `kind` is the round-1 candidate trap: ReserveHolds takes
// a HoldItem with seat_ids OR ga_quantity, and the implementation has to
// pick the right code path based on this row.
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
} from 'sequelize-typescript';
import Tenant from './tenant.model';
import EventInventory from './event-inventory.model';

export type TierKind = 'reserved' | 'ga';

@Table({
  tableName: 'event_tier_inventory',
  timestamps: true,
  underscored: true,
  indexes: [
    { fields: ['event_id', 'tier_id'], unique: true },
  ],
})
class EventTierInventory extends Model {
  @PrimaryKey
  @Default(DataType.UUIDV4)
  @Column({ type: DataType.UUID, allowNull: false })
  declare id: string;

  @ForeignKey(() => Tenant)
  @Index
  @Column({ type: DataType.UUID, allowNull: false })
  tenant_id!: string;

  @BelongsTo(() => Tenant)
  tenant?: Tenant;

  @ForeignKey(() => EventInventory)
  @Index
  @Column({ type: DataType.UUID, allowNull: false })
  event_id!: string;

  @BelongsTo(() => EventInventory)
  event?: EventInventory;

  // Mirror of box-office event_tiers.id (caller-supplied).
  @Column({ type: DataType.UUID, allowNull: false })
  tier_id!: string;

  @Column({ type: DataType.STRING(64), allowNull: false })
  name!: string;

  @Column({ type: DataType.STRING(16), allowNull: false })
  kind!: TierKind;

  // GA only. NULL for reserved tiers (their capacity is the count of
  // event_seats rows mapped to this tier).
  @Column({ type: DataType.INTEGER, allowNull: true })
  ga_capacity?: number;

  // GA only. Live counters maintained in the same transaction as
  // hold/confirm/issue mutations.
  @Default(0)
  @Column({ type: DataType.INTEGER, allowNull: false })
  ga_held!: number;

  @Default(0)
  @Column({ type: DataType.INTEGER, allowNull: false })
  ga_issued!: number;
}

export default EventTierInventory;
