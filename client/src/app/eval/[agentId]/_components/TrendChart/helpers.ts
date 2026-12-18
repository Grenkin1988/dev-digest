/* Pure geometry of the trend chart: scales, series coordinates, paths and where the
   dataset version changes. No React, no DOM. */
import type { EvalDatasetChange, EvalTrendPointDto } from "@devdigest/shared";

export type TrendMetric = "recall" | "precision" | "citation_accuracy";

/** The plot rectangle inside the SVG, in SVG units. */
export interface Plot {
  left: number;
  width: number;
  top: number;
  height: number;
}

export interface Coord {
  /** Index of the run in the trend. */
  index: number;
  x: number;
  y: number;
}

/** Runs are spaced evenly (an ordinal axis); a lone run sits in the middle. */
export function xAt(index: number, count: number, left: number, width: number): number {
  return count <= 1 ? left + width / 2 : left + (index * width) / (count - 1);
}

/** A score in 0..1 on the single y axis: 0 at the bottom, 1 at the top. */
export function yAt(value: number, top: number, height: number): number {
  return top + (1 - value) * height;
}

/** The drawn points of one metric: runs without a value are skipped, the run's x is kept. */
export function seriesCoords(points: readonly EvalTrendPointDto[], metric: TrendMetric, plot: Plot): Coord[] {
  const out: Coord[] = [];
  points.forEach((p, index) => {
    const value = p[metric];
    if (value === null) return;
    out.push({ index, x: xAt(index, points.length, plot.left, plot.width), y: yAt(value, plot.top, plot.height) });
  });
  return out;
}

/** An SVG path through the coordinates; empty with fewer than two (nothing to connect). */
export function linePath(coords: readonly Coord[]): string {
  if (coords.length < 2) return "";
  return coords.map((c, i) => `${i === 0 ? "M" : "L"}${c.x},${c.y}`).join(" ");
}

/** The x of each dataset change: halfway between the run before and the run after it. */
export function changeXs(
  changes: readonly EvalDatasetChange[],
  count: number,
  left: number,
  width: number,
): { x: number; from: number; to: number }[] {
  return changes.map((c) => ({
    x: (xAt(c.index - 1, count, left, width) + xAt(c.index, count, left, width)) / 2,
    from: c.from,
    to: c.to,
  }));
}

/** How many distinct dataset versions the runs in range span. */
export function datasetVersionCount(points: readonly EvalTrendPointDto[]): number {
  return new Set(points.map((p) => p.dataset_version)).size;
}
