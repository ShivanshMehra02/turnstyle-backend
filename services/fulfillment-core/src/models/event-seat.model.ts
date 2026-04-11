// Per-event seat row, only for RESERVED tiers. One row per physical seat
// per event. Carries the current allocation status of that seat for that
// event. Status transitions are the inverse of the order saga:
//
//   available -> held -> confirmed -> issued
//                    \-> available (on release)
//
// IMPORTANT: there is no global "seat status" — every event has its own
// row, so the same physical seat can be available for event A and held
// for event B at the same time. The `event_id + section_id + seat_label`
// composite is the natural key.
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
import EventTierInventory from './event-tier-inventory.model';

export type SeatStatus = 'available' | 'held' | 'confirmed' | 'issued';

@Table({
  tableName: 'event_seats',
  timestamps: true,
  underscored: true,
  indexes: [
    { fields: ['event_id', 'section_id', 'seat_label'], unique: true },
    { fields: ['event_id', 'status'] },
    { fields: ['hold_id'] },
  ],
})
class EventSeat extends Model {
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
  @Column({ type: DataType.UUID, allowNull: false })
  event_id!: string;

  @BelongsTo(() => EventInventory)
  event?: EventInventory;

  // Mirror of identity-core sections.id.
  @Column({ type: DataType.UUID, allowNull: false })
  section_id!: string;

  // Stable seat label like 'A12' or '101-FLOOR-3'.
  @Column({ type: DataType.STRING(64), allowNull: false })
  seat_label!: string;

  @ForeignKey(() => EventTierInventory)
  @Column({ type: DataType.UUID, allowNull: false })
  tier_id!: string;

  @Default('available')
  @Column({ type: DataType.STRING(16), allowNull: false })
  status!: SeatStatus;

  // The hold that currently owns this seat (if status='held' or 'confirmed').
  @Column({ type: DataType.UUID, allowNull: true })
  hold_id?: string;

  // The ticket that was issued for this seat (if status='issued').
  @Column({ type: DataType.UUID, allowNull: true })
  ticket_id?: string;
}

export default EventSeat;
