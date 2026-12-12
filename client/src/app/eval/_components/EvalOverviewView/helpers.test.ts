import { describe, it, expect } from "vitest";
import type { EvalSparkPoint } from "@devdigest/shared";
import { barPercent, formatRunTime, hasSparkline, metricSeries } from "./helpers";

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

describe("formatRunTime (AC-43)", () => {
  it("formats an ISO instant as a 24-hour YYYY-MM-DD HH:mm in the given time zone", () => {
    // The design shows run times as a mono ISO-like stamp; the zone shifts the clock, not the format.
    expect(formatRunTime("2026-05-29T21:14:00Z", "UTC")).toBe("2026-05-29 21:14");
    expect(formatRunTime("2026-05-29T21:14:00Z", "Europe/Kyiv")).toBe("2026-05-30 00:14");
  });
});

describe("barPercent (AC-43)", () => {
  it("turns a 0..1 metric into a rounded bar width and draws nothing for a missing metric", () => {
    // 0.826 fills 83% of the bar; n/a fills none of it.
    expect(barPercent(0.826)).toBe(83);
    expect(barPercent(null)).toBe(0);
  });
});
