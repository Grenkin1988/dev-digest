import { describe, it, expect } from "vitest";
import type { EvalDropAlert, EvalTrendPointDto } from "@devdigest/shared";
import { alertMetricKey, parseDaysParam, trendSparklines } from "./helpers";

describe("parseDaysParam (AC-45, AC-66)", () => {
  it("accepts the three offered ranges", () => {
    expect(parseDaysParam("7")).toBe(7);
    expect(parseDaysParam("30")).toBe(30);
    expect(parseDaysParam("90")).toBe(90);
  });

  it("falls back to 30 for anything else, so a bad URL never reaches the API", () => {
    for (const bad of [null, "", "0", "-7", "14", "365", "abc", "7.5", "30days", "1e2"]) {
      expect(parseDaysParam(bad)).toBe(30);
    }
  });
});

describe("trendSparklines (AC-45)", () => {
  const p = (recall: number | null, precision: number | null, citation: number | null): EvalTrendPointDto => ({
    run_id: "r",
    ran_at: "2026-12-01T10:00:00Z",
    agent_version: 1,
    dataset_version: 1,
    recall,
    precision,
    citation_accuracy: citation,
  });

  it("builds one series per metric from the trend, oldest first, skipping runs without a value", () => {
    expect(trendSparklines([p(0.5, 0.4, null), p(null, 0.6, 0.9), p(0.8, 0.7, 1)])).toEqual({
      recall: [0.5, 0.8],
      precision: [0.4, 0.6, 0.7],
      citation: [0.9, 1],
    });
  });
});

describe("alertMetricKey (AC-48)", () => {
  it("maps every alert metric to its label key", () => {
    const metrics: EvalDropAlert["metric"][] = ["recall", "precision", "citation_accuracy"];
    expect(metrics.map(alertMetricKey)).toEqual(["metricRecall", "metricPrecision", "metricCitation"]);
  });
});
