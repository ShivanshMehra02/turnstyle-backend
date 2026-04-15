import { FlatOrderBody, NestedOrderBody } from "./schemas";

// ── Shared error schema ───────────────────────────────────────────────────────

const ErrorResponse = {
  type: "object",
  properties: {
    error: { type: "string", description: "Human-readable error message" },
    details: {
      type: "object",
      nullable: true,
      description: "Structured validation details, present when error is 'invalid body' or 'invalid query'",
      additionalProperties: true,
    },
  },
  required: ["error"],
} as const;

// ── Drizzle camelCase schemas (returned by raw Drizzle .select() calls) ───────
//
// These match what Drizzle ORM returns from the database. Postgres column names
// are snake_case (e.g. tenant_id, starts_at) but Drizzle JS field names are
// camelCase (tenantId, startsAt). The frontend normalizes these via
// normalizeEvent() / normalizeTier() in frontend/src/lib/case.ts.

const DrizzleEventRow = {
  type: "object",
  description: "Raw Drizzle ORM event row — fields are camelCase as returned by the database driver.",
  properties: {
    id: { type: "string", format: "uuid" },
    tenantId: { type: "string", format: "uuid" },
    venueId: { type: "string", format: "uuid" },
    slug: { type: "string", description: "URL-safe event slug derived from name" },
    name: { type: "string" },
    description: { type: "string", nullable: true },
    status: {
      type: "string",
      enum: ["draft", "on_sale", "cancelled", "completed"],
    },
    startsAt: { type: "string", format: "date-time" },
    endsAt: { type: "string", format: "date-time" },
    salesOpenAt: { type: "string", format: "date-time", nullable: true },
    salesCloseAt: { type: "string", format: "date-time", nullable: true },
    currency: { type: "string", description: "ISO 4217 currency code, e.g. 'USD'" },
    version: { type: "integer", description: "Optimistic concurrency version counter" },
    createdAt: { type: "string", format: "date-time" },
    updatedAt: { type: "string", format: "date-time" },
  },
  required: ["id", "tenantId", "venueId", "slug", "name", "status", "startsAt", "endsAt", "currency", "version", "createdAt", "updatedAt"],
} as const;

const DrizzleTierRow = {
  type: "object",
  description: "Raw Drizzle ORM tier row — fields are camelCase as returned by the database driver.",
  properties: {
    id: { type: "string", format: "uuid" },
    tenantId: { type: "string", format: "uuid" },
    eventId: { type: "string", format: "uuid" },
    name: { type: "string" },
    kind: { type: "string", enum: ["reserved", "ga"] },
    priceCents: { type: "integer", description: "Price in the event's currency (minor units, e.g. cents)" },
    currency: { type: "string" },
    gaCapacity: { type: "integer", nullable: true, description: "Max GA tickets; null for reserved tiers" },
    sortOrder: { type: "integer", description: "Display sort order, lower = first" },
    isActive: { type: "boolean", description: "Inactive tiers are hidden from buyers" },
    version: { type: "integer" },
    createdAt: { type: "string", format: "date-time" },
  },
  required: ["id", "tenantId", "eventId", "name", "kind", "priceCents", "currency", "sortOrder", "isActive", "version", "createdAt"],
} as const;

const DrizzleOrderRow = {
  type: "object",
  description: "Raw Drizzle ORM order row — fields are camelCase as returned by the database driver.",
  properties: {
    id: { type: "string", format: "uuid" },
    tenantId: { type: "string", format: "uuid" },
    eventId: { type: "string", format: "uuid" },
    buyerId: { type: "string", format: "uuid", nullable: true },
    status: {
      type: "string",
      enum: [
        "pending",
        "awaiting_payment",
        "payment_pending",
        "payment_succeeded",
        "issued",
        "payment_failed",
        "pending_resolution",
        "failed_post_payment",
        "refund_requested",
        "refunded",
      ],
    },
    subtotalCents: { type: "integer", description: "Sum of line items before fees" },
    feeCents: { type: "integer", description: "Platform/service fee in minor currency units" },
    totalCents: { type: "integer", description: "subtotalCents + feeCents" },
    currency: { type: "string" },
    paymentIntentId: {
      type: "string",
      nullable: true,
      description: "Payment intent ID from payment-gateway; set when /pay is called",
    },
    holdsExpireAt: {
      type: "string",
      format: "date-time",
      nullable: true,
      description: "When seat holds expire if payment is not completed",
    },
    paymentDeadlineAt: {
      type: "string",
      format: "date-time",
      nullable: true,
      description: "Hard deadline for payment; saga will cancel after this",
    },
    lastSagaAttempt: {
      type: "integer",
      description: "Monotonic attempt counter; BullMQ jobs with stale attempt numbers are no-ops",
    },
    sagaContext: {
      type: "object",
      description: "Free-form saga state bag (e.g. failure reasons, issued ticket IDs, hold IDs)",
      additionalProperties: true,
    },
    webhookProcessedSeq: {
      type: "integer",
      description: "Highest payment-gateway webhook provider_seq applied; out-of-order deliveries are absorbed",
    },
    version: { type: "integer" },
    createdAt: { type: "string", format: "date-time" },
    updatedAt: { type: "string", format: "date-time" },
  },
  required: ["id", "tenantId", "eventId", "buyerId", "status", "subtotalCents", "feeCents", "totalCents", "currency", "createdAt", "updatedAt"],
} as const;

const DrizzleSagaEventRow = {
  type: "object",
  description: "Append-only audit record of a single saga state transition.",
  properties: {
    id: { type: "string", format: "uuid" },
    tenantId: { type: "string", format: "uuid" },
    orderId: { type: "string", format: "uuid" },
    fromStatus: {
      type: "string",
      nullable: true,
      description: "Previous order status; null on the first transition from 'pending'",
    },
    toStatus: { type: "string", description: "Order status after this transition" },
    attemptN: { type: "integer", description: "Saga attempt number for this transition" },
    actor: {
      type: "string",
      description: "Who triggered the transition: 'http', 'webhook', 'worker:hold-expiry', etc.",
    },
    correlationId: {
      type: "string",
      nullable: true,
      description: "Propagated trace/correlation ID from the triggering request",
    },
    detail: {
      type: "object",
      description: "Flexible JSON payload — shape depends on event type (e.g. payment_intent_id, failure_reason, ticket_ids)",
      additionalProperties: true,
    },
    createdAt: { type: "string", format: "date-time" },
  },
  required: ["id", "tenantId", "orderId", "toStatus", "attemptN", "actor", "createdAt"],
} as const;

// ── Admin-specific response schemas ──────────────────────────────────────────
//
// POST /v1/admin/events returns an explicitly constructed snake_case envelope.
// POST /v1/admin/events/:eventId/tiers also returns snake_case.
// All other admin event endpoints (PUT, publish, cancel, complete) return raw
// Drizzle rows (camelCase) — see DrizzleEventRow / DrizzleTierRow above.

const AdminCreateEventTierItem = {
  type: "object",
  description: "Tier as returned by POST /v1/admin/events — snake_case, matches the request body shape.",
  properties: {
    tier_id: { type: "string", format: "uuid" },
    name: { type: "string" },
    kind: { type: "string", enum: ["reserved", "ga"] },
    price_cents: { type: "integer" },
    section_ids: {
      type: "array",
      items: { type: "string", format: "uuid" },
      description: "Section IDs for reserved tiers; empty array for GA tiers",
    },
    ga_capacity: { type: "integer", nullable: true },
    sort_order: { type: "integer" },
    is_active: { type: "boolean" },
  },
  required: ["tier_id", "name", "kind", "price_cents", "section_ids", "sort_order", "is_active"],
} as const;

const AdminCreateEventResponse = {
  type: "object",
  description: "Response from POST /v1/admin/events — snake_case envelope that mirrors the request body plus server-assigned IDs.",
  properties: {
    event_id: { type: "string", format: "uuid" },
    tenant_id: { type: "string", format: "uuid" },
    name: { type: "string" },
    slug: { type: "string", description: "Auto-generated URL-safe slug from the event name" },
    venue_id: { type: "string", format: "uuid" },
    status: { type: "string", enum: ["draft"], description: "Always 'draft' on creation" },
    starts_at: { type: "string", format: "date-time" },
    ends_at: { type: "string", format: "date-time" },
    sales_open_at: { type: "string", format: "date-time", nullable: true },
    sales_close_at: { type: "string", format: "date-time", nullable: true },
    currency: { type: "string" },
    tiers: {
      type: "array",
      items: AdminCreateEventTierItem,
      description: "Tier rows created alongside the event",
    },
    version: { type: "integer", description: "Always 1 on creation" },
    created_at: { type: "string", format: "date-time" },
  },
  required: ["event_id", "tenant_id", "name", "slug", "venue_id", "status", "starts_at", "ends_at", "currency", "tiers", "version", "created_at"],
} as const;

const AdminAddTierResponse = {
  type: "object",
  description: "Response from POST /v1/admin/events/:eventId/tiers — snake_case, matches AdminCreateEventTierItem.",
  properties: {
    tier_id: { type: "string", format: "uuid" },
    name: { type: "string" },
    kind: { type: "string", enum: ["reserved", "ga"] },
    price_cents: { type: "integer" },
    section_ids: { type: "array", items: { type: "string", format: "uuid" } },
    ga_capacity: { type: "integer", nullable: true },
    sort_order: { type: "integer" },
    is_active: { type: "boolean" },
  },
  required: ["tier_id", "name", "kind", "price_cents", "section_ids", "sort_order", "is_active"],
} as const;

// ── Public event listing schemas ───────────────────────────────────────────────

const TierSummaryItem = {
  type: "object",
  description: "Condensed tier info for the public event listing. Reserved tiers include 'available: true'; GA tiers include 'remaining: N'.",
  properties: {
    name: { type: "string" },
    kind: { type: "string", enum: ["reserved", "ga"] },
    price_cents: { type: "integer" },
    available: {
      type: "boolean",
      description: "Present for reserved tiers only (always true in listing; actual seat count requires GET /v1/events/:id/seats)",
    },
    remaining: {
      type: "integer",
      description: "Present for GA tiers only; remaining capacity from ga_capacity",
    },
  },
  required: ["name", "kind", "price_cents"],
} as const;

const PublicEventItem = {
  type: "object",
  description: "On-sale event as returned by GET /v1/public/events. Includes venue, organizer, price range, and tier summaries.",
  properties: {
    event_id: { type: "string", format: "uuid" },
    name: { type: "string" },
    slug: { type: "string" },
    description: { type: "string", nullable: true },
    organizer: {
      type: "object",
      description: "Tenant that owns the event",
      properties: {
        tenant_id: { type: "string", format: "uuid" },
        name: { type: "string" },
      },
      required: ["tenant_id", "name"],
    },
    venue: {
      type: "object",
      properties: {
        venue_id: { type: "string", format: "uuid" },
        name: { type: "string" },
        city: { type: "string" },
        country: { type: "string" },
      },
      required: ["venue_id", "name", "city", "country"],
    },
    starts_at: { type: "string", format: "date-time" },
    ends_at: { type: "string", format: "date-time" },
    currency: { type: "string" },
    price_range: {
      type: "object",
      description: "Aggregated min/max price from all active tiers",
      properties: {
        min_cents: { type: "integer" },
        max_cents: { type: "integer" },
      },
      required: ["min_cents", "max_cents"],
    },
    tier_summary: {
      type: "array",
      items: TierSummaryItem,
      description: "Condensed list of active tiers",
    },
    status: { type: "string", enum: ["on_sale"] },
    image_url: { type: "string", format: "uri", nullable: true },
  },
  required: ["event_id", "name", "slug", "organizer", "venue", "starts_at", "ends_at", "currency", "price_range", "tier_summary", "status"],
} as const;

// ── Buyer order listing schema ─────────────────────────────────────────────────

const BuyerOrderItem = {
  type: "object",
  description: "Enriched order row returned by GET /v1/buyer/orders — joins event, venue, and organizer (tenant).",
  properties: {
    order_id: { type: "string", format: "uuid" },
    event: {
      type: "object",
      description: "Denormalized event fields at order time",
      properties: {
        event_id: { type: "string", format: "uuid" },
        name: { type: "string" },
        starts_at: { type: "string", format: "date-time" },
        venue_name: { type: "string" },
        venue_city: { type: "string" },
      },
      required: ["event_id", "name", "starts_at", "venue_name", "venue_city"],
    },
    organizer: {
      type: "object",
      properties: {
        tenant_id: { type: "string", format: "uuid" },
        name: { type: "string" },
      },
      required: ["tenant_id", "name"],
    },
    status: { type: "string" },
    total_cents: { type: "integer" },
    currency: { type: "string" },
    created_at: { type: "string", format: "date-time" },
  },
  required: ["order_id", "event", "organizer", "status", "total_cents", "currency", "created_at"],
} as const;

// ── Pagination wrapper ─────────────────────────────────────────────────────────

const PaginationSchema = {
  type: "object",
  properties: {
    next_cursor: {
      type: "string",
      nullable: true,
      description: "Pass as 'cursor' on the next request to page forward; null when there are no more results",
    },
  },
  required: ["next_cursor"],
} as const;

// ── Seat response ──────────────────────────────────────────────────────────────

const SeatResponse = {
  type: "object",
  description: "Available seat from fulfillment-core inventory. Fields are snake_case (fulfillment gRPC convention).",
  properties: {
    id: { type: "string", description: "Fulfillment-core seat ID (UUID or composite key)" },
    section_id: { type: "string", description: "Section this seat belongs to" },
    seat_label: { type: "string", description: "Human-readable label, e.g. 'Row A Seat 12'" },
    tier_id: { type: "string", format: "uuid", description: "Tier this seat is assigned to" },
    status: { type: "string", enum: ["available"], description: "Only 'available' seats are returned by this endpoint" },
  },
  required: ["id", "section_id", "seat_label", "tier_id", "status"],
} as const;

export function buildOpenApiSpec() {
  return {
    openapi: "3.1.0",
    info: {
      title: "Turnstyle Box Office",
      version: "1.0.0",
      description:
        "Buyer-facing API for browsing events, selecting seats, placing orders, and managing purchases. Authenticated via JWT from auth-gateway.",
    },
    servers: [{ url: "http://localhost:3001" }],
    paths: {
      // ── Buyer event catalog ──────────────────────────────────────────────
      "/v1/events": {
        get: {
          operationId: "listEvents",
          tags: ["Events"],
          summary: "List events (tenant-scoped)",
          description:
            "Returns events visible to the buyer's tenant via RLS. Fields are camelCase Drizzle rows; the frontend normalizes them with normalizeEvent() in lib/case.ts.",
          responses: {
            "200": {
              description: "List of events",
              content: {
                "application/json": {
                  schema: {
                    type: "object",
                    properties: {
                      events: { type: "array", items: DrizzleEventRow },
                    },
                    required: ["events"],
                  },
                },
              },
            },
          },
          security: [{ bearerAuth: [] }],
        },
      },

      "/v1/events/{id}": {
        get: {
          operationId: "getEvent",
          tags: ["Events"],
          summary: "Get event with tiers",
          description:
            "Returns the full event row plus all active tiers. All fields are camelCase Drizzle rows.",
          parameters: [
            { name: "id", in: "path", required: true, schema: { type: "string", format: "uuid" } },
          ],
          responses: {
            "200": {
              description: "Event with tiers",
              content: {
                "application/json": {
                  schema: {
                    type: "object",
                    properties: {
                      event: DrizzleEventRow,
                      tiers: { type: "array", items: DrizzleTierRow },
                    },
                    required: ["event", "tiers"],
                  },
                },
              },
            },
            "404": {
              description: "Event not found",
              content: { "application/json": { schema: ErrorResponse } },
            },
          },
          security: [{ bearerAuth: [] }],
        },
      },

      "/v1/events/{id}/tiers": {
        get: {
          operationId: "listTiers",
          tags: ["Events"],
          summary: "List tiers for an event (with optional GA remaining capacity)",
          description:
            "Without ?kind: returns { tiers: [...] }. With ?kind=ga or ?kind=reserved: returns { tierId, kind, remaining } where remaining is null for reserved tiers and an integer for GA tiers.",
          parameters: [
            { name: "id", in: "path", required: true, schema: { type: "string", format: "uuid" } },
            {
              name: "kind",
              in: "query",
              required: false,
              schema: { type: "string", enum: ["reserved", "ga"] },
              description: "Filter by tier kind. When provided, returns a single-tier summary with remaining capacity instead of the full list.",
            },
          ],
          responses: {
            "200": {
              description:
                "Tier list (kind omitted) or single-tier capacity summary (kind provided). One of two shapes: { tiers } or { tierId, kind, remaining }.",
              content: {
                "application/json": {
                  schema: {
                    oneOf: [
                      {
                        type: "object",
                        description: "All tiers for the event (kind param omitted)",
                        properties: {
                          tiers: { type: "array", items: DrizzleTierRow },
                        },
                        required: ["tiers"],
                      },
                      {
                        type: "object",
                        description: "Single tier with remaining capacity (kind param provided)",
                        properties: {
                          tierId: { type: "string", format: "uuid" },
                          kind: { type: "string", enum: ["reserved", "ga"] },
                          remaining: {
                            type: "integer",
                            nullable: true,
                            description: "Remaining GA slots; null for reserved tiers",
                          },
                        },
                        required: ["tierId", "kind"],
                      },
                    ],
                  },
                },
              },
            },
            "404": {
              description: "Event or tier not found",
              content: { "application/json": { schema: ErrorResponse } },
            },
          },
          security: [{ bearerAuth: [] }],
        },
      },

      "/v1/events/{id}/tiers/{tierId}": {
        get: {
          operationId: "getTier",
          tags: ["Events"],
          summary: "Get a single tier with remaining capacity",
          description:
            "Returns { tierId, kind, remaining } where remaining is null for reserved tiers and the integer remaining GA capacity for GA tiers.",
          parameters: [
            { name: "id", in: "path", required: true, schema: { type: "string", format: "uuid" } },
            { name: "tierId", in: "path", required: true, schema: { type: "string", format: "uuid" } },
          ],
          responses: {
            "200": {
              description: "Tier capacity summary",
              content: {
                "application/json": {
                  schema: {
                    type: "object",
                    properties: {
                      tierId: { type: "string", format: "uuid" },
                      kind: { type: "string", enum: ["reserved", "ga"] },
                      remaining: {
                        type: "integer",
                        nullable: true,
                        description: "Remaining GA slots; null for reserved tiers",
                      },
                    },
                    required: ["tierId", "kind"],
                  },
                },
              },
            },
            "404": {
              description: "Event or tier not found",
              content: { "application/json": { schema: ErrorResponse } },
            },
          },
          security: [{ bearerAuth: [] }],
        },
      },

      "/v1/events/{id}/seats": {
        get: {
          operationId: "listAvailableSeats",
          tags: ["Seats"],
          summary: "List available seats for an event",
          description:
            "Proxies to fulfillment-core ListAvailableSeats RPC. Only status=available is currently supported; other status values return 501. Returns { data: [...] } (consistent with all other list endpoints).",
          parameters: [
            { name: "id", in: "path", required: true, schema: { type: "string", format: "uuid" } },
            {
              name: "status",
              in: "query",
              schema: { type: "string", enum: ["available", "held", "issued", "all"], default: "available" },
              description:
                "Seat status filter. Only 'available' is backed by a real RPC today; all others return 501.",
            },
            {
              name: "limit",
              in: "query",
              schema: { type: "integer", default: 50, maximum: 500 },
              description: "Maximum number of seats to return",
            },
            {
              name: "tier_id",
              in: "query",
              schema: { type: "string", format: "uuid" },
              description: "Optional: restrict to seats belonging to a specific tier",
            },
          ],
          responses: {
            "200": {
              description: "List of available seats from fulfillment-core",
              content: {
                "application/json": {
                  schema: {
                    type: "object",
                    properties: {
                      data: { type: "array", items: SeatResponse },
                    },
                    required: ["data"],
                  },
                },
              },
            },
            "404": {
              description: "Event not found",
              content: { "application/json": { schema: ErrorResponse } },
            },
            "501": {
              description: "status filter other than 'available' is not yet implemented",
              content: { "application/json": { schema: ErrorResponse } },
            },
            "502": {
              description: "fulfillment-core unavailable",
              content: { "application/json": { schema: ErrorResponse } },
            },
          },
          security: [{ bearerAuth: [] }],
        },
      },

      // ── Orders ────────────────────────────────────────────────────────────
      "/v1/orders": {
        post: {
          operationId: "createOrder",
          tags: ["Orders"],
          summary: "Create an order (idempotent)",
          description:
            "Accepts two body shapes.\n\n**Flat form** (`eventId` + `seatIds` OR `gaTierId` + `quantity`): auto-creates a payment intent and returns `{ orderId, paymentUrl }` (HTTP 201). The Idempotency-Key header is required.\n\n**Nested form** (`event_id` + `items[]`): starts the saga but defers payment intent creation to POST /orders/:id/pay. Returns `{ order_id, status: 'awaiting_payment' }` (HTTP 202).",
          parameters: [
            {
              name: "Idempotency-Key",
              in: "header",
              required: true,
              schema: { type: "string" },
              description: "Client-generated UUID. Replaying the same key+body returns the cached response; replaying with a different body returns 409.",
            },
          ],
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: {
                  oneOf: [FlatOrderBody, NestedOrderBody],
                  description: "Either the flat buyer form or the nested admin/saga form",
                },
              },
            },
          },
          responses: {
            "201": {
              description: "Order created via flat form — payment intent created, ready to redirect buyer",
              content: {
                "application/json": {
                  schema: {
                    type: "object",
                    properties: {
                      orderId: { type: "string", format: "uuid" },
                      paymentUrl: {
                        type: "string",
                        format: "uri",
                        description: "Hosted payment page URL from payment-gateway; redirect the buyer here",
                      },
                    },
                    required: ["orderId", "paymentUrl"],
                  },
                },
              },
            },
            "202": {
              description: "Order created via nested form — saga submitted, awaiting manual POST /orders/:id/pay",
              content: {
                "application/json": {
                  schema: {
                    type: "object",
                    properties: {
                      order_id: { type: "string", format: "uuid" },
                      status: { type: "string", enum: ["awaiting_payment"] },
                    },
                    required: ["order_id", "status"],
                  },
                },
              },
            },
            "400": {
              description: "Validation error (invalid JSON or schema mismatch)",
              content: { "application/json": { schema: ErrorResponse } },
            },
            "409": {
              description: "Idempotency key replayed with a different request body",
              content: { "application/json": { schema: ErrorResponse } },
            },
            "500": {
              description: "Saga submit or payment intent creation failed",
              content: { "application/json": { schema: ErrorResponse } },
            },
          },
          security: [{ bearerAuth: [] }],
        },
        get: {
          operationId: "listOrders",
          tags: ["Orders"],
          summary: "List orders for the current tenant",
          description:
            "Returns raw Drizzle order rows (camelCase) for the authenticated tenant. Up to 100 rows, no cursor pagination yet. For buyer-scoped cross-tenant order history use GET /v1/buyer/orders.",
          responses: {
            "200": {
              description: "Tenant-scoped order list",
              content: {
                "application/json": {
                  schema: {
                    type: "object",
                    properties: {
                      data: { type: "array", items: DrizzleOrderRow },
                      pagination: PaginationSchema,
                    },
                    required: ["data", "pagination"],
                  },
                },
              },
            },
          },
          security: [{ bearerAuth: [] }],
        },
      },

      "/v1/orders/{id}": {
        get: {
          operationId: "getOrder",
          tags: ["Orders"],
          summary: "Get order status (buyer polling)",
          description:
            "Returns the raw Drizzle order row (camelCase) directly — no wrapper object. Buyers poll this endpoint after redirecting from the payment page.",
          parameters: [
            { name: "id", in: "path", required: true, schema: { type: "string", format: "uuid" } },
          ],
          responses: {
            "200": {
              description: "Order detail (unwrapped Drizzle row)",
              content: {
                "application/json": { schema: DrizzleOrderRow },
              },
            },
            "404": {
              description: "Order not found or not visible under tenant RLS",
              content: { "application/json": { schema: ErrorResponse } },
            },
          },
          security: [{ bearerAuth: [] }],
        },
      },

      "/v1/orders/{id}/tickets": {
        get: {
          operationId: "getOrderTickets",
          tags: ["Orders"],
          summary: "Get the issued ticket (QR code) for an order",
          description:
            "Returns the first issued ticket for the order — box-office currently issues one ticket per order. Returns null (HTTP 200 with null body) if tickets have not yet been issued. Box-office first checks sagaContext.issued_tickets, then falls back to a fulfillment-core ListTicketsForOrder RPC.",
          parameters: [
            { name: "id", in: "path", required: true, schema: { type: "string", format: "uuid" } },
          ],
          responses: {
            "200": {
              description: "The issued ticket, or null if not yet issued",
              content: {
                "application/json": {
                  schema: {
                    oneOf: [
                      {
                        type: "object",
                        description: "Ticket has been issued",
                        properties: {
                          ticketId: {
                            type: "string",
                            description: "Fulfillment-core ticket ID",
                          },
                          qr: {
                            type: "string",
                            description: "Redemption token / QR code content for the ticket scanner",
                          },
                        },
                        required: ["ticketId", "qr"],
                      },
                      {
                        type: "null",
                        description: "Ticket not yet issued (order still in payment flow)",
                      },
                    ],
                  },
                },
              },
            },
            "404": {
              description: "Order not found or not visible under RLS",
              content: { "application/json": { schema: ErrorResponse } },
            },
          },
          security: [{ bearerAuth: [] }],
        },
      },

      "/v1/orders/{id}/pay": {
        post: {
          operationId: "createPaymentIntentForOrder",
          tags: ["Orders"],
          summary: "Create a payment intent for a nested-form order",
          description:
            "Used after the nested order form (POST /orders returns 202). Creates a payment intent against payment-gateway and returns the hosted URL. Not needed for flat-form orders (paymentUrl is returned at creation time).",
          parameters: [
            { name: "id", in: "path", required: true, schema: { type: "string", format: "uuid" } },
          ],
          responses: {
            "200": {
              description: "Payment intent created",
              content: {
                "application/json": {
                  schema: {
                    type: "object",
                    properties: {
                      hosted_url: {
                        type: "string",
                        format: "uri",
                        description: "Hosted payment page URL; redirect the buyer here",
                      },
                      payment_intent_id: {
                        type: "string",
                        description: "Payment intent ID in payment-gateway",
                      },
                    },
                    required: ["hosted_url", "payment_intent_id"],
                  },
                },
              },
            },
            "400": {
              description: "Order is not in a payable state",
              content: { "application/json": { schema: ErrorResponse } },
            },
          },
          security: [{ bearerAuth: [] }],
        },
      },

      "/v1/orders/{id}/cancel": {
        post: {
          operationId: "cancelOrder",
          tags: ["Orders"],
          summary: "Cancel an order (buyer-initiated)",
          description:
            "Runs the saga compensator: releases seat holds and transitions the order to payment_failed. Only valid before payment is confirmed.",
          parameters: [
            { name: "id", in: "path", required: true, schema: { type: "string", format: "uuid" } },
          ],
          responses: {
            "200": {
              description: "Order cancelled",
              content: {
                "application/json": {
                  schema: {
                    type: "object",
                    properties: {
                      status: { type: "string", enum: ["payment_failed"] },
                    },
                    required: ["status"],
                  },
                },
              },
            },
            "400": {
              description: "Order cannot be cancelled in its current state",
              content: { "application/json": { schema: ErrorResponse } },
            },
          },
          security: [{ bearerAuth: [] }],
        },
      },

      "/v1/orders/{id}/refund": {
        post: {
          operationId: "requestRefund",
          tags: ["Orders"],
          summary: "Request a refund for an issued order",
          description:
            "Transitions order from 'issued' to 'refund_requested'. The actual refund is processed asynchronously by the saga worker.",
          parameters: [
            { name: "id", in: "path", required: true, schema: { type: "string", format: "uuid" } },
          ],
          responses: {
            "200": {
              description: "Refund requested",
              content: {
                "application/json": {
                  schema: {
                    type: "object",
                    properties: {
                      status: { type: "string", enum: ["refund_requested"] },
                    },
                    required: ["status"],
                  },
                },
              },
            },
            "400": {
              description: "Order is not in a refundable state",
              content: { "application/json": { schema: ErrorResponse } },
            },
          },
          security: [{ bearerAuth: [] }],
        },
      },

      "/v1/orders/{id}/saga-events": {
        get: {
          operationId: "getOrderSagaEvents",
          tags: ["Orders"],
          summary: "Get saga state-transition timeline for an order",
          description:
            "Returns the chronological append-only log of every saga state transition. Each row is a Drizzle camelCase record. The 'detail' field is a free-form JSON object whose shape depends on the transition type (e.g. payment_intent_id for awaiting_payment→payment_pending, ticket_ids for issued).",
          parameters: [
            { name: "id", in: "path", required: true, schema: { type: "string", format: "uuid" } },
          ],
          responses: {
            "200": {
              description: "Ordered list of saga events",
              content: {
                "application/json": {
                  schema: {
                    type: "object",
                    properties: {
                      data: { type: "array", items: DrizzleSagaEventRow },
                    },
                    required: ["data"],
                  },
                },
              },
            },
          },
          security: [{ bearerAuth: [] }],
        },
      },

      // ── Admin event management ─────────────────────────────────────────────
      "/v1/admin/events": {
        post: {
          operationId: "createEvent",
          tags: ["Admin Events"],
          summary: "Create an event with tiers (staff only)",
          description:
            "Creates an event in 'draft' status, inserts the provided tiers, maps section IDs for reserved tiers, and calls fulfillment-core to set up inventory. Idempotent on Idempotency-Key header. Returns a snake_case envelope (note: update/publish/cancel/complete return camelCase Drizzle rows instead).",
          parameters: [
            {
              name: "X-Tenant-Id",
              in: "header",
              required: true,
              schema: { type: "string", format: "uuid" },
              description: "Tenant this event belongs to",
            },
            {
              name: "Idempotency-Key",
              in: "header",
              required: true,
              schema: { type: "string" },
            },
          ],
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["name", "venue_id", "starts_at", "ends_at"],
                  properties: {
                    name: { type: "string" },
                    description: { type: "string" },
                    venue_id: { type: "string", format: "uuid" },
                    starts_at: {
                      type: "string",
                      format: "date-time",
                      description: "Must be after sales_open_at and before ends_at",
                    },
                    ends_at: { type: "string", format: "date-time" },
                    sales_open_at: {
                      type: "string",
                      format: "date-time",
                      description: "When tickets go on sale; required before publishing",
                    },
                    sales_close_at: {
                      type: "string",
                      format: "date-time",
                      description: "Must be ≤ starts_at if provided",
                    },
                    currency: {
                      type: "string",
                      default: "USD",
                      description: "ISO 4217 currency code",
                    },
                    tiers: {
                      type: "array",
                      items: {
                        type: "object",
                        required: ["name", "kind", "price_cents"],
                        properties: {
                          name: { type: "string" },
                          kind: { type: "string", enum: ["reserved", "ga"] },
                          price_cents: { type: "integer", description: "Ticket price in minor units" },
                          section_ids: {
                            type: "array",
                            items: { type: "string", format: "uuid" },
                            description: "Reserved tiers: sections to assign to this tier. Must not overlap with other tiers.",
                          },
                          ga_capacity: {
                            type: "integer",
                            description: "GA tiers only: max number of GA tickets",
                          },
                          sort_order: {
                            type: "integer",
                            default: 0,
                            description: "Display order; lower = first",
                          },
                        },
                      },
                    },
                  },
                },
              },
            },
          },
          responses: {
            "201": {
              description: "Event created in draft status",
              content: { "application/json": { schema: AdminCreateEventResponse } },
            },
            "400": {
              description: "Validation error (invalid dates, duplicate sections, venue not found)",
              content: { "application/json": { schema: ErrorResponse } },
            },
          },
          security: [{ bearerAuth: [] }],
        },
      },

      "/v1/admin/events/{eventId}": {
        put: {
          operationId: "updateEvent",
          tags: ["Admin Events"],
          summary: "Update event metadata (draft only)",
          description:
            "Updates name, description, and/or date fields. Only allowed while status='draft'. Returns the raw Drizzle event row (camelCase).",
          parameters: [
            { name: "eventId", in: "path", required: true, schema: { type: "string", format: "uuid" } },
            {
              name: "X-Tenant-Id",
              in: "header",
              required: true,
              schema: { type: "string", format: "uuid" },
            },
          ],
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: {
                    name: { type: "string" },
                    description: { type: "string" },
                    starts_at: { type: "string", format: "date-time" },
                    ends_at: { type: "string", format: "date-time" },
                    sales_open_at: { type: "string", format: "date-time" },
                    sales_close_at: { type: "string", format: "date-time" },
                    expected_version: {
                      type: "integer",
                      description: "Optimistic concurrency: request fails with 409 if server version differs",
                    },
                  },
                },
              },
            },
          },
          responses: {
            "200": {
              description: "Updated event row (raw Drizzle camelCase)",
              content: { "application/json": { schema: DrizzleEventRow } },
            },
            "404": {
              description: "Event not found",
              content: { "application/json": { schema: ErrorResponse } },
            },
            "409": {
              description: "Event is not in draft status or version conflict",
              content: { "application/json": { schema: ErrorResponse } },
            },
          },
          security: [{ bearerAuth: [] }],
        },
      },

      "/v1/admin/events/{eventId}/tiers": {
        post: {
          operationId: "addTier",
          tags: ["Admin Events"],
          summary: "Add a tier to a draft event",
          description:
            "Inserts a new tier. For reserved tiers, also inserts eventTierSections rows. Returns the tier in snake_case format (same shape as the tiers array in POST /v1/admin/events).",
          parameters: [
            { name: "eventId", in: "path", required: true, schema: { type: "string", format: "uuid" } },
            {
              name: "X-Tenant-Id",
              in: "header",
              required: true,
              schema: { type: "string", format: "uuid" },
            },
          ],
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["name", "kind", "price_cents"],
                  properties: {
                    name: { type: "string" },
                    kind: { type: "string", enum: ["reserved", "ga"] },
                    price_cents: { type: "integer" },
                    section_ids: {
                      type: "array",
                      items: { type: "string", format: "uuid" },
                      description: "Required for reserved tiers",
                    },
                    ga_capacity: { type: "integer" },
                    sort_order: { type: "integer", default: 0 },
                  },
                },
              },
            },
          },
          responses: {
            "201": {
              description: "Tier created",
              content: { "application/json": { schema: AdminAddTierResponse } },
            },
            "404": {
              description: "Event not found",
              content: { "application/json": { schema: ErrorResponse } },
            },
            "409": {
              description: "Event is not in draft status",
              content: { "application/json": { schema: ErrorResponse } },
            },
          },
          security: [{ bearerAuth: [] }],
        },
      },

      "/v1/admin/events/{eventId}/tiers/{tierId}": {
        put: {
          operationId: "updateTier",
          tags: ["Admin Events"],
          summary: "Update a tier",
          description:
            "On draft events: name, price, active, sort_order, kind, ga_capacity, and section_ids are all mutable. On published events: only name, price_cents, and is_active can change (kind/sections are locked). Returns the raw Drizzle tier row (camelCase).",
          parameters: [
            { name: "eventId", in: "path", required: true, schema: { type: "string", format: "uuid" } },
            { name: "tierId", in: "path", required: true, schema: { type: "string", format: "uuid" } },
            {
              name: "X-Tenant-Id",
              in: "header",
              required: true,
              schema: { type: "string", format: "uuid" },
            },
          ],
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: {
                    name: { type: "string" },
                    price_cents: { type: "integer" },
                    is_active: { type: "boolean" },
                    kind: {
                      type: "string",
                      enum: ["reserved", "ga"],
                      description: "Draft events only",
                    },
                    ga_capacity: {
                      type: "integer",
                      description: "Draft events only",
                    },
                    section_ids: {
                      type: "array",
                      items: { type: "string", format: "uuid" },
                      description: "Draft events only; replaces the entire section_ids set",
                    },
                    sort_order: { type: "integer" },
                    expected_version: { type: "integer" },
                  },
                },
              },
            },
          },
          responses: {
            "200": {
              description: "Updated tier row (raw Drizzle camelCase)",
              content: { "application/json": { schema: DrizzleTierRow } },
            },
            "404": {
              description: "Event or tier not found",
              content: { "application/json": { schema: ErrorResponse } },
            },
            "409": {
              description: "Version conflict, or attempted kind/sections change on published event",
              content: { "application/json": { schema: ErrorResponse } },
            },
          },
          security: [{ bearerAuth: [] }],
        },
      },

      "/v1/admin/events/{eventId}/publish": {
        post: {
          operationId: "publishEvent",
          tags: ["Admin Events"],
          summary: "Publish an event (draft → on_sale)",
          description:
            "Validates preconditions (at least one active tier, sales_open_at set), then transitions to on_sale. Returns the raw Drizzle event row (camelCase).",
          parameters: [
            { name: "eventId", in: "path", required: true, schema: { type: "string", format: "uuid" } },
            {
              name: "X-Tenant-Id",
              in: "header",
              required: true,
              schema: { type: "string", format: "uuid" },
            },
          ],
          responses: {
            "200": {
              description: "Published event row (raw Drizzle camelCase)",
              content: { "application/json": { schema: DrizzleEventRow } },
            },
            "404": {
              description: "Event not found",
              content: { "application/json": { schema: ErrorResponse } },
            },
            "409": {
              description: "Precondition failed (no active tiers, missing sales_open_at, invalid status transition)",
              content: { "application/json": { schema: ErrorResponse } },
            },
          },
          security: [{ bearerAuth: [] }],
        },
      },

      "/v1/admin/events/{eventId}/cancel": {
        post: {
          operationId: "cancelEvent",
          tags: ["Admin Events"],
          summary: "Cancel an event",
          description:
            "Transitions event to 'cancelled'. Blocked if there are any orders in 'issued' status — those must be refunded first. Returns the raw Drizzle event row (camelCase).",
          parameters: [
            { name: "eventId", in: "path", required: true, schema: { type: "string", format: "uuid" } },
            {
              name: "X-Tenant-Id",
              in: "header",
              required: true,
              schema: { type: "string", format: "uuid" },
            },
          ],
          responses: {
            "200": {
              description: "Cancelled event row (raw Drizzle camelCase)",
              content: { "application/json": { schema: DrizzleEventRow } },
            },
            "404": {
              description: "Event not found",
              content: { "application/json": { schema: ErrorResponse } },
            },
            "409": {
              description: "Event has issued orders, or invalid status transition",
              content: { "application/json": { schema: ErrorResponse } },
            },
          },
          security: [{ bearerAuth: [] }],
        },
      },

      "/v1/admin/events/{eventId}/complete": {
        post: {
          operationId: "completeEvent",
          tags: ["Admin Events"],
          summary: "Mark an event as completed (post-event)",
          description:
            "Transitions event to 'completed'. Only valid after starts_at has passed. Returns the raw Drizzle event row (camelCase).",
          parameters: [
            { name: "eventId", in: "path", required: true, schema: { type: "string", format: "uuid" } },
            {
              name: "X-Tenant-Id",
              in: "header",
              required: true,
              schema: { type: "string", format: "uuid" },
            },
          ],
          responses: {
            "200": {
              description: "Completed event row (raw Drizzle camelCase)",
              content: { "application/json": { schema: DrizzleEventRow } },
            },
            "404": {
              description: "Event not found",
              content: { "application/json": { schema: ErrorResponse } },
            },
            "409": {
              description: "starts_at is in the future, or invalid status transition",
              content: { "application/json": { schema: ErrorResponse } },
            },
          },
          security: [{ bearerAuth: [] }],
        },
      },

      // ── Public (unauthenticated) event discovery ───────────────────────────
      "/v1/public/events": {
        get: {
          operationId: "listPublicEvents",
          tags: ["Public"],
          summary: "List on-sale events (no auth required)",
          description:
            "Cross-tenant discovery endpoint. Returns on_sale events within their sales window. Supports full-text search, city filter, date range, price range, and cursor pagination.",
          parameters: [
            {
              name: "city",
              in: "query",
              schema: { type: "string" },
              description: "Case-insensitive partial match on venue city",
            },
            {
              name: "from_date",
              in: "query",
              schema: { type: "string", format: "date" },
              description: "Only return events starting on or after this date",
            },
            {
              name: "to_date",
              in: "query",
              schema: { type: "string", format: "date" },
              description: "Only return events starting on or before this date",
            },
            {
              name: "min_price_cents",
              in: "query",
              schema: { type: "integer" },
              description: "Post-aggregation filter: min_price of event must be ≥ this value",
            },
            {
              name: "max_price_cents",
              in: "query",
              schema: { type: "integer" },
              description: "Post-aggregation filter: max_price of event must be ≤ this value",
            },
            {
              name: "q",
              in: "query",
              schema: { type: "string" },
              description: "Full-text ILIKE search on event name",
            },
            {
              name: "sort",
              in: "query",
              schema: {
                type: "string",
                enum: ["date_asc", "date_desc", "price_asc", "price_desc"],
                default: "date_asc",
              },
            },
            {
              name: "limit",
              in: "query",
              schema: { type: "integer", default: 20, maximum: 50 },
            },
            {
              name: "cursor",
              in: "query",
              schema: { type: "string" },
              description: "Opaque cursor from previous response's pagination.next_cursor",
            },
          ],
          responses: {
            "200": {
              description: "Public event listing with cursor pagination",
              content: {
                "application/json": {
                  schema: {
                    type: "object",
                    properties: {
                      data: { type: "array", items: PublicEventItem },
                      pagination: PaginationSchema,
                    },
                    required: ["data", "pagination"],
                  },
                },
              },
            },
          },
        },
      },

      // ── Buyer-scoped order history ─────────────────────────────────────────
      "/v1/buyer/orders": {
        get: {
          operationId: "listBuyerOrders",
          tags: ["Buyer"],
          summary: "List buyer's orders (enriched, cross-tenant)",
          description:
            "Returns all orders for the authenticated buyer across all tenants, joined with event, venue, and organizer (tenant) data. Staff tokens are rejected with 403. Uses owner pool with explicit buyer_id filter (bypasses RLS).",
          parameters: [
            {
              name: "status",
              in: "query",
              schema: { type: "string" },
              description: "Comma-separated status filter, e.g. 'issued,refunded'",
            },
            {
              name: "sort",
              in: "query",
              schema: {
                type: "string",
                enum: ["date_asc", "date_desc"],
                default: "date_desc",
              },
            },
            {
              name: "limit",
              in: "query",
              schema: { type: "integer", default: 20, maximum: 50 },
            },
            {
              name: "cursor",
              in: "query",
              schema: { type: "string" },
            },
          ],
          responses: {
            "200": {
              description: "Enriched buyer order list with pagination",
              content: {
                "application/json": {
                  schema: {
                    type: "object",
                    properties: {
                      data: { type: "array", items: BuyerOrderItem },
                      pagination: PaginationSchema,
                    },
                    required: ["data", "pagination"],
                  },
                },
              },
            },
            "403": {
              description: "Staff tokens are not allowed on buyer endpoints",
              content: { "application/json": { schema: ErrorResponse } },
            },
          },
          security: [{ bearerAuth: [] }],
        },
      },

      // ── Cross-tenant buyer order lookup (simple, no joins) ─────────────────
      "/v1/me/orders": {
        get: {
          operationId: "getMyOrders",
          tags: ["Orders"],
          summary: "Get buyer's raw orders across all tenants",
          description:
            "Returns raw Drizzle order rows (camelCase) for the authenticated buyer across all tenants using the owner pool. No enrichment (no event/venue joins). For enriched order history use GET /v1/buyer/orders.",
          responses: {
            "200": {
              description: "Raw cross-tenant order list",
              content: {
                "application/json": {
                  schema: {
                    type: "object",
                    properties: {
                      orders: { type: "array", items: DrizzleOrderRow },
                    },
                    required: ["orders"],
                  },
                },
              },
            },
          },
          security: [{ bearerAuth: [] }],
        },
      },
    },
    components: {
      securitySchemes: {
        bearerAuth: {
          type: "http",
          scheme: "bearer",
          bearerFormat: "JWT",
          description:
            "JWT issued by auth-gateway. Buyer tokens carry buyerId; staff tokens carry userId + staffRoles. Some endpoints reject staff tokens.",
        },
      },
    },
  };
}
