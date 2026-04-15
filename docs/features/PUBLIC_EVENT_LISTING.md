# Backend Feature Spec: Public Cross-Tenant Event Listing

**Status**: Required — blocks buyer event discovery page.

**Owner service**: box-office

## Problem

The current `GET /events` endpoint on box-office is tenant-scoped (requires `X-Tenant-Id` header, queries within RLS boundary). Buyers need to browse events across all organizers without knowing any tenant_id upfront.

## Endpoint

### `GET /v1/public/events`

Public event listing. No tenant scope. Returns only events that are currently on sale.

**Auth**: None required for listing. The endpoint runs as a service-level read (using the `nucleus_services` role with no tenant filter, or a dedicated `public_reader` role that can read events where `status = 'on_sale'`).

**Query params**:
| Param | Type | Default | Description |
|---|---|---|---|
| `venue_id` | uuid | — | Filter by venue |
| `city` | string | — | Filter by venue city (case-insensitive partial match) |
| `from_date` | ISO date | today | Events starting on or after this date |
| `to_date` | ISO date | — | Events starting on or before this date |
| `min_price_cents` | integer | — | Minimum tier price |
| `max_price_cents` | integer | — | Maximum tier price |
| `q` | string | — | Full-text search on event name and description |
| `sort` | `date_asc \| date_desc \| name_asc \| price_asc` | `date_asc` | Sort order |
| `limit` | integer | 20 | Page size (max 50) |
| `cursor` | string | — | Pagination cursor |

**Response** `200`:
```json
{
  "data": [
    {
      "event_id": "uuid",
      "name": "Summer Music Festival 2026",
      "slug": "summer-music-festival-2026",
      "description": "A night of...",
      "organizer": {
        "tenant_id": "uuid",
        "name": "LiveNation Events"
      },
      "venue": {
        "venue_id": "uuid",
        "name": "Phoenix Auditorium",
        "city": "Bengaluru",
        "country": "IN"
      },
      "starts_at": "2026-06-15T19:00:00+05:30",
      "ends_at": "2026-06-15T23:00:00+05:30",
      "currency": "INR",
      "price_range": {
        "min_cents": 50000,
        "max_cents": 250000
      },
      "tier_summary": [
        { "name": "Gold", "kind": "reserved", "price_cents": 250000, "available": true },
        { "name": "Silver", "kind": "reserved", "price_cents": 100000, "available": true },
        { "name": "Standing", "kind": "ga", "price_cents": 50000, "remaining": 142 }
      ],
      "status": "on_sale",
      "image_url": null
    }
  ],
  "pagination": { "next_cursor": "..." }
}
```

**Key differences from tenant-scoped `GET /events`**:
- No `X-Tenant-Id` header
- Only returns events with `status = 'on_sale'` and `sales_open_at <= now <= sales_close_at`
- Includes `organizer` object (tenant name) so the buyer can see who's running the event
- Includes `price_range` computed from tier min/max prices
- Includes `tier_summary` with availability indicators (boolean for reserved, remaining count for GA)
- Does NOT include internal fields (saga context, internal IDs)

## RLS approach

Option A (recommended): create a `public_reader` Postgres role that has `SELECT` on `events`, `event_tiers`, `tenants`, `venues` with a policy restricting to `status = 'on_sale'`. The endpoint uses this role.

Option B: run the query as `nucleus_services` with an explicit `WHERE status = 'on_sale'` predicate. Simpler but relies on application-level filtering rather than RLS.

## Implementation notes

- The `price_range` and `tier_summary` require joining `event_tiers` to `events`. For performance, consider a materialized column on events (`min_price_cents`, `max_price_cents`) updated via trigger on tier changes.
- The `available` boolean for reserved tiers requires checking whether any seats remain unheld — this is a cross-service concern (seat state lives on fulfillment-core). Two options:
  - **Lazy**: always return `available: true` for reserved tiers in the listing; let the seat map show actual availability. Simpler.
  - **Cached**: box-office caches a `remaining_capacity` counter per tier, updated by a periodic poll or event from fulfillment-core. More accurate but more infrastructure.
  
  Start with lazy. The buyer will see actual availability when they open the seat map.

## Tests

- Public listing returns only on_sale events
- Public listing does not leak draft/cancelled/completed events
- Price range computed correctly from tiers
- Pagination works
- Search filter works
- City filter is case-insensitive
