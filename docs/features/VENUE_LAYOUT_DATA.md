# Backend Feature Spec: Venue Layout Data for Seat Map Rendering

**Status**: Required — blocks the interactive seat map component on the frontend.

**Owner service**: identity-core (extends venue/section/seat models).

## Problem

The frontend renders an interactive SVG seat map. It needs geometric data — where sections are positioned within a venue, how seats are laid out within sections — that the backend doesn't currently store. Without this, the frontend has no way to render a meaningful seat map.

## Schema extensions

### `venues` table — new `layout` JSONB column

```sql
ALTER TABLE venues ADD COLUMN layout JSONB DEFAULT '{}';
```

Shape:
```json
{
  "viewbox_width": 1200,
  "viewbox_height": 800,
  "stage": {
    "x": 300,
    "y": 0,
    "width": 600,
    "height": 60,
    "label": "STAGE"
  },
  "background_color": "#1a1a2e",
  "label_color": "#ffffff"
}
```

| Field | Type | Required | Description |
|---|---|---|---|
| `viewbox_width` | integer | Yes | SVG viewBox width in logical units |
| `viewbox_height` | integer | Yes | SVG viewBox height in logical units |
| `stage` | object \| null | No | Stage element position. Null for venues without a stage (e.g., convention halls). |
| `stage.x` | number | Yes | X position of stage top-left |
| `stage.y` | number | Yes | Y position of stage top-left |
| `stage.width` | number | Yes | Stage width |
| `stage.height` | number | Yes | Stage height |
| `stage.label` | string | No | Label text rendered on stage. Default: "STAGE" |
| `background_color` | string | No | Hex color for venue background. Default: dark theme. |
| `label_color` | string | No | Hex color for labels. Default: white. |

### `sections` table — new `layout` JSONB column

```sql
ALTER TABLE sections ADD COLUMN layout JSONB DEFAULT '{}';
```

Shape:
```json
{
  "x": 100,
  "y": 150,
  "width": 300,
  "height": 200,
  "rotation": -15,
  "rows": 10,
  "seats_per_row": 12,
  "row_curve": 0.05,
  "row_spacing": 18,
  "seat_spacing": 14,
  "seat_radius": 5,
  "label_position": "top",
  "fill_color": "#2d3748",
  "stroke_color": "#4a5568"
}
```

| Field | Type | Required | Description |
|---|---|---|---|
| `x` | number | Yes | X position of section top-left within the venue viewBox |
| `y` | number | Yes | Y position of section top-left |
| `width` | number | Yes | Section bounding box width |
| `height` | number | Yes | Section bounding box height |
| `rotation` | number | No | Rotation angle in degrees around the section's center. Default: 0. Used for angled side sections. |
| `rows` | integer | Yes (reserved) | Number of seat rows. Ignored for GA sections. |
| `seats_per_row` | integer | Yes (reserved) | Seats per row. Can vary per row (see `row_overrides`). |
| `row_curve` | number | No | Curvature factor (0 = straight, positive = convex toward stage). Default: 0. |
| `row_spacing` | number | No | Vertical spacing between rows in logical units. Default: 18. |
| `seat_spacing` | number | No | Horizontal spacing between seats. Default: 14. |
| `seat_radius` | number | No | SVG circle radius for seats. Default: 5. |
| `label_position` | `top \| center \| bottom` | No | Where to render the section name label. Default: `top`. |
| `fill_color` | string | No | Section background fill. |
| `stroke_color` | string | No | Section border stroke. |
| `row_overrides` | object | No | Per-row overrides. Key is row letter, value is `{ seats: int }`. For irregular layouts. |

### `seats` table — new `position` JSONB column

```sql
ALTER TABLE seats ADD COLUMN position JSONB DEFAULT NULL;
```

Shape:
```json
{
  "x": 10,
  "y": 10
}
```

These are coordinates **relative to the section's top-left corner**. If `position` is NULL (the default for auto-generated seats), the frontend computes position from the section's row/column grid configuration:

```
seat.x = col_index * seat_spacing
seat.y = row_index * row_spacing + (row_curve * col_distance_from_center^2)
```

Explicit `position` is for irregular/hand-placed seats. The admin venue editor can set these.

## Seat position computation

The backend's auto-seat-generation (on section create) should store explicit positions only if `row_curve != 0` or `row_overrides` exist. For simple rectangular grids, the frontend computes positions client-side from the grid parameters, which saves storage and makes re-layout cheap.

Decision rule:
- Simple grid (row_curve=0, no overrides): seats stored with `position: NULL`. Frontend computes.
- Curved or irregular: backend computes and stores `position` for each seat at creation time.

## API surface

Layout data is included inline in the existing venue and section endpoints defined in `VENUE_MANAGEMENT.md`. No separate layout endpoints needed — the layout is just JSONB columns on the existing tables.

The `PUT /v1/venues/:venueId` and `PUT /v1/venues/:venueId/sections/:sectionId` endpoints accept `layout` in the request body for the venue editor.

## Validation

Layout JSONB should be validated server-side with a Zod schema to prevent garbage data:

```typescript
const sectionLayoutSchema = z.object({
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
  fill_color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
  stroke_color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
  row_overrides: z.record(z.string(), z.object({ seats: z.number().int().positive() })).optional(),
});
```

## Seed data

The existing venue seed data should include layout metadata for the interview repo's sample venues so the seat map is functional out of the box. At minimum, one venue with 3-4 sections (including one angled/curved section) and 200-500 total seats.
