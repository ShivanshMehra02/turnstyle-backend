# Backend Feature Spec: Order Saga Events Endpoint

**Status**: Required — blocks organizer order detail saga timeline view.

**Owner service**: box-office

## Problem

The `order_saga_events` table stores the full audit trail of saga state transitions. The frontend's organizer order detail page needs this data to render a visual timeline. No endpoint currently exposes it.

## Endpoint

### `GET /orders/:orderId/saga-events`

List saga events for an order, chronologically.

**Auth**: JWT required with tenant membership (admin/owner/box_office/support_agent).

**Headers**: `X-Tenant-Id` (required).

**Response** `200`:
```json
{
  "data": [
    {
      "id": "uuid",
      "order_id": "uuid",
      "from_status": null,
      "to_status": "pending",
      "attempt_n": 0,
      "actor": "http",
      "correlation_id": "uuid",
      "detail": {},
      "created_at": "2026-05-20T14:30:00.000Z"
    },
    {
      "id": "uuid",
      "order_id": "uuid",
      "from_status": "pending",
      "to_status": "awaiting_payment",
      "attempt_n": 1,
      "actor": "http",
      "correlation_id": "uuid",
      "detail": {
        "hold_ids": ["uuid-1", "uuid-2"],
        "expires_at": "2026-05-20T14:40:00.000Z"
      },
      "created_at": "2026-05-20T14:30:01.200Z"
    },
    {
      "id": "uuid",
      "order_id": "uuid",
      "from_status": "awaiting_payment",
      "to_status": "payment_pending",
      "attempt_n": 1,
      "actor": "webhook",
      "correlation_id": "uuid",
      "detail": {
        "payment_intent_id": "pi_xxx",
        "provider_seq": 1
      },
      "created_at": "2026-05-20T14:32:15.000Z"
    }
  ]
}
```

## Implementation

This is a straightforward read query on the `order_saga_events` table, ordered by `created_at ASC`. The table already exists and is populated by the saga orchestrator. No new writes needed.

```sql
SELECT * FROM order_saga_events
WHERE order_id = :order_id
ORDER BY created_at ASC;
```

RLS handles tenant scoping (the table has `tenant_id`).

## Frontend rendering

The frontend renders these as a vertical timeline:

```
● pending                    14:30:00    http
│
● awaiting_payment           14:30:01    http
│  Holds reserved: 2 seats, expires 14:40
│
● payment_pending            14:32:15    webhook
│  Payment intent: pi_xxx
│
● issued                     14:32:16    webhook
   Tickets issued: 2
```

Each node color-coded: green for forward transitions, red for failures, yellow for compensation.

## Tests

- Returns saga events in chronological order
- RLS: tenant A can't see tenant B's order saga events
- Returns empty array for order with no saga events yet
