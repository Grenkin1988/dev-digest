/* Pure helpers of the agent dashboard: the range from the URL, the tile sparklines and
   the label key of an alert's metric. */
import type { EvalDropAlert, EvalTrendPointDto } from "@devdigest/shared";
import type { TileSparklines } from "@/components/eval";
import { DEFAULT_DAYS, RANGE_DAYS, type RangeDays } from "./constants";

/** The `?days=` value when it is one of the offered ranges, else the default (30). */
export function parseDaysParam(raw: string | null): RangeDays {
  const days = RANGE_DAYS.find((d) => String(d) === raw);
  return days ?? DEFAULT_DAYS;
}

function series(points: readonly EvalTrendPointDto[], metric: "recall" | "precision" | "citation_accuracy"): number[] {
  return points.map((p) => p[metric]).filter((v): v is number => v !== null);
}

/** Score history per metric over the counted runs of the range, oldest first. */
export function trendSparklines(points: readonly EvalTrendPointDto[]): Required<TileSparklines> {
  return {
    recall: series(points, "recall"),
    precision: series(points, "precision"),
    citation: series(points, "citation_accuracy"),
  };
}

/** Message key (under `eval.evalsTab`) of the metric an alert is about. */
export function alertMetricKey(metric: EvalDropAlert["metric"]): "metricRecall" | "metricPrecision" | "metricCitation" {
  switch (metric) {
    case "recall":
      return "metricRecall";
    case "precision":
      return "metricPrecision";
    case "citation_accuracy":
      return "metricCitation";
  }
}
