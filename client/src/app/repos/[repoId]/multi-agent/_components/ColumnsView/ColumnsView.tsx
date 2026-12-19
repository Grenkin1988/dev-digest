/* ColumnsView — one column per agent run: header (name, status, cost), compact
   finding rows, and "View trace". All text is rendered as escaped text; long
   names, titles and reasons are ellipsized with the full text in a title attribute. */
"use client";

import { useTranslations } from "next-intl";
import { Button, SeverityBadge, type Severity } from "@devdigest/ui";
import type { MultiRunColumn } from "@devdigest/shared";
import { formatUsd } from "@/lib/format-cost";
import { columnName, lineRange } from "../../helpers";
import { s } from "./styles";

export function ColumnsView({
  columns,
  onTrace,
}: {
  columns: readonly MultiRunColumn[];
  onTrace: (runId: string) => void;
}) {
  const t = useTranslations("multiAgent.column");
  return (
    <div style={s.grid}>
      {columns.map((c) => {
        const name = columnName(c, t("deletedAgent"));
        return (
          <div key={c.run_id} data-testid="column" style={s.column}>
            <div style={s.header}>
              <div style={s.nameRow}>
                <span data-testid="column-name" style={s.name} title={name}>
                  {name}
                </span>
                <span style={s.status(c.status)}>{t(`status.${c.status}`)}</span>
              </div>
              <span style={s.cost}>{formatUsd(c.cost_usd)}</span>
              {c.error && (
                <span style={s.reason} title={c.error}>
                  {t("reason", { message: c.error })}
                </span>
              )}
            </div>
            <div style={s.body}>
              {c.status === "running" && c.findings.length === 0 && <span style={s.muted}>{t("running")}</span>}
              {c.status === "done" && c.findings.length === 0 && <span style={s.muted}>{t("noFindings")}</span>}
              {c.findings.map((f) => (
                <div key={f.id} style={s.finding}>
                  <div style={s.findingHead}>
                    <SeverityBadge severity={f.severity as Severity} compact />
                    <span style={s.findingTitle} title={f.title}>
                      {f.title}
                    </span>
                  </div>
                  <span className="mono" style={s.findingLoc}>
                    {f.file}:{lineRange(f.start_line, f.end_line)}
                  </span>
                </div>
              ))}
            </div>
            <div style={s.footer}>
              <span style={s.count}>{t("findings", { count: c.findings.length })}</span>
              <Button kind="tertiary" size="sm" icon="Code" onClick={() => onTrace(c.run_id)}>
                {t("viewTrace")}
              </Button>
            </div>
          </div>
        );
      })}
    </div>
  );
}
