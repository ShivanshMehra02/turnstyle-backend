// One row per tier within a hold. Reserved tiers list seat_ids; GA tiers
// just record a quantity. The branch on `kind` mirrors event_tier_inventory.
//
// `seat_ids` is stored as a JSONB array of event_seats.id values. Looking
// up a seat's hold goes through event_seats.hold_id; this column is the
// inverse for fast "show me everything in this hold" reads.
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
import Hold from './hold.model';
import EventTierInventory, { TierKind } from './event-tier-inventory.model';

@Table({ tableName: 'hold_items', timestamps: true, underscored: true })
class HoldItem extends Model {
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

  @ForeignKey(() => Hold)
  @Index
  @Column({ type: DataType.UUID, allowNull: false })
  hold_id!: string;

  @BelongsTo(() => Hold)
  hold?: Hold;

  @ForeignKey(() => EventTierInventory)
  @Column({ type: DataType.UUID, allowNull: false })
  tier_id!: string;

  @BelongsTo(() => EventTierInventory)
  tier?: EventTierInventory;

  @Column({ type: DataType.STRING(16), allowNull: false })
  kind!: TierKind;

  // Reserved tiers: list of event_seats.id values held by this item.
  @Column({ type: DataType.JSONB, allowNull: true })
  seat_ids?: string[];

  // GA tiers: number of "seats" held in the counter.
  @Column({ type: DataType.INTEGER, allowNull: true })
  ga_quantity?: number;
}

export default HoldItem;
