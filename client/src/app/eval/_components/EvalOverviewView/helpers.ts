/* Pure helpers of the /eval overview: the series behind a card's sparklines. */
import type { EvalSparkPoint } from "@devdigest/shared";

export type SparkMetric = "recall" | "precision" | "citation_accuracy";

/** One metric across a card's counted runs (oldest first); runs without a value are skipped. */
export function metricSeries(sparkline: readonly EvalSparkPoint[], metric: SparkMetric): number[] {
  return sparkline.map((p) => p[metric]).filter((v): v is number => v !== null);
}

/** A line needs two points. */
export function hasSparkline(series: readonly number[]): boolean {
  return series.length >= 2;
}
