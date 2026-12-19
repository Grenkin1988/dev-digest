/* DisagreementBlock — "Where agents disagree": one row per location group with
   each agent's verdict. Hidden for fewer than 2 runs. Grouping is computed by the
   server; this block only filters and renders. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Toggle } from "@devdigest/ui";
import type { MultiRunColumn, MultiRunGroup } from "@devdigest/shared";
import { columnName, lineRange } from "../../helpers";
import { isSeverityVerdict, verdictLabelKey, visibleGroups } from "./helpers";
import { s } from "./styles";

export function DisagreementBlock({
  columns,
  groups,
}: {
  columns: readonly MultiRunColumn[];
  groups: readonly MultiRunGroup[];
}) {
  const t = useTranslations("multiAgent");
  const [onlyConflicts, setOnlyConflicts] = React.useState(false);
  if (columns.length < 2) return null;

  const names = new Map(columns.map((c) => [c.run_id, columnName(c, t("column.deletedAgent"))]));
  const shown = visibleGroups(groups, onlyConflicts);

  return (
    <section style={s.root}>
      <div style={s.head}>
        <h2 style={s.title}>{t("disagree.title")}</h2>
        <label style={s.toggle}>
          <span>{t("disagree.onlyConflicts")}</span>
          <Toggle on={onlyConflicts} onChange={setOnlyConflicts} />
        </label>
      </div>
      {shown.length === 0 ? (
        <div style={s.empty}>{t("disagree.empty")}</div>
      ) : (
        <ul style={s.list}>
          {shown.map((g) => (
            <li key={`${g.file}:${g.start_line}-${g.end_line}`} style={s.row}>
              <div style={s.rowHead}>
                <span className="mono" style={s.location} title={g.file}>
                  {g.file}:{g.start_line}-{g.end_line}
                </span>
                {g.is_conflict && <span style={s.conflict}>{t("disagree.conflict")}</span>}
              </div>
              <div style={s.verdicts}>
                {g.verdicts.map((v) => {
                  const label = t(`disagree.verdict.${verdictLabelKey(v.verdict)}`);
                  const name = names.get(v.run_id) ?? t("column.deletedAgent");
                  return (
                    <span key={v.run_id} style={s.verdict}>
                      <span style={s.agent} title={name}>
                        {name}
                      </span>
                      <span style={s.sev(v.verdict)}>
                        {isSeverityVerdict(v.verdict) && v.count > 1
                          ? `${label} ${t("disagree.verdict.count", { count: v.count })}`
                          : label}
                      </span>
                    </span>
                  );
                })}
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
