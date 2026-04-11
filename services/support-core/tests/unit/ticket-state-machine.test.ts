// Full transition matrix for the ticket state machine.
//
// Topology under test:
//
//     open          → in_progress | waiting_user | resolved | closed
//     in_progress   → waiting_user | resolved    | closed
//     waiting_user  → in_progress  | resolved    | closed
//     resolved      → closed       | in_progress  (re-open)
//     closed        → ∅            (terminal)
//
// Self-transitions are NOT allowed (e.g. open→open). The post-bootstrap
// spec calls this out explicitly: a UI bug that re-emits the current
// status should fail loud, not silently no-op.
import { describe, expect, test } from "bun:test";
import {
  TICKET_STATUSES,
  type TicketStatus,
  assertTransition,
  canTransition,
  isTicketStatus,
} from "../../src/lib/ticket-state-machine";
import { IllegalTransitionError } from "../../src/lib/errors";

const ALLOWED: Record<TicketStatus, TicketStatus[]> = {
  open: ["in_progress", "waiting_user", "resolved", "closed"],
  in_progress: ["waiting_user", "resolved", "closed"],
  waiting_user: ["in_progress", "resolved", "closed"],
  resolved: ["closed", "in_progress"],
  closed: [],
};

describe("isTicketStatus", () => {
  test("accepts every documented status", () => {
    for (const status of TICKET_STATUSES) {
      expect(isTicketStatus(status)).toBe(true);
    }
  });

  test("rejects garbage", () => {
    expect(isTicketStatus("OPEN")).toBe(false); // case-sensitive: lowercase only
    expect(isTicketStatus("pending")).toBe(false);
    expect(isTicketStatus("")).toBe(false);
  });
});

describe("canTransition (full matrix)", () => {
  for (const from of TICKET_STATUSES) {
    for (const to of TICKET_STATUSES) {
      const expected = ALLOWED[from].includes(to);
      test(`${from} → ${to} is ${expected ? "allowed" : "rejected"}`, () => {
        expect(canTransition(from, to)).toBe(expected);
      });
    }
  }
});

describe("canTransition self-transitions", () => {
  for (const status of TICKET_STATUSES) {
    test(`${status} → ${status} is rejected`, () => {
      expect(canTransition(status, status)).toBe(false);
    });
  }
});

describe("canTransition unknown statuses", () => {
  test("unknown `from` → known `to` is rejected", () => {
    expect(canTransition("foo", "open")).toBe(false);
  });
  test("known `from` → unknown `to` is rejected", () => {
    expect(canTransition("open", "bar")).toBe(false);
  });
});

describe("assertTransition", () => {
  test("returns void on a legal transition", () => {
    expect(() => assertTransition("open", "in_progress")).not.toThrow();
  });

  test("throws IllegalTransitionError on an illegal transition", () => {
    expect(() => assertTransition("closed", "open")).toThrow(
      IllegalTransitionError,
    );
  });

  test("error carries `from`, `to`, and field name", () => {
    let caught: IllegalTransitionError | null = null;
    try {
      assertTransition("closed", "in_progress");
    } catch (err) {
      if (err instanceof IllegalTransitionError) caught = err;
    }
    expect(caught).not.toBeNull();
    expect(caught!.from).toBe("closed");
    expect(caught!.to).toBe("in_progress");
    expect(caught!.field).toBe("new_status");
  });

  test("re-open path: resolved → in_progress is legal", () => {
    expect(() => assertTransition("resolved", "in_progress")).not.toThrow();
  });
});
