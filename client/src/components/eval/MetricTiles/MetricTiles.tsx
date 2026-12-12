/* MetricTiles — recall, precision, citation accuracy, invalid citations and pass
   x/N of the latest counted run, each with its signed delta (arrow + text, not
   colour alone) against the counted run before it. A null metric reads "n/a". With
   `sparklines` (the dashboard) each of the three scores also gets a trend line once it
   has at least two points. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Sparkline } from "@devdigest/ui";
import type { EvalSuiteRun } from "@devdigest/shared";
import { deltaDirection, formatMetric, metricDeltas } from "../helpers";
import { s } from "./styles";

/** Score history per metric, oldest first (values in 0..1). */
export type TileSparklines = Partial<Record<"recall" | "precision" | "citation", number[]>>;

export function MetricTiles({
  latest,
  previous,
  sparklines,
}: {
  latest: EvalSuiteRun;
  previous: EvalSuiteRun | null;
  sparklines?: TileSparklines;
}) {
  const t = useTranslations("eval.evalsTab");
  const na = t("na");
  const deltas = metricDeltas(latest, previous);

  const deltaText = (value: number | null | undefined, unit: string): string => {
    if (deltas === null || value === null || value === undefined) return t("deltaNone");
    const dir = deltaDirection(value);
    if (dir === "same") return t("deltaSame");
    return t(dir === "up" ? "deltaUp" : "deltaDown", { value: Math.abs(value), unit });
  };
  const pts = t("deltaPoints");

  const tiles = [
    { key: "recall", label: t("metricRecall"), value: formatMetric(latest.recall, na), delta: deltaText(deltas?.recall, pts) },
    { key: "precision", label: t("metricPrecision"), value: formatMetric(latest.precision, na), delta: deltaText(deltas?.precision, pts) },
    { key: "citation", label: t("metricCitation"), value: formatMetric(latest.citation_accuracy, na), delta: deltaText(deltas?.citation, pts) },
    { key: "invalid", label: t("metricInvalid"), value: String(latest.invalid_citations), delta: deltaText(deltas?.invalid, "") },
    {
      key: "pass",
      label: t("metricPass"),
      value: t("passOf", { passed: latest.passed, scored: latest.scored }),
      delta: deltaText(deltas?.pass, pts),
    },
  ];

  return (
    <div style={s.grid} data-testid="metric-tiles">
      {tiles.map((tile) => {
        const spark = sparklines?.[tile.key as keyof TileSparklines];
        return (
          <div key={tile.key} style={s.tile} data-testid={`tile-${tile.key}`}>
            <div style={s.label}>{tile.label}</div>
            <div style={s.value}>{tile.value}</div>
            <div style={s.delta}>{tile.delta}</div>
            {spark && spark.length >= 2 && (
              <div style={s.spark} role="img" aria-label={t("sparkAria", { metric: tile.label })}>
                <Sparkline data={spark} w={120} />
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
