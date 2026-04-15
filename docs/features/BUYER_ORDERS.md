# Backend Feature Spec: Buyer-Scoped Order Listing

**Status**: Required — blocks buyer "My Orders" page.

**Owner service**: box-office

## Problem

The current `GET /orders` endpoint is tenant-scoped (requires `X-Tenant-Id`, uses RLS). A buyer needs to see their orders across all organizers — they don't have (or know) a tenant_id.

## Endpoint

### `GET /v1/buyer/orders`

List orders for the authenticated buyer, across all tenants.

**Auth**: JWT required. Must be a buyer-kind token (`cognito:groups` includes `buyer`). The buyer_id is extracted from the JWT `sub` claim.

**Query params**:
| Param | Type | Default | Description |
|---|---|---|---|
| `status` | string (comma-sep) | — | Filter by order status(es) |
| `sort` | `date_desc \| date_asc` | `date_desc` | Sort by created_at |
| `limit` | integer | 20 | Page size (max 50) |
| `cursor` | string | — | Pagination cursor |

**Response** `200`:
```json
{
  "data": [
    {
      "order_id": "uuid",
      "event": {
        "event_id": "uuid",
        "name": "Summer Music Festival 2026",
        "starts_at": "2026-06-15T19:00:00+05:30",
        "venue_name": "Phoenix Auditorium",
        "venue_city": "Bengaluru"
      },
      "organizer": {
        "tenant_id": "uuid",
        "name": "LiveNation Events"
      },
      "status": "issued",
      "total_cents": 500000,
      "currency": "INR",
      "item_count": 2,
      "created_at": "2026-05-20T14:30:00Z"
    }
  ],
  "pagination": { "next_cursor": "..." }
}
```

## RLS approach

This query must cross tenant boundaries to return orders from multiple organizers. Options:

**Option A (recommended)**: run the query as `nucleus_services` with an explicit `WHERE buyer_id = :buyer_id` predicate. The buyer_id comes from the JWT — the buyer cannot manipulate it.

**Option B**: create a buyer-specific RLS policy on `orders`: `USING (buyer_id = auth.get_buyer_id())` where `auth.get_buyer_id()` is a new SECURITY DEFINER function set by the buyer auth middleware. This is cleaner from an RLS purity standpoint but requires a new session variable and function.

Start with Option A. The `WHERE buyer_id = :jwt_sub` is straightforward and the buyer_id is server-extracted from the JWT.

## Joins

The response includes event and organizer data. This requires joining `orders → events → tenants` and `orders → events → venues`. Since these are within box-office's own database (events, tenants, venues are all projected there), no cross-service call is needed.

## Security

- Buyer can ONLY see their own orders. The `buyer_id` filter is mandatory and derived from the JWT.
- The endpoint does NOT accept a `buyer_id` query param — it's always from the token.
- Staff tokens are rejected (return 403).

## Tests

- Buyer sees orders from multiple tenants
- Buyer cannot see another buyer's orders
- Staff tokens are rejected
- Pagination works
- Status filter works
