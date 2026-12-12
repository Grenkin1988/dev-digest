/* RunHistory — runs newest first with a checkbox each (Compare is enabled at
   exactly two) and a Results button. Cost is "—" when unknown, never "$0.00". */
"use client";

import React from "react";
import { useFormatter, useTranslations } from "next-intl";
import { Button } from "@devdigest/ui";
import type { EvalSuiteRun } from "@devdigest/shared";
import { formatUsd } from "@/lib/format-cost";
import { RUN_STATUS_KEY } from "../../constants";
import { canCompare, formatMetric } from "../../helpers";
import { s } from "./styles";

export function RunHistory({
  runs,
  selected,
  onToggle,
  onCompare,
  onResults,
}: {
  runs: EvalSuiteRun[];
  selected: string[];
  onToggle: (id: string) => void;
  onCompare: () => void;
  onResults: (id: string) => void;
}) {
  const t = useTranslations("eval.evalsTab");
  const format = useFormatter();
  const na = t("na");
  const head = [
    "colRanAt",
    "colAgentVersion",
    "colDatasetVersion",
    "colModel",
    "colRecall",
    "colPrecision",
    "colCitation",
    "colPass",
    "colCost",
    "colStatus",
  ] as const;

  return (
    <div>
      <div style={s.toolbar}>
        <Button kind="secondary" size="sm" disabled={!canCompare(selected)} onClick={onCompare}>
          {t("compare")}
        </Button>
        {!canCompare(selected) && <span style={s.hint}>{t("compareHint")}</span>}
      </div>
      <div style={s.scroll}>
        <table style={s.table}>
          <thead>
            <tr>
              <th style={s.th} />
              {head.map((k) => (
                <th key={k} style={s.th} scope="col">
                  {t(k)}
                </th>
              ))}
              <th style={s.th} />
            </tr>
          </thead>
          <tbody>
            {runs.map((r) => {
              const time = format.dateTime(new Date(r.ran_at), { dateStyle: "medium", timeStyle: "short" });
              return (
                <tr key={r.id} data-testid="eval-run-row">
                  <td style={s.td}>
                    <input
                      type="checkbox"
                      checked={selected.includes(r.id)}
                      aria-label={t("selectRun", { time })}
                      onChange={() => onToggle(r.id)}
                    />
                  </td>
                  <td style={s.td}>{time}</td>
                  <td style={s.td}>{r.agent_version}</td>
                  <td style={s.td}>{r.dataset_version}</td>
                  <td style={s.td} className="mono">
                    {r.model}
                  </td>
                  <td style={s.td}>{formatMetric(r.recall, na)}</td>
                  <td style={s.td}>{formatMetric(r.precision, na)}</td>
                  <td style={s.td}>{formatMetric(r.citation_accuracy, na)}</td>
                  <td style={s.td}>{t("passOf", { passed: r.passed, scored: r.scored })}</td>
                  <td style={s.td}>{formatUsd(r.cost_usd)}</td>
                  <td style={s.td}>{t(RUN_STATUS_KEY[r.status])}</td>
                  <td style={s.td}>
                    <Button kind="tertiary" size="sm" onClick={() => onResults(r.id)}>
                      {t("results")}
                    </Button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
