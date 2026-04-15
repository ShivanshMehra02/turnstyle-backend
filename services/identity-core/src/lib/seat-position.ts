// Auto-generates seat records for a reserved section based on its layout.
// For simple rectangular grids (row_curve=0, no overrides) positions are
// left null so the frontend computes them client-side from the grid params.
// For curved or irregular layouts the backend computes and stores explicit
// positions so the seat map renders correctly without client math.

import type { SectionLayout, SeatPosition } from './schemas/layout';

export interface GeneratedSeat {
  label: string;
  row: string;
  number: number;
  position: SeatPosition | null;
}

function rowLabel(index: number): string {
  let label = '';
  let n = index;
  do {
    label = String.fromCharCode(65 + (n % 26)) + label;
    n = Math.floor(n / 26) - 1;
  } while (n >= 0);
  return label;
}

export function computeSeatPositions(layout: SectionLayout): GeneratedSeat[] {
  const rows = layout.rows ?? 0;
  const defaultSeatsPerRow = layout.seats_per_row ?? 0;
  if (rows <= 0 || defaultSeatsPerRow <= 0) return [];

  const needsExplicitPositions =
    layout.row_curve !== 0 || (layout.row_overrides && Object.keys(layout.row_overrides).length > 0);

  const seats: GeneratedSeat[] = [];
  const rowSpacing = layout.row_spacing ?? 18;
  const seatSpacing = layout.seat_spacing ?? 14;

  for (let r = 0; r < rows; r++) {
    const row = rowLabel(r);
    const seatsInRow = layout.row_overrides?.[row]?.seats ?? defaultSeatsPerRow;
    const centerCol = (seatsInRow - 1) / 2;

    for (let s = 0; s < seatsInRow; s++) {
      const seatNumber = s + 1;
      let position: SeatPosition | null = null;

      if (needsExplicitPositions) {
        const x = s * seatSpacing;
        const distFromCenter = s - centerCol;
        const yOffset = (layout.row_curve ?? 0) * distFromCenter * distFromCenter;
        const y = r * rowSpacing + yOffset;
        position = { x: Math.round(x * 100) / 100, y: Math.round(y * 100) / 100 };
      }

      seats.push({
        label: `${row}${seatNumber}`,
        row,
        number: seatNumber,
        position,
      });
    }
  }

  return seats;
}
