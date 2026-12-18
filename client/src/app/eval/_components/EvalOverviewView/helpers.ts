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

/** A run time as "YYYY-MM-DD HH:mm" in the given time zone (the design's mono timestamp). */
export function formatRunTime(iso: string, timeZone?: string): string {
  // sv-SE is the one built-in locale that formats dates as ISO "2026-05-29 09:14".
  return new Intl.DateTimeFormat("sv-SE", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    timeZone,
  }).format(new Date(iso));
}

/** A metric (0..1) as a bar width in percent; `null` draws an empty bar. */
export function barPercent(value: number | null): number {
  return value === null ? 0 : Math.round(value * 100);
}
