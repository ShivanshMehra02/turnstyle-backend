// Unit tests for seat position computation. Pure logic — no DB needed.

import { computeSeatPositions } from '@/lib/seat-position';
import type { SectionLayout } from '@/lib/schemas/layout';

describe('computeSeatPositions', () => {
  it('simple grid (row_curve=0) returns null positions', () => {
    const layout: SectionLayout = {
      rows: 3,
      seats_per_row: 4,
      row_curve: 0,
    } as any;
    const seats = computeSeatPositions(layout);

    expect(seats).toHaveLength(12);
    expect(seats.every((s) => s.position === null)).toBe(true);
    expect(seats[0]!.label).toBe('A1');
    expect(seats[0]!.row).toBe('A');
    expect(seats[0]!.number).toBe(1);
    expect(seats[11]!.label).toBe('C4');
  });

  it('curved section computes explicit positions', () => {
    const layout: SectionLayout = {
      rows: 3,
      seats_per_row: 5,
      row_curve: 0.05,
      seat_spacing: 14,
      row_spacing: 18,
    } as any;
    const seats = computeSeatPositions(layout);

    expect(seats).toHaveLength(15);
    expect(seats.every((s) => s.position !== null)).toBe(true);

    // Middle seat of first row should have smallest y_offset (center of curve).
    const row0 = seats.filter((s) => s.row === 'A');
    const midSeat = row0[2]!; // seat 3 of 5 = center
    expect(midSeat.position!.y).toBeLessThanOrEqual(row0[0]!.position!.y);
  });

  it('row overrides produce variable seat counts', () => {
    const layout: SectionLayout = {
      rows: 3,
      seats_per_row: 10,
      row_curve: 0,
      row_overrides: { A: { seats: 8 } },
    } as any;
    const seats = computeSeatPositions(layout);

    const rowA = seats.filter((s) => s.row === 'A');
    const rowB = seats.filter((s) => s.row === 'B');
    const rowC = seats.filter((s) => s.row === 'C');

    expect(rowA).toHaveLength(8);
    expect(rowB).toHaveLength(10);
    expect(rowC).toHaveLength(10);
    // Has overrides → explicit positions computed.
    expect(seats.every((s) => s.position !== null)).toBe(true);
  });

  it('negative row_curve produces concave layout', () => {
    const layout: SectionLayout = {
      rows: 1,
      seats_per_row: 5,
      row_curve: -0.05,
      seat_spacing: 14,
      row_spacing: 18,
    } as any;
    const seats = computeSeatPositions(layout);

    // Edge seats should have lower y than center seat (concave = edges dip down).
    const edgeSeat = seats[0]!;
    const midSeat = seats[2]!;
    expect(edgeSeat.position!.y).toBeLessThan(midSeat.position!.y);
  });

  it('seat labels follow A..Z, AA, AB pattern', () => {
    const layout: SectionLayout = {
      rows: 28,
      seats_per_row: 1,
      row_curve: 0,
    } as any;
    const seats = computeSeatPositions(layout);

    expect(seats[0]!.row).toBe('A');
    expect(seats[25]!.row).toBe('Z');
    expect(seats[26]!.row).toBe('AA');
    expect(seats[27]!.row).toBe('AB');
  });

  it('returns empty array for zero rows or seats', () => {
    expect(computeSeatPositions({ rows: 0, seats_per_row: 4 } as any)).toEqual([]);
    expect(computeSeatPositions({ rows: 3, seats_per_row: 0 } as any)).toEqual([]);
  });
});
