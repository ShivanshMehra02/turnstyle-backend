// A ticket is the final, issued credential. One row per seat (reserved
// tiers) or one row per GA quantity unit (so a GA hold for qty=3 issues
// 3 ticket rows).
//
// Tickets carry a unique scan code that scanner-ingest validates. The
// `qr_payload` is the signed JWT that the buyer's wallet renders.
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
  Unique,
} from 'sequelize-typescript';
import Tenant from './tenant.model';
import EventInventory from './event-inventory.model';
import EventTierInventory, { TierKind } from './event-tier-inventory.model';
import Buyer from './buyer.model';

export type TicketStatus = 'issued' | 'revoked' | 'redeemed';

@Table({ tableName: 'tickets', timestamps: true, underscored: true })
class Ticket extends Model {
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

  @ForeignKey(() => EventTierInventory)
  @Column({ type: DataType.UUID, allowNull: false })
  tier_id!: string;

  @BelongsTo(() => EventTierInventory)
  tier?: EventTierInventory;

  // Reserved tickets reference the specific seat row. NULL for GA tickets.
  @Column({ type: DataType.UUID, allowNull: true })
  event_seat_id?: string;

  @Column({ type: DataType.STRING(16), allowNull: false })
  kind!: TierKind;

  @ForeignKey(() => Buyer)
  @Index
  @Column({ type: DataType.UUID, allowNull: false })
  buyer_id!: string;

  @BelongsTo(() => Buyer)
  buyer?: Buyer;

  // box-office's order id. Opaque.
  @Index
  @Column({ type: DataType.UUID, allowNull: false })
  order_id!: string;

  // The unique scan code embedded in the QR. We hash and store the hash
  // so leaked DB dumps don't grant impersonation.
  @Unique
  @Column({ type: DataType.STRING(128), allowNull: false })
  scan_code_hash!: string;

  // The signed JWT payload the wallet renders. Generated once and stored.
  @Column({ type: DataType.TEXT, allowNull: false })
  qr_payload!: string;

  @Default('issued')
  @Index
  @Column({ type: DataType.STRING(16), allowNull: false })
  status!: TicketStatus;

  @Column({ type: DataType.DATE, allowNull: true })
  redeemed_at?: Date;

  @Column({ type: DataType.UUID, allowNull: true })
  redeemed_by_device_id?: string;
}

export default Ticket;
