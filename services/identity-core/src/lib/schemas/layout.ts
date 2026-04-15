import { z } from 'zod';

const hexColor = z.string().regex(/^#[0-9a-fA-F]{6}$/);

const stageSchema = z.object({
  x: z.number(),
  y: z.number(),
  width: z.number().positive(),
  height: z.number().positive(),
  label: z.string().optional(),
});

export const venueLayoutSchema = z.object({
  viewbox_width: z.number().int().positive(),
  viewbox_height: z.number().int().positive(),
  stage: stageSchema.nullable().optional(),
  background_color: hexColor.optional(),
  label_color: hexColor.optional(),
});

export const sectionLayoutSchema = z.object({
  x: z.number(),
  y: z.number(),
  width: z.number().positive(),
  height: z.number().positive(),
  rotation: z.number().min(-180).max(180).default(0),
  rows: z.number().int().positive().optional(),
  seats_per_row: z.number().int().positive().optional(),
  row_curve: z.number().min(-1).max(1).default(0),
  row_spacing: z.number().positive().default(18),
  seat_spacing: z.number().positive().default(14),
  seat_radius: z.number().positive().default(5),
  label_position: z.enum(['top', 'center', 'bottom']).default('top'),
  fill_color: hexColor.optional(),
  stroke_color: hexColor.optional(),
  row_overrides: z
    .record(z.string(), z.object({ seats: z.number().int().positive() }))
    .optional(),
});

export const seatPositionSchema = z.object({
  x: z.number(),
  y: z.number(),
});

export type VenueLayout = z.infer<typeof venueLayoutSchema>;
export type SectionLayout = z.infer<typeof sectionLayoutSchema>;
export type SeatPosition = z.infer<typeof seatPositionSchema>;
