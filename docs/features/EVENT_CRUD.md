# Backend Feature Spec: Event CRUD

**Status**: Required — blocks organizer event creation and management.

**Owner service**: box-office

## Problem

Box-office has `GET /events` and `GET /events/:id` for reading events, but no create/update/status-change endpoints. The organizer console needs full CRUD.

## Endpoints

### `POST /events`

Create an event with tiers and optional section-to-tier mappings.

**Auth**: JWT required. Must have `admin`, `owner`, or `box_office` role on the tenant.

**Headers**: `X-Tenant-Id` (required), `Idempotency-Key` (required).

**Request body**:
```json
{
  "name": "Summer Music Festival 2026",
  "description": "A night of live music under the stars.",
  "venue_id": "uuid",
  "starts_at": "2026-06-15T19:00:00+05:30",
  "ends_at": "2026-06-15T23:00:00+05:30",
  "sales_open_at": "2026-05-01T00:00:00+05:30",
  "sales_close_at": "2026-06-15T18:00:00+05:30",
  "currency": "INR",
  "status": "draft",
  "tiers": [
    {
      "name": "Gold",
      "kind": "reserved",
      "price_cents": 250000,
      "section_ids": ["uuid-1", "uuid-2"],
      "sort_order": 1
    },
    {
      "name": "Standing",
      "kind": "ga",
      "price_cents": 50000,
      "ga_capacity": 500,
      "sort_order": 2
    }
  ]
}
```

**Validation**:
- `venue_id` must reference a venue visible to this tenant (platform or own)
- `section_ids` on reserved tiers must belong to the referenced venue
- `section_ids` must not overlap across tiers in the same event
- `starts_at` must be after `sales_open_at`
- `ends_at` must be after `starts_at`
- `sales_close_at` must be before or equal to `starts_at`
- At least one tier required

**Side effects**:
1. Insert `events` row + `event_tiers` rows + `event_tier_sections` join rows
2. Call `fulfillment-core.UpsertEventInventory` (gRPC) to create the inventory projection and seat records for this event. This is the existing RPC — it populates `event_inventory`, `event_tier_inventory`, and `event_seat` tables on fulfillment-core.

**Response** `201`:
```json
{
  "event_id": "uuid",
  "tenant_id": "uuid",
  "name": "Summer Music Festival 2026",
  "slug": "summer-music-festival-2026",
  "venue_id": "uuid",
  "status": "draft",
  "starts_at": "...",
  "ends_at": "...",
  "sales_open_at": "...",
  "sales_close_at": "...",
  "currency": "INR",
  "tiers": [
    {
      "tier_id": "uuid",
      "name": "Gold",
      "kind": "reserved",
      "price_cents": 250000,
      "section_ids": ["uuid-1", "uuid-2"],
      "sort_order": 1,
      "is_active": true
    },
    {
      "tier_id": "uuid",
      "name": "Standing",
      "kind": "ga",
      "price_cents": 50000,
      "ga_capacity": 500,
      "sort_order": 2,
      "is_active": true
    }
  ],
  "version": 1,
  "created_at": "..."
}
```

---

### `PUT /events/:eventId`

Update event details. Only allowed when `status` is `draft`.

**Auth**: JWT required with admin/owner/box_office role.

**Headers**: `X-Tenant-Id`, `Idempotency-Key`.

**Request body** (partial update):
```json
{
  "name": "Updated Name",
  "description": "Updated description",
  "starts_at": "...",
  "expected_version": 1
}
```

Tier modifications (add/remove/update) are separate endpoints below. Event-level update is for metadata only.

**Precondition**: `status` must be `draft`. If `on_sale` or later, return `409 FAILED_PRECONDITION: event is published, only status changes allowed`.

**Response** `200`: updated event object.

---

### `POST /events/:eventId/tiers`

Add a tier to an existing event.

**Auth**: same as event write.

**Precondition**: event must be `draft`.

**Request body**:
```json
{
  "name": "VIP",
  "kind": "reserved",
  "price_cents": 500000,
  "section_ids": ["uuid-3"],
  "sort_order": 0
}
```

**Side effect**: calls `fulfillment-core.UpsertEventInventory` to add the new tier's inventory.

**Response** `201`: tier object.

---

### `PUT /events/:eventId/tiers/:tierId`

Update a tier (price, name, active flag). Allowed even when event is `on_sale` for price adjustments.

**Request body**:
```json
{
  "name": "Gold (Early Bird)",
  "price_cents": 200000,
  "is_active": true,
  "expected_version": 1
}
```

Cannot change `kind` or `section_ids` after event is published. Return `409` if attempted.

---

### `POST /events/:eventId/publish`

Transition event from `draft` → `on_sale`.

**Auth**: admin/owner role.

**Preconditions**:
- Event must be in `draft`
- Must have at least one active tier
- `sales_open_at` must be set
- Venue must exist and be accessible
- Fulfillment-core inventory must be synced (UpsertEventInventory must have succeeded)

**Response** `200`: event with `status: on_sale`.

---

### `POST /events/:eventId/cancel`

Cancel an event.

**Preconditions**: event must not be `completed`.
- If `on_sale` with existing orders in `issued` status: all orders must be refunded first, or this endpoint triggers bulk refund. TBD — for the interview repo, require manual refund first and return `409` if issued orders exist.

**Response** `200`: event with `status: cancelled`.

---

### `POST /events/:eventId/complete`

Mark event as completed (post-event).

**Precondition**: `starts_at` must be in the past. Event must be `on_sale` or `sold_out`.

**Response** `200`: event with `status: completed`.

---

## Event status state machine

```
draft → on_sale → sold_out → completed
  ↓        ↓          ↓
  cancelled cancelled  cancelled
```

- `draft → on_sale`: manual publish
- `on_sale → sold_out`: automatic when all tiers report zero remaining (fulfillment-core counter reaches zero). This needs a callback or polling mechanism from fulfillment-core. For the interview repo, a manual status change is acceptable.
- `on_sale → completed` / `sold_out → completed`: manual, post-event
- Any pre-completed → `cancelled`: manual

## Tests

- Create event with mixed reserved + GA tiers
- Verify UpsertEventInventory gRPC call is made on create
- Verify section_ids validated against venue
- Verify section_ids don't overlap across tiers
- Publish fails without tiers
- Update fails on published event
- Cancel fails if issued orders exist
- Idempotent create replay returns same event
- RLS: tenant A can't see tenant B's events
