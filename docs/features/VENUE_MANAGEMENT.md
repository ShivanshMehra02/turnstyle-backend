# Backend Feature Spec: Venue Management API

**Status**: Required — blocks frontend venue picker, seat map, event creation, and admin venue management.

**Owner service**: identity-core (source of truth for venues, sections, seats). Projections synced to box-office, fulfillment-core, scanner-ingest via existing `TenantSyncService`.

## Ownership model change

Venues gain a nullable `tenant_id` column. Two ownership types:

| Type | `tenant_id` | Description |
|---|---|---|
| Platform | `NULL` | Turnstyle public. Visible to all organizers. Created/edited by platform admin only. |
| Organizer | `<uuid>` | Private to that organizer. Created/edited by the owning tenant. Visible only to that tenant + platform admins. |

Sections and seats are scoped transitively through their venue — no separate `tenant_id` on these tables.

## Schema changes

### `venues` table (identity-core)

Add column:

```sql
ALTER TABLE venues ADD COLUMN tenant_id UUID REFERENCES tenants(tenant_id) ON DELETE CASCADE;
-- NULL = platform venue, non-NULL = organizer venue
```

### RLS policy changes on `venues`

Replace the current "all authenticated can read" policy with:

```sql
-- Authenticated users: see platform venues + own tenant's venues
CREATE POLICY venues_authenticated ON venues
  FOR SELECT TO authenticated
  USING (tenant_id IS NULL OR tenant_id IN (SELECT unnest(auth.user_tenant_ids(auth.get_user_id()))));

-- nucleus_services: see platform venues + the tenant set by session context
CREATE POLICY venues_services ON venues
  FOR ALL TO nucleus_services
  USING (tenant_id IS NULL OR tenant_id = auth.get_tenant_id());

-- nucleus_owner: unrestricted
CREATE POLICY venues_owner ON venues
  FOR ALL TO nucleus_owner
  USING (true);
```

Same pattern for `sections` and `seats` (join through venue_id to inherit tenant scope).

### New columns for layout metadata

See `VENUE_LAYOUT_DATA.md` for the full layout schema extension.

## REST endpoints

All endpoints on identity-core (`http://localhost:3003`).

---

### `GET /v1/venues`

List venues visible to the caller.

**Auth**: JWT required.

**Query params**:
| Param | Type | Default | Description |
|---|---|---|---|
| `owner_type` | `platform \| organizer \| all` | `all` | Filter by ownership type |
| `tenant_id` | `uuid` | — | Filter to a specific tenant's venues (admin only) |
| `limit` | `integer` | `50` | Page size |
| `cursor` | `string` | — | Pagination cursor |

**Response** `200`:
```json
{
  "data": [
    {
      "venue_id": "uuid",
      "name": "Phoenix Auditorium",
      "slug": "phoenix-auditorium",
      "city": "Bengaluru",
      "country": "IN",
      "timezone": "Asia/Kolkata",
      "owner_type": "platform",
      "tenant_id": null,
      "section_count": 5,
      "total_seat_count": 2400,
      "created_at": "2026-01-15T10:00:00Z"
    },
    {
      "venue_id": "uuid",
      "name": "Our Training Hall",
      "owner_type": "organizer",
      "tenant_id": "uuid",
      ...
    }
  ],
  "pagination": { "next_cursor": "..." }
}
```

**RLS**: the query automatically filters by the caller's tenant access. Admins (nucleus_owner) see all. Organizers see platform venues + their own.

---

### `POST /v1/venues`

Create a venue.

**Auth**: JWT required. Platform venues require platform admin. Organizer venues require `admin` or `owner` role on the tenant.

**Headers**: `Idempotency-Key` (required), `X-Tenant-Id` (required for organizer venues, omit for platform venues).

**Request body**:
```json
{
  "name": "Our Training Hall",
  "city": "Bengaluru",
  "country": "IN",
  "timezone": "Asia/Kolkata",
  "owner_type": "organizer"
}
```

If `owner_type` is `organizer`, the `tenant_id` is taken from the `X-Tenant-Id` header. If `platform`, the caller must be a platform admin and `tenant_id` is set to NULL.

**Response** `201`:
```json
{
  "venue_id": "uuid",
  "name": "Our Training Hall",
  "slug": "our-training-hall",
  "city": "Bengaluru",
  "country": "IN",
  "timezone": "Asia/Kolkata",
  "owner_type": "organizer",
  "tenant_id": "uuid",
  "version": 1,
  "created_at": "2026-04-11T10:00:00Z"
}
```

**Idempotency**: standard `(tenant_id, scope='venue', key)` tuple. Replay returns original response.

**Post-create**: enqueue `SyncVenue` to downstream services (box-office, fulfillment-core, scanner-ingest). Follow the same sync chain pattern as `SyncTenant`.

---

### `GET /v1/venues/:venueId`

Get venue detail.

**Auth**: JWT required. RLS enforces visibility.

**Response** `200`:
```json
{
  "venue_id": "uuid",
  "name": "Phoenix Auditorium",
  "slug": "phoenix-auditorium",
  "city": "Bengaluru",
  "country": "IN",
  "timezone": "Asia/Kolkata",
  "owner_type": "platform",
  "tenant_id": null,
  "layout": {
    "viewbox_width": 1200,
    "viewbox_height": 800,
    "stage": { "x": 300, "y": 0, "width": 600, "height": 60 }
  },
  "version": 3,
  "created_at": "2026-01-15T10:00:00Z",
  "updated_at": "2026-03-20T14:30:00Z"
}
```

---

### `PUT /v1/venues/:venueId`

Update venue metadata and/or layout.

**Auth**: platform admin for platform venues, tenant admin/owner for organizer venues.

**Headers**: `Idempotency-Key` (required).

**Request body** (partial update):
```json
{
  "name": "Phoenix Auditorium (Renovated)",
  "layout": {
    "viewbox_width": 1400,
    "viewbox_height": 900,
    "stage": { "x": 350, "y": 0, "width": 700, "height": 70 }
  },
  "expected_version": 3
}
```

**Optimistic concurrency**: `expected_version` required. Returns `409 VERSION_CONFLICT` if stale.

**Response** `200`: updated venue object with incremented `version`.

---

### `GET /v1/venues/:venueId/sections`

List sections for a venue.

**Auth**: JWT required. RLS via venue ownership.

**Response** `200`:
```json
{
  "data": [
    {
      "section_id": "uuid",
      "venue_id": "uuid",
      "name": "Orchestra Left",
      "kind": "reserved",
      "capacity": 120,
      "layout": {
        "x": 100,
        "y": 150,
        "width": 300,
        "height": 200,
        "rotation": -15,
        "rows": 10,
        "seats_per_row": 12,
        "row_curve": 0.05
      },
      "seat_count": 120,
      "created_at": "2026-01-15T10:00:00Z"
    }
  ]
}
```

---

### `POST /v1/venues/:venueId/sections`

Create a section within a venue.

**Auth**: same as venue write access.

**Headers**: `Idempotency-Key` (required).

**Request body**:
```json
{
  "name": "Orchestra Left",
  "kind": "reserved",
  "layout": {
    "x": 100,
    "y": 150,
    "width": 300,
    "height": 200,
    "rotation": -15,
    "rows": 10,
    "seats_per_row": 12,
    "row_curve": 0.05
  }
}
```

**Auto-seat generation**: if `kind` is `reserved`, the backend auto-generates `rows * seats_per_row` seat records with labels like `A1`, `A2`, ..., `J12`. The seat positions within the section are computed from the row/column grid and the section's layout.

If `kind` is `ga`, no seats are generated. The section has a `capacity` equal to `rows * seats_per_row` (or an explicit `capacity` field in the request for GA).

**Response** `201`: section object with `seat_count` populated.

---

### `PUT /v1/venues/:venueId/sections/:sectionId`

Update section metadata, layout, or row configuration.

**Auth**: same as venue write access.

**Request body** (partial):
```json
{
  "name": "Orchestra Left (Extended)",
  "layout": { "rows": 12, "seats_per_row": 14 },
  "expected_version": 1
}
```

If row configuration changes for a reserved section, the backend regenerates seat records (deletes and recreates). This is only allowed if no events reference this section (no rows in `event_tier_sections`). If events exist, return `409 FAILED_PRECONDITION: section is in use by events`.

---

### `DELETE /v1/venues/:venueId/sections/:sectionId`

Delete a section and its seats.

**Auth**: same as venue write access.

**Precondition**: no events reference this section. Returns `409` if in use.

**Response** `204`.

---

### `GET /v1/venues/:venueId/sections/:sectionId/seats`

List seats in a section.

**Auth**: JWT required.

**Response** `200`:
```json
{
  "data": [
    {
      "seat_id": "uuid",
      "section_id": "uuid",
      "label": "A1",
      "row": "A",
      "number": 1,
      "position": { "x": 10, "y": 10 },
      "created_at": "2026-01-15T10:00:00Z"
    }
  ]
}
```

For the seat map, the frontend combines this with section layout data to render each seat at its computed SVG position.

---

## Sync implications

### New sync RPC: `SyncVenue`

Add to `sync.proto`:

```protobuf
message VenueProjection {
  string venue_id = 1;
  optional string tenant_id = 2;  // null for platform venues
  string name = 3;
  string slug = 4;
  string city = 5;
  string country = 6;
  string timezone = 7;
  string owner_type = 8;          // "platform" | "organizer"
  int32 version = 9;
  google.protobuf.Timestamp updated_at = 10;
}

message SectionProjection {
  string section_id = 1;
  string venue_id = 2;
  string name = 3;
  string kind = 4;
  int32 capacity = 5;
  int32 version = 6;
}
```

Receivers: box-office, fulfillment-core, scanner-ingest.

For organizer venues: sync only pushes to downstream services when they already have the tenant projection (i.e., after `SyncTenant` has succeeded for that tenant). Platform venues are pushed to all services unconditionally.

## Migration checklist

1. Add `tenant_id` nullable FK on `venues` table
2. Update RLS policies on `venues`, `sections`
3. Add layout columns (see `VENUE_LAYOUT_DATA.md`)
4. Implement REST endpoints above
5. Add `SyncVenue` + `SyncSection` to sync proto and receivers
6. Add auto-seat-generation logic in section creation
7. Integration tests: platform venue CRUD, organizer venue CRUD, RLS isolation (organizer A can't see organizer B's venues), admin sees all
