/* RunResults — the case results of one run; opening one shows expected vs actual. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Badge, Button, ErrorState, Skeleton } from "@devdigest/ui";
import { useEvalRun } from "@/lib/hooks/eval";
import { CaseResultView } from "./CaseResultView";
import { s } from "./styles";

export function RunResults({ runId, onClose }: { runId: string; onClose: () => void }) {
  const t = useTranslations("eval.evalsTab");
  const { data: run, isLoading, isError, refetch } = useEvalRun(runId);
  const [open, setOpen] = React.useState<number | null>(null);

  return (
    <section style={s.wrap} aria-label={t("resultsTitle")}>
      <div style={s.head}>
        <h3 style={s.h3}>{t("resultsTitle")}</h3>
        <Button kind="ghost" size="sm" onClick={onClose}>
          {t("resultsClose")}
        </Button>
      </div>
      {isLoading ? (
        <Skeleton height={80} />
      ) : isError || !run ? (
        <ErrorState title={t("runLoadError")} onRetry={() => refetch()} />
      ) : run.case_results.length === 0 ? (
        <div style={s.muted}>{t("noResults")}</div>
      ) : (
        run.case_results.map((r) => (
          <div key={r.position}>
            <div style={s.row}>
              <span style={s.name}>{r.case_name}</span>
              <Badge color={r.status === "passed" ? "var(--ok)" : "var(--crit)"}>
                {t(r.status === "passed" ? "passed" : r.status === "failed" ? "failed" : "statusError")}
              </Badge>
              <Button
                kind="tertiary"
                size="sm"
                aria-expanded={open === r.position}
                aria-label={t("viewResult", { name: r.case_name })}
                onClick={() => setOpen(open === r.position ? null : r.position)}
              >
                {t("results")}
              </Button>
            </div>
            {open === r.position && <CaseResultView result={r} />}
          </div>
        ))
      )}
    </section>
  );
}
