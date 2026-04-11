// Seat state machine — pure logic helper.
//
// EventSeat status transitions, mirroring the comment block at the top
// of `src/models/event-seat.model.ts`:
//
//   available -> held       (ReserveHolds)
//   held      -> confirmed  (ConfirmHolds)
//   confirmed -> issued     (IssueTickets)
//   held      -> available  (ReleaseHolds)
//
// Redemption is NOT a seat status transition — redemption flips the
// `tickets.status` row, not `event_seats.status`. Issued is the
// terminal seat status. RevokeTickets does not roll back the seat
// (the seat stays `issued` for audit; the ticket carries the
// revocation).
//
// This module exists so unit tests can hit the predicate without
// standing up Sequelize. The query layer in `src/db/queries/holds.ts`
// applies these transitions inline.

import type { SeatStatus } from "../models/event-seat.model";

const LEGAL_TRANSITIONS: ReadonlyArray<readonly [SeatStatus, SeatStatus]> = [
  ["available", "held"],
  ["held", "confirmed"],
  ["confirmed", "issued"],
  ["held", "available"],
];

export function canTransition(from: SeatStatus, to: SeatStatus): boolean {
  return LEGAL_TRANSITIONS.some(([f, t]) => f === from && t === to);
}

export function assertLegalTransition(from: SeatStatus, to: SeatStatus): void {
  if (!canTransition(from, to)) {
    throw new Error(`illegal seat transition: ${from} -> ${to}`);
  }
}
