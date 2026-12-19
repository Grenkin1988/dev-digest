/* Configure run totals — AC-11, AC-12 (and the "—" rule of AC-10). */
import { describe, it, expect } from "vitest";
import type { AgentEstimate } from "@devdigest/shared";
import { estimateTotal, formatEstimate } from "./helpers";

const est = (agent_id: string, ms: number | null, usd: number | null): AgentEstimate => ({
  agent_id,
  avg_duration_ms: ms,
  avg_cost_usd: usd,
  sample_size: ms == null ? 0 : 3,
});

describe("estimateTotal", () => {
  it("AC-11: time is the max, cost the sum, over the selected agents", () => {
    const r = estimateTotal(["a", "b"], [est("a", 6200, 0.012), est("b", 8100, 0.02), est("c", 99_000, 5)]);
    // Expected: parallel fan-out takes as long as the slowest selected agent; the unselected one is ignored.
    expect(r.seconds).toBe(8.1);
    expect(r.cost).toBeCloseTo(0.032, 6);
    expect(r.unknown).toBe(false);
  });

  it("AC-12: an agent without an estimate keeps the known part and marks unknown", () => {
    const r = estimateTotal(["a", "b"], [est("a", 6200, 0.012), est("b", null, null)]);
    // Expected: totals come from the known agent only; unknown is flagged.
    expect(r.seconds).toBe(6.2);
    expect(r.cost).toBeCloseTo(0.012, 6);
    expect(r.unknown).toBe(true);
  });

  it("AC-12: an agent missing from the estimates list counts as unknown", () => {
    const r = estimateTotal(["a", "ghost"], [est("a", 1000, 0.001)]);
    // Expected: no estimate entry at all is the same as a null estimate.
    expect(r.unknown).toBe(true);
    expect(r.seconds).toBe(1);
  });

  it("AC-12: all unknown gives null time and null cost, never 0", () => {
    const r = estimateTotal(["a", "b"], [est("a", null, null)]);
    // Expected: null for both, so the UI can print "—".
    expect(r).toEqual({ seconds: null, cost: null, unknown: true });
  });

  it("AC-14: with no estimates at all (request failed) every total is unknown", () => {
    // Expected: undefined estimates behave like an empty list.
    expect(estimateTotal(["a"], undefined)).toEqual({ seconds: null, cost: null, unknown: true });
  });

  it("an empty selection is not unknown", () => {
    // Expected: nothing selected, nothing to estimate.
    expect(estimateTotal([], [est("a", 1, 1)])).toEqual({ seconds: null, cost: null, unknown: false });
  });
});

describe("formatEstimate", () => {
  it("AC-10: shows time and cost, and — for each null part", () => {
    // Expected: known values formatted; null parts are "—", never 0.
    expect(formatEstimate(6200, 0.012)).toBe("6.2s · $0.012");
    expect(formatEstimate(null, null)).toBe("— · —");
    expect(formatEstimate(8100, null)).toBe("8.1s · —");
  });
});
