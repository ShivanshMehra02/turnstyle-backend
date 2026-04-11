// nextSeverity is the only state machine the SLA sweeper relies on. Test it
// in isolation so a regression is impossible to mask via DB noise.
import { describe, expect, test } from "bun:test";
import { nextSeverity, SEVERITY_LADDER } from "../../src/db/queries/tickets";

describe("nextSeverity", () => {
  test("walks the ladder one rung per call", () => {
    expect(nextSeverity("low")).toBe("normal");
    expect(nextSeverity("normal")).toBe("high");
    expect(nextSeverity("high")).toBe("urgent");
  });

  test("urgent is the top rung — saturates", () => {
    expect(nextSeverity("urgent")).toBe("urgent");
  });

  test("unknown values fall back to urgent", () => {
    // Defensive: a hand-edited row or a forgotten enum value must not stall
    // the sweeper.
    expect(nextSeverity("nonsense")).toBe("urgent");
  });

  test("ladder is exactly the four canonical rungs in order", () => {
    expect([...SEVERITY_LADDER]).toEqual(["low", "normal", "high", "urgent"]);
  });
});
