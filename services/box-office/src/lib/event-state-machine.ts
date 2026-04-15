// Event status state machine.
//
//   draft → on_sale → sold_out → completed
//     ↓        ↓          ↓
//     cancelled cancelled  cancelled
//
// `completed` is terminal — no transitions out.

export type EventStatus =
  | "draft"
  | "on_sale"
  | "sold_out"
  | "completed"
  | "cancelled";

const VALID_TRANSITIONS: Record<EventStatus, EventStatus[]> = {
  draft: ["on_sale", "cancelled"],
  on_sale: ["sold_out", "completed", "cancelled"],
  sold_out: ["completed", "cancelled"],
  completed: [],
  cancelled: [],
};

export function canTransition(from: EventStatus, to: EventStatus): boolean {
  return VALID_TRANSITIONS[from]?.includes(to) ?? false;
}

export function validateTransition(from: EventStatus, to: EventStatus): void {
  if (!canTransition(from, to)) {
    throw Object.assign(
      new Error(`invalid status transition: ${from} → ${to}`),
      { code: "FAILED_PRECONDITION", status: 409 },
    );
  }
}
