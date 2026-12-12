import type { TrendMetric } from "./helpers";

/** Size of the SVG viewBox and its plot rectangle (SVG units; the chart scales to its box). */
export const CHART = { width: 720, height: 280, left: 44, right: 16, top: 16, bottom: 40 } as const;

/** The y-axis gridlines (one axis, 0..100%). */
export const GRID_LEVELS = [0, 0.25, 0.5, 0.75, 1] as const;

/** Marker shape and line dash carry each series' identity, not colour alone. */
export interface SeriesStyle {
  metric: TrendMetric;
  /** Key under `eval.dashboard.legend`. */
  legendKey: "recall" | "precision" | "citation";
  shape: "circle" | "square" | "triangle";
  dash: string | undefined;
  color: string;
}

export const SERIES: readonly SeriesStyle[] = [
  { metric: "recall", legendKey: "recall", shape: "circle", dash: undefined, color: "var(--accent)" },
  { metric: "precision", legendKey: "precision", shape: "square", dash: "6 3", color: "var(--warn)" },
  { metric: "citation_accuracy", legendKey: "citation", shape: "triangle", dash: "2 3", color: "var(--ok)" },
];

/** Width of the invisible hit band of a run: at least 16 px wide, so a point is easy to hover. */
export const MIN_HIT_WIDTH = 16;
