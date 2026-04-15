// Validates that the order creation error response returns the correct
// schema error based on the caller's intent. A flat body (no `items` or
// `event_id`) should see flat schema errors; a nested body should see
// nested schema errors.

import { test, expect, describe } from "bun:test";
import { z } from "zod";

// Re-declare the schemas inline to keep this a pure unit test that
// doesn't pull in the full app graph (which needs DATABASE_URL etc.).
// The shapes mirror src/http/routes/orders.ts exactly.
const flatOrderSchema = z.object({
  tenantId: z.string().uuid().optional(),
  eventId: z.string().uuid(),
  seatIds: z.array(z.string()).min(1).optional(),
  gaTierId: z.string().uuid().optional(),
  quantity: z.number().int().positive().optional(),
}).superRefine((body, ctx) => {
  const hasReserved = Array.isArray(body.seatIds) && body.seatIds.length > 0;
  const hasGa = Boolean(body.gaTierId) || body.quantity != null;
  if (hasReserved === hasGa) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: "provide exactly one of seatIds or (gaTierId + quantity)",
      path: ["seatIds"],
    });
  }
});

const nestedOrderSchema = z.object({
  event_id: z.string().uuid(),
  items: z.array(
    z.object({
      tier_id: z.string().uuid(),
      quantity: z.number().int().positive(),
      seat_ids: z.array(z.string()).optional(),
    }),
  ).min(1),
});

function pickError(body: unknown) {
  const flat = flatOrderSchema.safeParse(body);
  const nested = !flat.success ? nestedOrderSchema.safeParse(body) : null;
  if (!flat.success && !nested?.success) {
    const bodyObj = body as Record<string, unknown>;
    const intendedNested = bodyObj && ('items' in bodyObj || 'event_id' in bodyObj);
    return intendedNested
      ? (nested?.error?.format() ?? flat.error.format())
      : flat.error.format();
  }
  return null; // one of them parsed
}

describe("order creation error response intent detection", () => {
  test("flat body missing eventId → flat schema error, no items/event_id references", () => {
    // A flat body that's invalid (missing eventId entirely)
    const body = { tenantId: "11111111-1111-1111-1111-111111111111" };
    const details = pickError(body);
    expect(details).not.toBeNull();

    const detailsStr = JSON.stringify(details);
    // The error should be from the flat schema (eventId is required)
    expect(detailsStr).toContain("eventId");
    // It should NOT contain nested-only fields like "items" or "event_id"
    // as top-level error paths
    expect(details).not.toHaveProperty("items");
    expect(details).not.toHaveProperty("event_id");
  });

  test("flat body with bad eventId → flat schema error", () => {
    const body = { eventId: "not-a-uuid" };
    const details = pickError(body);
    expect(details).not.toBeNull();

    const detailsStr = JSON.stringify(details);
    expect(detailsStr).toContain("eventId");
    expect(details).not.toHaveProperty("items");
    expect(details).not.toHaveProperty("event_id");
  });

  test("nested body with bad event_id → nested schema error", () => {
    const body = { event_id: "not-a-uuid", items: [] };
    const details = pickError(body);
    expect(details).not.toBeNull();

    // Should reference nested schema fields
    const detailsStr = JSON.stringify(details);
    expect(detailsStr).toContain("event_id");
  });

  test("body with items key → treated as nested intent", () => {
    const body = { items: "invalid" };
    const details = pickError(body);
    expect(details).not.toBeNull();
    // The error should come from the nested schema since 'items' is present
    const detailsStr = JSON.stringify(details);
    expect(detailsStr).toContain("items");
  });
});
