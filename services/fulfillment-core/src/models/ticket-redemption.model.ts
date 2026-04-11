// Per-attempt redemption audit row. See migration
// 20260408000110-create-ticket-redemptions for the table contract: at most
// one is_first=true row per ticket (enforced by partial unique index),
// audit rows for every duplicate scan attempt with is_first=false. The
// double-scan e2e in tests/e2e/scenarios/double-scan.test.ts queries this
// table directly to assert exactly-once semantics.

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
import Ticket from './ticket.model';

@Table({
  tableName: 'ticket_redemptions',
  timestamps: true,
  underscored: true,
})
class TicketRedemption extends Model {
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

  @ForeignKey(() => Ticket)
  @Index
  @Column({ type: DataType.UUID, allowNull: false })
  ticket_id!: string;

  @BelongsTo(() => Ticket)
  ticket?: Ticket;

  @Default(DataType.NOW)
  @Column({ type: DataType.DATE, allowNull: false })
  redeemed_at!: Date;

  @Column({ type: DataType.UUID, allowNull: false })
  scanner_id!: string;

  @Column({ type: DataType.STRING(64), allowNull: true })
  gate?: string;

  @Column({ type: DataType.BOOLEAN, allowNull: false })
  is_first!: boolean;
}

export default TicketRedemption;
