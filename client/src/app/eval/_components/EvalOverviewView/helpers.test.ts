import { describe, it, expect } from "vitest";
import type { EvalSparkPoint } from "@devdigest/shared";
import { hasSparkline, metricSeries } from "./helpers";

const point = (over: Partial<EvalSparkPoint>): EvalSparkPoint => ({
  ran_at: "2026-12-01T10:00:00Z",
  recall: null,
  precision: null,
  citation_accuracy: null,
  ...over,
});

describe("metricSeries (AC-43)", () => {
  it("reads one metric across the card's counted runs, oldest first, skipping runs without a value", () => {
    const spark = [point({ recall: 0.5 }), point({ recall: null }), point({ recall: 0.8, precision: 0.4 })];
    expect(metricSeries(spark, "recall")).toEqual([0.5, 0.8]);
    expect(metricSeries(spark, "precision")).toEqual([0.4]);
    expect(metricSeries(spark, "citation_accuracy")).toEqual([]);
  });
});

describe("hasSparkline (AC-43)", () => {
  it("needs at least two points: one point has no line to draw", () => {
    expect(hasSparkline([])).toBe(false);
    expect(hasSparkline([0.5])).toBe(false);
    expect(hasSparkline([0.5, 0.6])).toBe(true);
  });
});
