// Unit tests for venue/section layout Zod schemas.

import {
  venueLayoutSchema,
  sectionLayoutSchema,
} from '@/lib/schemas/layout';

describe('venueLayoutSchema', () => {
  it('valid layout passes', () => {
    const result = venueLayoutSchema.safeParse({
      viewbox_width: 1200,
      viewbox_height: 800,
      stage: { x: 100, y: 50, width: 200, height: 40, label: 'STAGE' },
    });
    expect(result.success).toBe(true);
  });

  it('missing required viewbox fields fails', () => {
    const result = venueLayoutSchema.safeParse({});
    expect(result.success).toBe(false);
  });
});

describe('sectionLayoutSchema', () => {
  it('valid section layout passes with defaults applied', () => {
    const result = sectionLayoutSchema.safeParse({
      x: 100,
      y: 200,
      width: 300,
      height: 150,
      rows: 5,
      seats_per_row: 10,
    });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.seat_spacing).toBe(14);
      expect(result.data.row_spacing).toBe(18);
      expect(result.data.row_curve).toBe(0);
    }
  });

  it('rotation out of range fails', () => {
    const result = sectionLayoutSchema.safeParse({
      x: 0, y: 0, width: 100, height: 100,
      rotation: 200,
    });
    expect(result.success).toBe(false);
  });

  it('rotation within range passes', () => {
    const result = sectionLayoutSchema.safeParse({
      x: 0, y: 0, width: 100, height: 100,
      rotation: -90,
    });
    expect(result.success).toBe(true);
  });

  it('row_curve out of range fails', () => {
    const result = sectionLayoutSchema.safeParse({
      x: 0, y: 0, width: 100, height: 100,
      rows: 3, seats_per_row: 4,
      row_curve: 2,
    });
    expect(result.success).toBe(false);
  });
});
