/* RunHistory — runs newest first, each with its scope ("single case" is marked) and a
   Results button. The agent variant adds a checkbox per run (Compare is enabled at exactly
   two) and the metric columns; the skill variant shows host and skill versions instead.
   Cost is "—" when unknown, never "$0.00". */
"use client";

import React from "react";
import { useFormatter, useTranslations } from "next-intl";
import { Button } from "@devdigest/ui";
import type { EvalSuiteRun } from "@devdigest/shared";
import { formatUsd } from "@/lib/format-cost";
import { RUN_STATUS_KEY } from "../constants";
import { canCompare, formatMetric, scopeLabelKey } from "../helpers";
import { s } from "./styles";

const AGENT_HEAD = [
  "colRanAt",
  "colScope",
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

const SKILL_HEAD = [
  "colRanAt",
  "colScope",
  "colHostVersion",
  "colSkillVersion",
  "colModel",
  "colPass",
  "colCost",
  "colStatus",
] as const;

type Column = (typeof AGENT_HEAD)[number] | (typeof SKILL_HEAD)[number];

export function RunHistory({
  runs,
  selected,
  onToggle,
  onCompare,
  onResults,
  variant = "agent",
}: {
  runs: EvalSuiteRun[];
  /** Run ids ticked for Compare (agent variant). */
  selected: string[];
  onToggle: (id: string) => void;
  onCompare: () => void;
  onResults: (id: string) => void;
  variant?: "agent" | "skill";
}) {
  const t = useTranslations("eval.evalsTab");
  const format = useFormatter();
  const na = t("na");
  const head: readonly Column[] = variant === "agent" ? AGENT_HEAD : SKILL_HEAD;

  const cell = (r: EvalSuiteRun, col: Column, time: string): React.ReactNode => {
    switch (col) {
      case "colRanAt":
        return time;
      case "colScope":
        return t(scopeLabelKey(r.scope));
      case "colAgentVersion":
      case "colHostVersion":
        return r.agent_version;
      case "colDatasetVersion":
        return r.dataset_version;
      case "colSkillVersion":
        return r.skill_versions[0]?.version ?? na;
      case "colRecall":
        return formatMetric(r.recall, na);
      case "colPrecision":
        return formatMetric(r.precision, na);
      case "colCitation":
        return formatMetric(r.citation_accuracy, na);
      case "colPass":
        return t("passOf", { passed: r.passed, scored: r.scored });
      case "colCost":
        return formatUsd(r.cost_usd);
      case "colStatus":
        return t(RUN_STATUS_KEY[r.status]);
      case "colModel":
        return r.model;
    }
  };

  return (
    <div>
      {variant === "agent" && (
        <div style={s.toolbar}>
          <Button kind="secondary" size="sm" disabled={!canCompare(selected)} onClick={onCompare}>
            {t("compare")}
          </Button>
          {!canCompare(selected) && <span style={s.hint}>{t("compareHint")}</span>}
        </div>
      )}
      <div style={s.scroll}>
        <table style={s.table}>
          <thead>
            <tr>
              {variant === "agent" && <th style={s.th} />}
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
                  {variant === "agent" && (
                    <td style={s.td}>
                      <input
                        type="checkbox"
                        checked={selected.includes(r.id)}
                        aria-label={t("selectRun", { time })}
                        onChange={() => onToggle(r.id)}
                      />
                    </td>
                  )}
                  {head.map((col) => (
                    <td key={col} style={s.td} className={col === "colModel" ? "mono" : undefined}>
                      {cell(r, col, time)}
                    </td>
                  ))}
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
