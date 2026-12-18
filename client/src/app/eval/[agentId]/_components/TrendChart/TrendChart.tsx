/* TrendChart — recall, precision and citation accuracy over the counted runs of the range,
   on one 0..100% axis. Each run is one focusable point (a hit band with `role="img"` and an
   `aria-label`); hovering or focusing it opens a tooltip with ran-at, agent version, dataset
   version and the three scores, and blur, mouse-leave or Escape closes it. The three series
   differ by marker shape and line dash, not colour alone, and there is a legend. A dataset
   version change is a dashed vertical line with a text label, and a warning appears when the
   range spans more than one dataset version. */
"use client";

import React from "react";
import { useFormatter, useTranslations } from "next-intl";
import type { EvalDatasetChange, EvalTrendPointDto } from "@devdigest/shared";
import { formatMetric } from "@/components/eval";
import { CHART, GRID_LEVELS, MIN_HIT_WIDTH, SERIES, type SeriesStyle } from "./constants";
import { changeXs, datasetVersionCount, linePath, seriesCoords, xAt, yAt, type Plot } from "./helpers";
import { s } from "./styles";

const PLOT: Plot = {
  left: CHART.left,
  width: CHART.width - CHART.left - CHART.right,
  top: CHART.top,
  height: CHART.height - CHART.top - CHART.bottom,
};
const MARKER_R = 4;

export function TrendChart({
  points,
  datasetChanges,
}: {
  points: EvalTrendPointDto[];
  datasetChanges: EvalDatasetChange[];
}) {
  const t = useTranslations("eval.dashboard");
  const tm = useTranslations("eval.overview");
  const format = useFormatter();
  const [active, setActive] = React.useState<number | null>(null);

  if (points.length === 0) return <div style={s.muted}>{t("trendEmpty")}</div>;

  const na = tm("na");
  const labelOf = (p: EvalTrendPointDto): string =>
    t("pointLabel", {
      time: format.dateTime(new Date(p.ran_at), { dateStyle: "medium", timeStyle: "short" }),
      agent: p.agent_version,
      dataset: p.dataset_version,
      recall: formatMetric(p.recall, na),
      precision: formatMetric(p.precision, na),
      citation: formatMetric(p.citation_accuracy, na),
    });
  const versions = datasetVersionCount(points);
  const changes = changeXs(datasetChanges, points.length, PLOT.left, PLOT.width);
  const hitWidth = Math.min(48, Math.max(MIN_HIT_WIDTH, PLOT.width / points.length));
  const activePoint = active === null ? null : (points[active] ?? null);

  return (
    <div style={s.wrap}>
      <ul style={s.legend} aria-label={t("legendHeading")}>
        {SERIES.map((series) => (
          <li key={series.metric} style={s.legendItem}>
            <svg width={28} height={12} aria-hidden>
              <line x1={0} x2={28} y1={6} y2={6} stroke={series.color} strokeWidth={2} strokeDasharray={series.dash} />
              <Marker shape={series.shape} x={14} y={6} color={series.color} />
            </svg>
            {t(`legend.${series.legendKey}`)}
          </li>
        ))}
      </ul>

      {versions > 1 && (
        <div role="alert" style={s.warn}>
          {t("datasetWarning", { count: versions })}
        </div>
      )}

      <div style={s.box}>
        <svg viewBox={`0 0 ${CHART.width} ${CHART.height}`} style={s.svg} role="group" aria-label={t("trendAria")}>
          {GRID_LEVELS.map((level) => {
            const y = yAt(level, PLOT.top, PLOT.height);
            return (
              <g key={level} aria-hidden>
                <line x1={PLOT.left} x2={PLOT.left + PLOT.width} y1={y} y2={y} stroke="var(--border)" strokeWidth={1} />
                <text x={PLOT.left - 8} y={y + 4} textAnchor="end" fontSize={11} fill="var(--text-muted)">
                  {Math.round(level * 100)}%
                </text>
              </g>
            );
          })}

          {changes.map((c) => (
            <g key={`${c.from}-${c.to}-${c.x}`}>
              <line
                x1={c.x}
                x2={c.x}
                y1={PLOT.top}
                y2={PLOT.top + PLOT.height}
                stroke="var(--text-secondary)"
                strokeWidth={1.5}
                strokeDasharray="4 3"
              />
              <text x={c.x + 4} y={PLOT.top + 12} fontSize={11} fill="var(--text-secondary)">
                {t("datasetChange", { from: c.from, to: c.to })}
              </text>
            </g>
          ))}

          {SERIES.map((series) => {
            const coords = seriesCoords(points, series.metric, PLOT);
            return (
              <g key={series.metric} aria-hidden>
                <path d={linePath(coords)} fill="none" stroke={series.color} strokeWidth={2} strokeDasharray={series.dash} />
                {coords.map((c) => (
                  <Marker key={c.index} shape={series.shape} x={c.x} y={c.y} color={series.color} />
                ))}
              </g>
            );
          })}

          {[0, points.length - 1].map((i) => (
            <text
              key={i}
              x={xAt(i, points.length, PLOT.left, PLOT.width)}
              y={CHART.height - 12}
              textAnchor={i === 0 && points.length > 1 ? "start" : "middle"}
              fontSize={11}
              fill="var(--text-muted)"
              aria-hidden
            >
              {format.dateTime(new Date(points[i]!.ran_at), { dateStyle: "medium" })}
            </text>
          ))}

          {points.map((p, i) => (
            <rect
              key={p.run_id}
              x={xAt(i, points.length, PLOT.left, PLOT.width) - hitWidth / 2}
              y={PLOT.top}
              width={hitWidth}
              height={PLOT.height}
              fill="transparent"
              stroke={active === i ? "var(--accent)" : "none"}
              strokeWidth={1}
              tabIndex={0}
              role="img"
              aria-label={labelOf(p)}
              onMouseEnter={() => setActive(i)}
              onMouseLeave={() => setActive(null)}
              onFocus={() => setActive(i)}
              onBlur={() => setActive(null)}
              onKeyDown={(e) => e.key === "Escape" && setActive(null)}
            />
          ))}
        </svg>
        {activePoint && active !== null && (
          <div
            role="tooltip"
            style={{ ...s.tooltip((xAt(active, points.length, PLOT.left, PLOT.width) / CHART.width) * 100) }}
          >
            {labelOf(activePoint)}
          </div>
        )}
      </div>
    </div>
  );
}

/** One series marker: circle, square or triangle (shape identifies the series). */
function Marker({ shape, x, y, color }: { shape: SeriesStyle["shape"]; x: number; y: number; color: string }) {
  const common = { fill: color, stroke: "var(--bg-elevated)", strokeWidth: 2 } as const;
  if (shape === "circle") return <circle cx={x} cy={y} r={MARKER_R} {...common} />;
  if (shape === "square") return <rect x={x - MARKER_R} y={y - MARKER_R} width={MARKER_R * 2} height={MARKER_R * 2} {...common} />;
  const r = MARKER_R + 1;
  return <polygon points={`${x},${y - r} ${x + r},${y + r - 1} ${x - r},${y + r - 1}`} {...common} />;
}
