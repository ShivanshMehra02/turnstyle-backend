// A hold is a temporary reservation created by ReserveHolds. It owns one
// or more hold_items (one per tier). Each hold has a hard expires_at —
// after that point a sweep job releases the hold and frees the seats.
//
// box-office's order_id is stored here as a reverse-pointer for ops use,
// but fulfillment treats it opaquely — it never queries box-office about
// orders.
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
} from 'sequelize-typescript';
import Tenant from './tenant.model';
import EventInventory from './event-inventory.model';

export type HoldStatus =
  | 'active'
  | 'confirmed'
  | 'released'
  | 'expired'
  | 'consumed';

@Table({ tableName: 'holds', timestamps: true, underscored: true })
class Hold extends Model {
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

  // box-office's order id. Opaque to fulfillment.
  @Index
  @Column({ type: DataType.UUID, allowNull: false })
  order_id!: string;

  @Default('active')
  @Index
  @Column({ type: DataType.STRING(16), allowNull: false })
  status!: HoldStatus;

  @Column({ type: DataType.DATE, allowNull: false })
  expires_at!: Date;

  @HasMany(() => require('./hold-item.model').default)
  items?: any[];
}

export default Hold;
