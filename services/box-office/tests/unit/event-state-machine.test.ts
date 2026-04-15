// Unit tests for the event status state machine. Pure logic — no DB.

import { test, expect, describe } from "bun:test";
import {
  canTransition,
  validateTransition,
} from "../../src/lib/event-state-machine";

describe("canTransition", () => {
  test("draft → on_sale is valid", () => {
    expect(canTransition("draft", "on_sale")).toBe(true);
  });

  test("on_sale → draft is invalid", () => {
    expect(canTransition("on_sale", "draft")).toBe(false);
  });

  test("on_sale → cancelled is valid", () => {
    expect(canTransition("on_sale", "cancelled")).toBe(true);
  });

  test("completed → cancelled is invalid", () => {
    expect(canTransition("completed", "cancelled")).toBe(false);
  });

  test("on_sale → completed is valid", () => {
    expect(canTransition("on_sale", "completed")).toBe(true);
  });

  test("sold_out → completed is valid", () => {
    expect(canTransition("sold_out", "completed")).toBe(true);
  });

  test("draft → cancelled is valid", () => {
    expect(canTransition("draft", "cancelled")).toBe(true);
  });

  test("sold_out → cancelled is valid", () => {
    expect(canTransition("sold_out", "cancelled")).toBe(true);
  });

  test("cancelled → anything is invalid", () => {
    expect(canTransition("cancelled", "draft")).toBe(false);
    expect(canTransition("cancelled", "on_sale")).toBe(false);
    expect(canTransition("cancelled", "completed")).toBe(false);
  });

  test("on_sale → sold_out is valid", () => {
    expect(canTransition("on_sale", "sold_out")).toBe(true);
  });
});

describe("validateTransition", () => {
  test("valid transition does not throw", () => {
    expect(() => validateTransition("draft", "on_sale")).not.toThrow();
  });

  test("invalid transition throws with FAILED_PRECONDITION", () => {
    try {
      validateTransition("completed", "draft");
      expect(true).toBe(false); // should not reach
    } catch (err: any) {
      expect(err.code).toBe("FAILED_PRECONDITION");
      expect(err.status).toBe(409);
      expect(err.message).toContain("completed → draft");
    }
  });
});
