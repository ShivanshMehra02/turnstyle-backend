// Per-event inventory. Created by box-office calling
// FulfillmentService.UpsertEventInventory at event publish time. Box-office
// passes in the venue id, the tier definitions, and (for reserved tiers)
// the section ids that map to each tier. Fulfillment expands this into
// the per-seat rows used by the holds engine.
//
// IMPORTANT: this is the ONLY thing fulfillment-core knows about an event.
// It does not know the event name, the price, the date, or the buyer-facing
// description. Box-office owns the catalog; fulfillment owns the inventory.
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

@Table({ tableName: 'event_inventory', timestamps: true, underscored: true })
class EventInventory extends Model {
  @PrimaryKey
  @Column({ type: DataType.UUID, allowNull: false })
  declare id: string; // mirrors box-office events.id (caller-supplied)

  @ForeignKey(() => Tenant)
  @Index
  @Column({ type: DataType.UUID, allowNull: false })
  tenant_id!: string;

  @BelongsTo(() => Tenant)
  tenant?: Tenant;

  // Mirror of identity-core venues.id. Read-only here.
  @Column({ type: DataType.UUID, allowNull: false })
  venue_id!: string;

  @Default('open')
  @Index
  @Column({ type: DataType.STRING(32), allowNull: false })
  status!: string; // 'open' | 'frozen' | 'closed'

  @Column({ type: DataType.DATE, allowNull: false })
  starts_at!: Date;

  @Column({ type: DataType.DATE, allowNull: false })
  ends_at!: Date;

  // Bumped on UpsertEventInventory; downstream RPCs return the version
  // that was current when they read it.
  @Default(0)
  @Column({ type: DataType.BIGINT, allowNull: false })
  declare version: number;

  @HasMany(() => require('./event-tier-inventory.model').default)
  tiers?: any[];
}

export default EventInventory;
