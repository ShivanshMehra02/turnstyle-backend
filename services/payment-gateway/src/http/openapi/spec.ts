import {
  CreatePaymentIntentBody,
  CreateRefundBody,
  CreateWebhookEndpointBody,
} from "./schemas";

const PaymentIntentResponse = {
  type: "object",
  properties: {
    id: { type: "string", example: "pi_abc123" },
    object: { type: "string", enum: ["payment_intent"] },
    status: {
      type: "string",
      enum: [
        "requires_payment_method",
        "processing",
        "succeeded",
        "failed",
      ],
    },
    amount: { type: "integer", description: "Amount in cents" },
    currency: { type: "string", example: "usd" },
    return_url: { type: "string", format: "uri" },
    metadata: { type: "object", additionalProperties: true },
    last_error: { type: "string", nullable: true },
    client_secret: { type: "string" },
    created: { type: "integer", description: "Unix timestamp" },
    hosted_url: { type: "string", format: "uri" },
  },
} as const;

const RefundResponse = {
  type: "object",
  properties: {
    id: { type: "string", example: "re_abc123" },
    object: { type: "string", enum: ["refund"] },
    status: { type: "string", enum: ["succeeded"] },
    amount: { type: "integer" },
    currency: { type: "string" },
    reason: { type: "string", nullable: true },
    created: { type: "integer", description: "Unix timestamp" },
  },
} as const;

const WebhookEndpointResponse = {
  type: "object",
  properties: {
    id: { type: "string", example: "we_abc123" },
    object: { type: "string", enum: ["webhook_endpoint"] },
    url: { type: "string", format: "uri" },
    enabled_events: { type: "array", items: { type: "string" } },
    secret: {
      type: "string",
      description: "Returned once at creation; never echoed again.",
    },
    created: { type: "integer", description: "Unix timestamp" },
  },
} as const;

const ErrorResponse = {
  type: "object",
  properties: {
    error: { type: "string" },
    detail: { type: "string" },
  },
} as const;

export function buildOpenApiSpec() {
  return {
    openapi: "3.1.0",
    info: {
      title: "Turnstyle Payment Gateway",
      version: "1.0.0",
      description:
        "Simulated payment processing service (Stripe-like). Server-to-server API authenticated via secret key.",
    },
    servers: [{ url: "http://localhost:4000" }],
    paths: {
      "/v1/payment_intents": {
        post: {
          operationId: "createPaymentIntent",
          tags: ["Payment Intents"],
          summary: "Create a payment intent",
          description:
            "Creates a new payment intent. Supports idempotency via the Idempotency-Key header.",
          parameters: [
            {
              name: "Idempotency-Key",
              in: "header",
              required: false,
              schema: { type: "string" },
              description: "Optional idempotency key to prevent duplicate creates.",
            },
          ],
          requestBody: {
            required: true,
            content: {
              "application/json": { schema: CreatePaymentIntentBody },
            },
          },
          responses: {
            "201": {
              description: "Payment intent created",
              content: {
                "application/json": { schema: PaymentIntentResponse },
              },
            },
            "200": {
              description: "Idempotent replay of existing payment intent",
              content: {
                "application/json": { schema: PaymentIntentResponse },
              },
            },
            "400": {
              description: "Validation error or return_url host not allowed",
              content: { "application/json": { schema: ErrorResponse } },
            },
          },
          security: [{ secretKey: [] }],
        },
      },
      "/v1/payment_intents/{id}": {
        get: {
          operationId: "getPaymentIntent",
          tags: ["Payment Intents"],
          summary: "Retrieve a payment intent",
          parameters: [
            {
              name: "id",
              in: "path",
              required: true,
              schema: { type: "string" },
            },
          ],
          responses: {
            "200": {
              description: "Payment intent details",
              content: {
                "application/json": { schema: PaymentIntentResponse },
              },
            },
            "404": {
              description: "Not found",
              content: { "application/json": { schema: ErrorResponse } },
            },
          },
          security: [{ secretKey: [] }],
        },
      },
      "/v1/payment_intents/{id}/confirm": {
        post: {
          operationId: "confirmPaymentIntent",
          tags: ["Payment Intents"],
          summary: "Confirm a payment intent",
          description:
            "Advances the payment intent from requires_payment_method to processing, then resolves based on the simulated behaviour.",
          parameters: [
            {
              name: "id",
              in: "path",
              required: true,
              schema: { type: "string" },
            },
          ],
          responses: {
            "200": {
              description: "Payment intent after confirmation",
              content: {
                "application/json": { schema: PaymentIntentResponse },
              },
            },
            "404": {
              description: "Not found",
              content: { "application/json": { schema: ErrorResponse } },
            },
          },
          security: [{ secretKey: [] }],
        },
      },
      "/v1/refunds": {
        post: {
          operationId: "createRefund",
          tags: ["Refunds"],
          summary: "Create a refund",
          description:
            "Refunds a charge fully or partially. Supports idempotency via the Idempotency-Key header.",
          parameters: [
            {
              name: "Idempotency-Key",
              in: "header",
              required: false,
              schema: { type: "string" },
            },
          ],
          requestBody: {
            required: true,
            content: {
              "application/json": { schema: CreateRefundBody },
            },
          },
          responses: {
            "201": {
              description: "Refund created",
              content: { "application/json": { schema: RefundResponse } },
            },
            "200": {
              description: "Idempotent replay",
              content: { "application/json": { schema: RefundResponse } },
            },
            "400": {
              description: "Charge not refundable or refund exceeds remaining",
              content: { "application/json": { schema: ErrorResponse } },
            },
            "404": {
              description: "Charge not found",
              content: { "application/json": { schema: ErrorResponse } },
            },
          },
          security: [{ secretKey: [] }],
        },
      },
      "/v1/webhook_endpoints": {
        post: {
          operationId: "createWebhookEndpoint",
          tags: ["Webhook Endpoints"],
          summary: "Register a webhook endpoint",
          description:
            "Registers a new webhook endpoint. The endpoint secret is returned once at creation and never echoed again.",
          requestBody: {
            required: true,
            content: {
              "application/json": { schema: CreateWebhookEndpointBody },
            },
          },
          responses: {
            "201": {
              description: "Webhook endpoint created (includes secret)",
              content: {
                "application/json": { schema: WebhookEndpointResponse },
              },
            },
          },
          security: [{ secretKey: [] }],
        },
      },
    },
    components: {
      securitySchemes: {
        secretKey: {
          type: "http",
          scheme: "bearer",
          description: "Account secret key (Bearer token)",
        },
      },
    },
  };
}
