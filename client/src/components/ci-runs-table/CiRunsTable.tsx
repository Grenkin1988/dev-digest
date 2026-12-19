/* CiRunsTable — CI runs from props only (shared by /ci-runs and the agent CI tab). Agent name,
   repo and run url come from untrusted artifacts: plain text nodes, and the run url is linked
   only when it is an https://github.com/ url. */
"use client";

import React from "react";
import { useTimeZone, useTranslations } from "next-intl";
import { Badge } from "@devdigest/ui";
import type { CiRun, Verdict } from "@devdigest/shared";
import { NO_DATA, formatUsd } from "@/lib/format-cost";
import { formatDuration, formatRunTime, isGithubUrl } from "./helpers";
import { s } from "./styles";

const COLUMNS = ["timestamp", "pullRequest", "repo", "agent", "verdict", "findings", "cost", "duration", "run"] as const;

const VERDICT_COLOR: Record<Verdict, string> = {
  approve: "var(--ok)",
  comment: "var(--text-secondary)",
  request_changes: "var(--danger)",
};

export function CiRunsTable({ runs }: { runs: CiRun[] }) {
  const t = useTranslations("ci.runs");
  const timeZone = useTimeZone();
  return (
    <div style={s.card}>
      <table style={s.table}>
        <thead>
          <tr>
            {COLUMNS.map((c) => (
              <th key={c} scope="col" style={s.th}>
                {t(`table.${c}`)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {runs.map((r) => (
            <tr key={r.id}>
              <td style={s.td} className="mono" data-col="time">
                {formatRunTime(r.ran_at, timeZone)}
              </td>
              <td style={s.td} data-col="pr">
                {r.pr_number != null ? `#${r.pr_number}` : NO_DATA}
              </td>
              <td style={s.td} className="mono" data-col="repo">
                {r.repo ?? NO_DATA}
              </td>
              <td style={s.td} data-col="agent">
                {r.agent_id === null ? <span style={s.muted}>{t("table.deletedAgent")}</span> : (r.agent ?? NO_DATA)}
              </td>
              <td style={s.td} data-col="verdict">
                {r.verdict ? (
                  <Badge color={VERDICT_COLOR[r.verdict]}>{t(`verdict.${r.verdict}`)}</Badge>
                ) : (
                  NO_DATA
                )}
              </td>
              <td style={s.td} className="tnum" data-col="findings">
                {r.findings_count ?? NO_DATA}
              </td>
              <td style={s.td} className="tnum" data-col="cost">
                {formatUsd(r.cost_usd)}
              </td>
              <td style={s.td} className="tnum" data-col="duration">
                {formatDuration(r.duration_s)}
              </td>
              <td style={s.td} data-col="run">
                {isGithubUrl(r.github_url) ? (
                  <a href={r.github_url} target="_blank" rel="noopener noreferrer" style={s.link}>
                    {t("view")}
                  </a>
                ) : (
                  <span style={s.muted}>{NO_DATA}</span>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
