import {
  FileTicketBody,
  ChangeStatusBody,
  AssignTicketBody,
  AddCommentBody,
} from "./schemas";

// ── Shared schemas ────────────────────────────────────────────────────────────

const ErrorResponse = {
  type: "object",
  properties: {
    error: { type: "string", description: "Human-readable error message" },
  },
  required: ["error"],
} as const;

// ── TicketResponse ────────────────────────────────────────────────────────────
//
// This is the raw Drizzle ORM row from the `tickets` table. Field names are
// camelCase as returned by the Drizzle database driver. Postgres column names
// are snake_case (e.g. public_id, filed_by_kind) but Drizzle maps them.
//
// Note on naming conventions vs. the request body:
//   - The request body uses `priority` (from the fileBody Zod schema)
//   - The DB column is `severity` (stores the same concept)
//   - The response always uses `severity`

const TicketResponse = {
  type: "object",
  description:
    "Raw Drizzle ORM ticket row — all fields are camelCase as returned by the database driver.",
  properties: {
    id: { type: "string", format: "uuid", description: "Internal UUID primary key" },
    tenantId: { type: "string", format: "uuid" },
    publicId: {
      type: "string",
      description: "Human-readable ticket number, unique per tenant (e.g. TUR-42)",
      example: "TUR-42",
    },
    category: {
      type: "string",
      enum: [
        "buyer_inquiry",
        "dispute",
        "refund_failure",
        "payment_stuck",
        "manual_review",
        "data_correction",
        "tenant_provisioning_failure",
        "other",
      ],
    },
    severity: {
      type: "string",
      enum: ["low", "normal", "high", "urgent"],
      description: "Stored as 'severity'; submitted as 'priority' in the request body — same concept",
    },
    status: {
      type: "string",
      enum: ["open", "in_progress", "waiting_user", "resolved", "closed"],
    },
    title: {
      type: "string",
      description: "Ticket title/subject (stored as 'title'; submitted as 'subject' in the request body)",
    },
    description: { type: "string", nullable: true },
    filedByKind: {
      type: "string",
      enum: ["user", "service"],
      description: "Whether the ticket was filed by a human user or an internal service",
    },
    filedByUserId: {
      type: "string",
      format: "uuid",
      nullable: true,
      description: "Set when filedByKind='user'",
    },
    filedByService: {
      type: "string",
      nullable: true,
      description: "Set when filedByKind='service' (e.g. 'box-office')",
    },
    relatedOrderId: {
      type: "string",
      format: "uuid",
      nullable: true,
      description: "Optional link to an order (from subject_ref parsing)",
    },
    relatedPaymentIntentId: {
      type: "string",
      nullable: true,
      description: "Optional link to a payment intent",
    },
    relatedBuyerId: {
      type: "string",
      format: "uuid",
      nullable: true,
    },
    assignedUserId: {
      type: "string",
      format: "uuid",
      nullable: true,
      description: "Current assignee (a support agent in this tenant)",
    },
    slaAckDueAt: {
      type: "string",
      format: "date-time",
      nullable: true,
      description: "SLA acknowledgement deadline; computed from category + severity at filing time",
    },
    slaResolveDueAt: {
      type: "string",
      format: "date-time",
      nullable: true,
      description: "SLA resolution deadline",
    },
    ackedAt: {
      type: "string",
      format: "date-time",
      nullable: true,
      description: "When the ticket was first acknowledged",
    },
    resolvedAt: {
      type: "string",
      format: "date-time",
      nullable: true,
    },
    closedAt: {
      type: "string",
      format: "date-time",
      nullable: true,
    },
    metadata: {
      type: "object",
      description: "Free-form JSON metadata bag; shape varies by category",
      additionalProperties: true,
    },
    version: {
      type: "integer",
      description: "Optimistic concurrency version; pass as expected_version in status/assign mutations",
    },
    createdAt: { type: "string", format: "date-time" },
    updatedAt: { type: "string", format: "date-time" },
  },
  required: [
    "id",
    "tenantId",
    "publicId",
    "category",
    "severity",
    "status",
    "title",
    "filedByKind",
    "version",
    "createdAt",
    "updatedAt",
  ],
} as const;

// ── TicketEventResponse ───────────────────────────────────────────────────────
//
// Raw Drizzle row from `ticket_events` — append-only audit log.

const TicketEventResponse = {
  type: "object",
  description: "Append-only audit event from the ticket_events table. Fields are camelCase Drizzle rows.",
  properties: {
    id: { type: "string", format: "uuid" },
    tenantId: { type: "string", format: "uuid" },
    ticketId: { type: "string", format: "uuid" },
    eventType: {
      type: "string",
      enum: ["created", "status_changed", "assigned", "commented", "sla_breached"],
      description: "Lifecycle event type",
    },
    actorKind: {
      type: "string",
      enum: ["user", "service", "system"],
      description: "Who triggered this event",
    },
    actorUserId: {
      type: "string",
      format: "uuid",
      nullable: true,
      description: "Set when actorKind='user'",
    },
    actorService: {
      type: "string",
      nullable: true,
      description: "Set when actorKind='service'",
    },
    fromStatus: {
      type: "string",
      nullable: true,
      description: "Previous ticket status; null for 'created' events",
    },
    toStatus: {
      type: "string",
      nullable: true,
      description: "New ticket status; present on status_changed events",
    },
    correlationId: {
      type: "string",
      nullable: true,
      description: "Trace/correlation ID propagated from the triggering request",
    },
    detail: {
      type: "object",
      description:
        "Flexible JSON payload — shape depends on eventType. Examples: {public_id, subject_ref} for 'created'; {from, to} for 'assigned'; {comment_id, internal} for 'commented'; {kind: 'ack'|'resolve'} for 'sla_breached'",
      additionalProperties: true,
    },
    createdAt: { type: "string", format: "date-time" },
  },
  required: ["id", "tenantId", "ticketId", "eventType", "actorKind", "createdAt"],
} as const;

const PaginationSchema = {
  type: "object",
  properties: {
    next_cursor: {
      type: "string",
      nullable: true,
      description: "Pass as 'cursor' on the next request; null when no more results",
    },
  },
  required: ["next_cursor"],
} as const;

const publicIdParam = {
  name: "public_id",
  in: "path",
  required: true,
  schema: { type: "string" },
  description: "Ticket public ID (e.g. TUR-42)",
};

export function buildOpenApiSpec() {
  return {
    openapi: "3.1.0",
    info: {
      title: "Turnstyle Support Core",
      version: "1.0.0",
      description:
        "Support ticket management. Authenticated via JWT (staff or service principal). Tickets are keyed by human-readable public_id (e.g. TUR-42) on the REST surface.",
    },
    servers: [{ url: "http://localhost:3002" }],
    paths: {
      "/v1/tickets": {
        post: {
          operationId: "fileTicket",
          tags: ["Tickets"],
          summary: "File a new support ticket",
          description:
            "Creates a ticket with SLA deadlines computed from category and priority. Idempotent: replaying with the same idempotency_key (or the same correlationId if key is omitted) returns the cached response with `was_already_filed: true`.",
          requestBody: {
            required: true,
            content: {
              "application/json": { schema: FileTicketBody },
            },
          },
          responses: {
            "201": {
              description: "Ticket created",
              content: {
                "application/json": {
                  schema: {
                    type: "object",
                    properties: {
                      ticket: TicketResponse,
                      was_already_filed: {
                        type: "boolean",
                        description: "false on first creation",
                      },
                    },
                    required: ["ticket", "was_already_filed"],
                  },
                },
              },
            },
            "200": {
              description: "Idempotent replay — ticket was already filed with this key",
              content: {
                "application/json": {
                  schema: {
                    type: "object",
                    properties: {
                      ticket: TicketResponse,
                      was_already_filed: {
                        type: "boolean",
                        description: "true on replay",
                      },
                    },
                    required: ["ticket", "was_already_filed"],
                  },
                },
              },
            },
            "400": {
              description: "Validation error",
              content: { "application/json": { schema: ErrorResponse } },
            },
          },
          security: [{ bearerAuth: [] }],
        },
        get: {
          operationId: "listTickets",
          tags: ["Tickets"],
          summary: "List tickets (filtered, paginated)",
          description:
            "Filters support both array-style params (status_in[], category_in[]) and legacy repeated params (status, category). Pagination supports both limit/cursor (preferred) and page_size/page_token (legacy aliases).",
          parameters: [
            {
              name: "status_in[]",
              in: "query",
              schema: { type: "string", enum: ["open", "in_progress", "waiting_user", "resolved", "closed"] },
              description:
                "Filter by status. Repeat for multiple values: ?status_in[]=open&status_in[]=in_progress. Also accepted as 'status' for backwards compatibility.",
            },
            {
              name: "category_in[]",
              in: "query",
              schema: {
                type: "string",
                enum: [
                  "buyer_inquiry",
                  "dispute",
                  "refund_failure",
                  "payment_stuck",
                  "manual_review",
                  "data_correction",
                  "tenant_provisioning_failure",
                  "other",
                ],
              },
              description:
                "Filter by category. Repeat for multiple values. Also accepted as 'category' for backwards compatibility.",
            },
            {
              name: "assignee_user_id",
              in: "query",
              schema: { type: "string", format: "uuid" },
              description: "Filter by assigned agent user ID",
            },
            {
              name: "limit",
              in: "query",
              schema: { type: "integer", default: 50 },
              description: "Max results per page. Also accepted as 'page_size' for backwards compatibility.",
            },
            {
              name: "cursor",
              in: "query",
              schema: { type: "string" },
              description: "Pagination cursor from previous response. Also accepted as 'page_token' for backwards compatibility.",
            },
          ],
          responses: {
            "200": {
              description: "Paginated ticket list",
              content: {
                "application/json": {
                  schema: {
                    type: "object",
                    properties: {
                      data: {
                        type: "array",
                        items: TicketResponse,
                      },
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

      "/v1/tickets/{public_id}": {
        get: {
          operationId: "getTicket",
          tags: ["Tickets"],
          summary: "Get ticket by public ID",
          description: "Returns the ticket wrapped in a `{ ticket }` envelope.",
          parameters: [publicIdParam],
          responses: {
            "200": {
              description: "Ticket detail",
              content: {
                "application/json": {
                  schema: {
                    type: "object",
                    properties: { ticket: TicketResponse },
                    required: ["ticket"],
                  },
                },
              },
            },
            "404": {
              description: "Ticket not found",
              content: { "application/json": { schema: ErrorResponse } },
            },
          },
          security: [{ bearerAuth: [] }],
        },
      },

      "/v1/tickets/{public_id}/status": {
        post: {
          operationId: "changeTicketStatus",
          tags: ["Tickets"],
          summary: "Transition ticket status",
          description:
            "Validates the requested transition against the state machine topology (open→in_progress→resolved→closed, etc.) and checks expected_version for optimistic concurrency. Returns the updated ticket in a `{ ticket }` envelope.",
          parameters: [publicIdParam],
          requestBody: {
            required: true,
            content: {
              "application/json": { schema: ChangeStatusBody },
            },
          },
          responses: {
            "200": {
              description: "Updated ticket after status transition",
              content: {
                "application/json": {
                  schema: {
                    type: "object",
                    properties: { ticket: TicketResponse },
                    required: ["ticket"],
                  },
                },
              },
            },
            "404": {
              description: "Ticket not found",
              content: { "application/json": { schema: ErrorResponse } },
            },
            "409": {
              description: "Version mismatch (optimistic concurrency conflict) or invalid status transition",
              content: { "application/json": { schema: ErrorResponse } },
            },
          },
          security: [{ bearerAuth: [] }],
        },
      },

      "/v1/tickets/{public_id}/assign": {
        post: {
          operationId: "assignTicket",
          tags: ["Tickets"],
          summary: "Assign or unassign a ticket",
          description:
            "Sets assignee_user_id to a user ID to assign, or null to unassign. Checks expected_version for optimistic concurrency. Returns the updated ticket in a `{ ticket }` envelope.",
          parameters: [publicIdParam],
          requestBody: {
            required: true,
            content: {
              "application/json": { schema: AssignTicketBody },
            },
          },
          responses: {
            "200": {
              description: "Updated ticket after assignment change",
              content: {
                "application/json": {
                  schema: {
                    type: "object",
                    properties: { ticket: TicketResponse },
                    required: ["ticket"],
                  },
                },
              },
            },
            "404": {
              description: "Ticket not found",
              content: { "application/json": { schema: ErrorResponse } },
            },
            "409": {
              description: "Version mismatch",
              content: { "application/json": { schema: ErrorResponse } },
            },
          },
          security: [{ bearerAuth: [] }],
        },
      },

      "/v1/tickets/{public_id}/comments": {
        post: {
          operationId: "addComment",
          tags: ["Tickets"],
          summary: "Add a comment to a ticket",
          description:
            "Appends a comment and records a 'commented' audit event. Returns the new comment's ID and the full updated ticket row (not the comment row itself).",
          parameters: [publicIdParam],
          requestBody: {
            required: true,
            content: {
              "application/json": { schema: AddCommentBody },
            },
          },
          responses: {
            "201": {
              description: "Comment added — returns comment_id and the updated ticket",
              content: {
                "application/json": {
                  schema: {
                    type: "object",
                    description: "Note: the response contains the comment ID and the updated ticket row, not a comment detail object.",
                    properties: {
                      comment_id: {
                        type: "string",
                        format: "uuid",
                        description: "ID of the newly inserted comment row",
                      },
                      ticket: TicketResponse,
                    },
                    required: ["comment_id", "ticket"],
                  },
                },
              },
            },
            "404": {
              description: "Ticket not found",
              content: { "application/json": { schema: ErrorResponse } },
            },
          },
          security: [{ bearerAuth: [] }],
        },
      },

      "/v1/tickets/{public_id}/events": {
        get: {
          operationId: "getTicketEvents",
          tags: ["Tickets"],
          summary: "Get audit trail for a ticket",
          description:
            "Returns the chronological append-only audit log for the ticket. Each item is a raw Drizzle ticket_events row (camelCase). The 'detail' field shape varies by eventType.",
          parameters: [publicIdParam],
          responses: {
            "200": {
              description: "Audit event list",
              content: {
                "application/json": {
                  schema: {
                    type: "object",
                    properties: {
                      data: {
                        type: "array",
                        items: TicketEventResponse,
                      },
                    },
                    required: ["data"],
                  },
                },
              },
            },
            "404": {
              description: "Ticket not found",
              content: { "application/json": { schema: ErrorResponse } },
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
            "JWT issued by auth-gateway. Must carry a staff or service principal. Tenant is resolved from the X-Tenant-Id header.",
        },
      },
    },
  };
}
