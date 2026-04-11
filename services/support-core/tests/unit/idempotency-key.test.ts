// parseIdempotencyKey unit tests.
//
// The shared preamble defines the key form as
// `{op}:{entity_id}:{attempt_n}`. FileTicket is special-cased to
// `file_ticket:{tenant_id}:{correlation_id}` because the upstream caller
// has a correlation id but no entity id at file time.
//
// These tests pin both shapes so a future regression can't silently
// loosen the contract.
import { describe, expect, test } from "bun:test";
import { parseIdempotencyKey } from "../../src/lib/idempotency";

describe("parseIdempotencyKey", () => {
  describe("generic form (op:entity_id:attempt_n)", () => {
    test("parses a well-formed key", () => {
      const parsed = parseIdempotencyKey("update_status:tkt-42:1");
      expect(parsed.op).toBe("update_status");
      expect(parsed.entityId).toBe("tkt-42");
      expect(parsed.attempt).toBe(1);
    });

    test("parses a multi-digit attempt", () => {
      const parsed = parseIdempotencyKey("assign:abc-123:147");
      expect(parsed.attempt).toBe(147);
    });

    test("rejects a non-integer attempt", () => {
      expect(() =>
        parseIdempotencyKey("update_status:tkt-42:third"),
      ).toThrow(/positive integer/);
    });

    test("rejects attempt=0 (must be >= 1)", () => {
      expect(() => parseIdempotencyKey("update_status:tkt-42:0")).toThrow(
        />= 1/,
      );
    });

    test("rejects negative attempts", () => {
      expect(() =>
        parseIdempotencyKey("update_status:tkt-42:-1"),
      ).toThrow(/positive integer/);
    });
  });

  describe("file_ticket special form", () => {
    test("accepts a UUID correlation id as the third segment", () => {
      const parsed = parseIdempotencyKey(
        "file_ticket:tenant-aaa:550e8400-e29b-41d4-a716-446655440000",
      );
      expect(parsed.op).toBe("file_ticket");
      expect(parsed.entityId).toBe("tenant-aaa");
      // file_ticket's third segment is a correlation id, not an attempt
      // counter — the parser surfaces this as `attempt: null`.
      expect(parsed.attempt).toBeNull();
    });

    test("accepts an opaque correlation id (not a UUID)", () => {
      const parsed = parseIdempotencyKey(
        "file_ticket:tenant-bbb:corr-abc-123",
      );
      expect(parsed.attempt).toBeNull();
    });
  });

  describe("malformed input", () => {
    test("rejects empty string", () => {
      expect(() => parseIdempotencyKey("")).toThrow(/non-empty/);
    });

    test("rejects too few segments", () => {
      expect(() => parseIdempotencyKey("update_status:tkt-42")).toThrow(
        /got \d+ segments/,
      );
    });

    test("rejects too many segments", () => {
      expect(() =>
        parseIdempotencyKey("update_status:tkt-42:1:extra"),
      ).toThrow(/got \d+ segments/);
    });

    test("rejects empty segments", () => {
      expect(() => parseIdempotencyKey("update_status::1")).toThrow(
        /non-empty/,
      );
    });
  });
});
