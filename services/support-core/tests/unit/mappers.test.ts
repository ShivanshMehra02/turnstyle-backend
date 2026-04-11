// Round-trip mapper tests. Especially the subject_ref composition since
// that's the lossiest part of the row↔proto translation.
import { describe, expect, test } from "bun:test";
import {
  buildSubjectRef,
  categoryFromProto,
  categoryToProto,
  parseSubjectRef,
  priorityFromProto,
  priorityToProto,
  statusFromProto,
  statusToProto,
  ticketRowToProto,
} from "../../src/grpc/utils/mappers";
import type { TicketRow } from "../../src/db/queries/tickets";

const baseRow: TicketRow = {
  id: "00000000-0000-0000-0000-000000000001",
  tenantId: "00000000-0000-0000-0000-0000000000a0",
  publicId: "T-000001",
  category: "refund_failure",
  severity: "high",
  status: "in_progress",
  title: "Failing refund",
  description: "Stripe returned card_declined",
  filedByKind: "service",
  filedByUserId: null,
  filedByService: "box-office",
  relatedOrderId: "00000000-0000-0000-0000-0000000000b0",
  relatedPaymentIntentId: null,
  relatedBuyerId: null,
  assignedUserId: null,
  slaAckDueAt: new Date("2026-01-01T01:00:00Z"),
  slaResolveDueAt: new Date("2026-01-01T05:00:00Z"),
  ackedAt: null,
  resolvedAt: null,
  closedAt: null,
  metadata: { idempotency_key: "file:abc:1" },
  version: 3,
  createdAt: new Date("2026-01-01T00:00:00Z"),
  updatedAt: new Date("2026-01-01T00:30:00Z"),
};

describe("enum round-trips", () => {
  test("category", () => {
    expect(categoryFromProto(categoryToProto("refund_failure"))).toBe("refund_failure");
    expect(categoryToProto(categoryFromProto("REFUND_FAILURE"))).toBe("REFUND_FAILURE");
  });
  test("status", () => {
    expect(statusFromProto(statusToProto("in_progress"))).toBe("in_progress");
    expect(statusToProto(statusFromProto("IN_PROGRESS"))).toBe("IN_PROGRESS");
  });
  test("priority", () => {
    expect(priorityFromProto(priorityToProto("urgent"))).toBe("urgent");
  });
});

describe("subject_ref", () => {
  test("buildSubjectRef prefers order over payment over buyer", () => {
    expect(buildSubjectRef(baseRow)).toBe(`order:${baseRow.relatedOrderId}`);
    const justPayment = { ...baseRow, relatedOrderId: null, relatedPaymentIntentId: "pi_x" };
    expect(buildSubjectRef(justPayment)).toBe("payment:pi_x");
    const empty = { ...baseRow, relatedOrderId: null };
    expect(buildSubjectRef(empty)).toBe("");
  });

  test("parseSubjectRef inverse", () => {
    expect(parseSubjectRef("order:abc")).toEqual({
      relatedOrderId: "abc",
      relatedPaymentIntentId: null,
      relatedBuyerId: null,
    });
    expect(parseSubjectRef("payment:pi_1")).toEqual({
      relatedOrderId: null,
      relatedPaymentIntentId: "pi_1",
      relatedBuyerId: null,
    });
    expect(parseSubjectRef("")).toEqual({
      relatedOrderId: null,
      relatedPaymentIntentId: null,
      relatedBuyerId: null,
    });
  });
});

describe("ticketRowToProto", () => {
  test("maps every field", () => {
    const proto = ticketRowToProto(baseRow);
    expect(proto.ticketId).toBe(baseRow.id);
    expect(proto.category).toBe("REFUND_FAILURE");
    expect(proto.status).toBe("IN_PROGRESS");
    expect(proto.priority).toBe("HIGH");
    expect(proto.subject).toBe(baseRow.title);
    expect(proto.subjectRef).toBe(`order:${baseRow.relatedOrderId}`);
    expect(proto.version).toBe(3);
    expect(proto.createdAt).toBe(baseRow.createdAt.toISOString());
  });
});
