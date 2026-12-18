/* CaseList — the agent's cases: name, result line, severity·category badge of the
   first expectation item (or "empty []"), last status, edit and delete. Case
   names come from users and diffs: they render as plain text. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Badge, Button, IconBtn } from "@devdigest/ui";
import type { EvalCaseListItem } from "@devdigest/shared";
import { firstItemBadge, lastStatusLabel, resultLine, type LastStatus } from "../helpers";
import { s } from "./styles";

const STATUS_STYLE: Record<LastStatus, { color: string; bg: string }> = {
  passed: { color: "var(--ok)", bg: "var(--bg-hover)" },
  failed: { color: "var(--crit)", bg: "var(--crit-bg)" },
  error: { color: "var(--crit)", bg: "var(--crit-bg)" },
  never_run: { color: "var(--text-muted)", bg: "var(--bg-hover)" },
};
const STATUS_KEY: Record<LastStatus, string> = {
  passed: "passed",
  failed: "failed",
  error: "statusError",
  never_run: "neverRun",
};

export function CaseList({
  cases,
  onRun,
  runDisabled,
  onEdit,
  onDelete,
}: {
  cases: EvalCaseListItem[];
  /** Starts a single-case run of the case. */
  onRun: (c: EvalCaseListItem) => void;
  /** True while a run is active, or for a skill without a host agent. */
  runDisabled: boolean;
  onEdit: (c: EvalCaseListItem) => void;
  onDelete: (c: EvalCaseListItem) => void;
}) {
  const t = useTranslations("eval.evalsTab");
  return (
    <div>
      {cases.map((c) => {
        const line = resultLine(c);
        const badge = firstItemBadge(c.expected_output);
        const status = lastStatusLabel(c);
        return (
          <div key={c.id} style={s.row} data-testid="eval-case-row">
            <div style={s.main}>
              <div style={s.name}>{c.name}</div>
              {line && <div style={s.line}>{t("resultLine", { expected: line.expected, got: line.got })}</div>}
            </div>
            <Badge mono>{badge ?? t("emptyBadge")}</Badge>
            <Badge color={STATUS_STYLE[status].color} bg={STATUS_STYLE[status].bg}>
              {t(STATUS_KEY[status])}
            </Badge>
            <span style={s.actions}>
              <Button kind="tertiary" size="sm" icon="Play" aria-label={t("runCaseAria", { name: c.name })} title={t("runCaseAria", { name: c.name })} disabled={runDisabled} onClick={() => onRun(c)} />
              <IconBtn icon="Edit" size={28} label={t("editCase", { name: c.name })} onClick={() => onEdit(c)} />
              <IconBtn icon="Trash" size={28} danger label={t("deleteCase", { name: c.name })} onClick={() => onDelete(c)} />
            </span>
          </div>
        );
      })}
    </div>
  );
}
