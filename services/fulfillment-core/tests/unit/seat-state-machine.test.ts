// Pure unit test for the seat state machine. No DB.
//
// Pins the legal transition graph in place. The plan called for
// `available → held → confirmed → issued → redeemed`, but `redeemed`
// is NOT a seat status — redemption flips the ticket row, not the
// seat row. The wire-level contract on `event_seats.status` is
// available | held | confirmed | issued (with the held -> available
// release back-edge), and that's what this test pins.

import {
  canTransition,
  assertLegalTransition,
} from "../../src/lib/seat-state";
import type { SeatStatus } from "../../src/models/event-seat.model";

describe("seat state machine", () => {
  describe("legal transitions", () => {
    test.each([
      ["available", "held"],
      ["held", "confirmed"],
      ["confirmed", "issued"],
      ["held", "available"],
    ] as const)("%s -> %s is allowed", (from, to) => {
      expect(canTransition(from, to)).toBe(true);
      expect(() => assertLegalTransition(from, to)).not.toThrow();
    });
  });

  describe("illegal transitions", () => {
    test.each([
      // Cannot skip held
      ["available", "confirmed"],
      ["available", "issued"],
      // Cannot skip confirmed
      ["held", "issued"],
      // Cannot un-issue
      ["issued", "held"],
      ["issued", "confirmed"],
      ["issued", "available"],
      // Cannot rewind from confirmed (release of a confirmed hold is
      // a different code path that goes through ticket revocation)
      ["confirmed", "available"],
      ["confirmed", "held"],
      // Self-loops are not transitions
      ["available", "available"],
      ["held", "held"],
    ] as const)("%s -> %s is rejected", (from, to) => {
      expect(canTransition(from, to)).toBe(false);
      expect(() => assertLegalTransition(from, to)).toThrow(/illegal/);
    });
  });

  test("the legal walk available -> held -> confirmed -> issued completes", () => {
    const walk: SeatStatus[] = ["available", "held", "confirmed", "issued"];
    for (let i = 1; i < walk.length; i++) {
      expect(canTransition(walk[i - 1]!, walk[i]!)).toBe(true);
    }
  });

  test("the release back-edge held -> available is allowed", () => {
    expect(canTransition("held", "available")).toBe(true);
  });
});
