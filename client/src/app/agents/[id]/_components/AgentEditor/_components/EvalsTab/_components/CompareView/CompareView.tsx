/* CompareView — two runs side by side: metrics and cost with deltas, versions,
   models, a warning when the case sets differ (AC-31) and the system-prompt diff
   between the two snapshots (loaded from the two run details). Prompts are
   untrusted text and render as plain lines. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Button, ErrorState, Skeleton } from "@devdigest/ui";
import type { EvalSuiteRun } from "@devdigest/shared";
import { useEvalRun } from "@/lib/hooks/eval";
import { formatUsd } from "@/lib/format-cost";
import { isSameText, lineDiff } from "@/lib/line-diff";
import { costDelta, datasetsDiffer, deltaDirection, formatMetric, metricDeltas, orderPair } from "../../helpers";
import { s } from "./styles";

export function CompareView({ a, b, onClose }: { a: EvalSuiteRun; b: EvalSuiteRun; onClose: () => void }) {
  const t = useTranslations("eval.evalsTab");
  const [older, newer] = orderPair(a, b);
  const na = t("na");
  const deltas = metricDeltas(newer, older);
  const pts = t("deltaPoints");

  const signed = (value: number | null | undefined, unit: string): string => {
    if (value === null || value === undefined) return na;
    const dir = deltaDirection(value);
    if (dir === "same") return t("deltaSame");
    return t(dir === "up" ? "deltaUp" : "deltaDown", { value: Math.abs(value), unit });
  };
  const cost = costDelta(older.cost_usd, newer.cost_usd);
  const costChange =
    cost === null ? na : cost === 0 ? t("deltaSame") : t(cost > 0 ? "deltaUp" : "deltaDown", { value: formatUsd(Math.abs(cost)), unit: "" });

  const rows = [
    { key: "recall", label: t("metricRecall"), a: formatMetric(older.recall, na), b: formatMetric(newer.recall, na), d: signed(deltas?.recall, pts) },
    { key: "precision", label: t("metricPrecision"), a: formatMetric(older.precision, na), b: formatMetric(newer.precision, na), d: signed(deltas?.precision, pts) },
    { key: "citation", label: t("metricCitation"), a: formatMetric(older.citation_accuracy, na), b: formatMetric(newer.citation_accuracy, na), d: signed(deltas?.citation, pts) },
    { key: "invalid", label: t("metricInvalid"), a: String(older.invalid_citations), b: String(newer.invalid_citations), d: signed(deltas?.invalid, "") },
    {
      key: "pass",
      label: t("metricPass"),
      a: t("passOf", { passed: older.passed, scored: older.scored }),
      b: t("passOf", { passed: newer.passed, scored: newer.scored }),
      d: signed(deltas?.pass, pts),
    },
    { key: "cost", label: t("costLabel"), a: formatUsd(older.cost_usd), b: formatUsd(newer.cost_usd), d: costChange },
  ];

  return (
    <section style={s.wrap} aria-label={t("compareTitle")}>
      <div style={s.head}>
        <h3 style={s.h3}>{t("compareTitle")}</h3>
        <Button kind="ghost" size="sm" onClick={onClose}>
          {t("compareClose")}
        </Button>
      </div>

      {datasetsDiffer(older, newer) && (
        <div role="alert" style={s.warn}>
          {t("datasetWarning", { a: older.dataset_version, b: newer.dataset_version })}
        </div>
      )}

      <table style={s.table}>
        <thead>
          <tr>
            <th style={s.th} scope="col">
              {t("colMetric")}
            </th>
            <th style={s.th} scope="col">
              {t("compareOlder")}
            </th>
            <th style={s.th} scope="col">
              {t("compareNewer")}
            </th>
            <th style={s.th} scope="col">
              {t("colDelta")}
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.key}>
              <th style={s.td} scope="row">
                {r.label}
              </th>
              <td style={s.td}>{r.a}</td>
              <td style={s.td}>{r.b}</td>
              <td style={s.td}>{r.d}</td>
            </tr>
          ))}
          <tr>
            <th style={s.td} scope="row">
              {t("versionsHeading")}
            </th>
            <td style={s.td}>
              {t("agentVersionValue", { version: older.agent_version })} · {t("datasetVersionValue", { version: older.dataset_version })}
            </td>
            <td style={s.td}>
              {t("agentVersionValue", { version: newer.agent_version })} · {t("datasetVersionValue", { version: newer.dataset_version })}
            </td>
            <td style={s.td} />
          </tr>
          <tr>
            <th style={s.td} scope="row">
              {t("colModel")}
            </th>
            <td style={s.td} className="mono">
              {older.model}
            </td>
            <td style={s.td} className="mono">
              {newer.model}
            </td>
            <td style={s.td} />
          </tr>
        </tbody>
      </table>

      <h4 style={s.h4}>{t("promptDiffHeading")}</h4>
      <PromptDiff olderId={older.id} newerId={newer.id} />
    </section>
  );
}

function PromptDiff({ olderId, newerId }: { olderId: string; newerId: string }) {
  const t = useTranslations("eval.evalsTab");
  const oldRun = useEvalRun(olderId);
  const newRun = useEvalRun(newerId);
  const before = oldRun.data?.system_prompt;
  const after = newRun.data?.system_prompt;
  const diff = React.useMemo(
    () => (before !== undefined && after !== undefined ? lineDiff(before, after) : null),
    [before, after],
  );

  if (oldRun.isError || newRun.isError) {
    return (
      <ErrorState
        title={t("runLoadError")}
        onRetry={() => {
          void oldRun.refetch();
          void newRun.refetch();
        }}
      />
    );
  }
  if (!diff) return <Skeleton height={80} />;
  if (isSameText(diff)) return <div style={s.muted}>{t("promptSame")}</div>;
  return (
    <pre style={s.pre} data-testid="prompt-diff">
      {diff.map((l, i) => (
        <div key={i} style={s.line(l.kind)}>
          <span style={s.sign} aria-hidden>
            {l.kind === "add" ? "+" : l.kind === "del" ? "−" : " "}
          </span>
          {l.text}
        </div>
      ))}
    </pre>
  );
}
