/* Evals tab of the agent editor: run button with live progress, metric tiles of
   the latest counted run, the case list (edit opens the case modal, delete asks
   first), the run history and the compare / results panels. Server state comes
   only from the eval hooks; the display rules live in helpers.ts. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Button, EmptyState, ErrorState, Skeleton } from "@devdigest/ui";
import type { Agent, EvalCaseListItem, EvalSuiteRun } from "@devdigest/shared";
import { useConfirm } from "@/components/confirm-dialog";
import { EvalCaseModal } from "@/components/eval-case-modal";
import { useDeleteEvalCase, useEvalCases, useEvalRuns, useStartEvalRun } from "@/lib/hooks/eval";
import { notify } from "@/lib/toast";
import { CaseList } from "./_components/CaseList";
import { CompareView } from "./_components/CompareView";
import { MetricTiles } from "./_components/MetricTiles";
import { RunHistory } from "./_components/RunHistory";
import { RunResults } from "./_components/RunResults";
import { FINISH_TOAST } from "./constants";
import { activeRun, canCompare, finishedRuns, latestCountedRuns, toggleSelected } from "./helpers";
import { s } from "./styles";

type Panel = { kind: "compare" } | { kind: "results"; runId: string } | null;

export function EvalsTab({ agent }: { agent: Agent }) {
  const t = useTranslations("eval.evalsTab");
  const runsQ = useEvalRuns(agent.id);
  const casesQ = useEvalCases(agent.id);
  const start = useStartEvalRun();
  const del = useDeleteEvalCase();
  const { confirm, dialog } = useConfirm();
  const [selected, setSelected] = React.useState<string[]>([]);
  const [panel, setPanel] = React.useState<Panel>(null);
  const [editing, setEditing] = React.useState<EvalCaseListItem | null>(null);

  // Toast when a run leaves an active state (syncs to the toast system, nothing else).
  const prevRuns = React.useRef<EvalSuiteRun[] | undefined>(undefined);
  React.useEffect(() => {
    for (const run of finishedRuns(prevRuns.current, runsQ.data)) {
      if (run.status === "done" || run.status === "partial" || run.status === "failed") {
        const { key, kind } = FINISH_TOAST[run.status];
        notify.toast(t(key), kind);
      }
    }
    prevRuns.current = runsQ.data;
  }, [runsQ.data, t]);

  const runs = runsQ.data ?? [];
  const active = activeRun(runs);
  const { latest, previous } = latestCountedRuns(runs);
  const byId = (id: string) => runs.find((r) => r.id === id);
  const [cmpA, cmpB] = canCompare(selected) ? [byId(selected[0]!), byId(selected[1]!)] : [undefined, undefined];

  const onDelete = async (c: EvalCaseListItem) => {
    const ok = await confirm({ title: t("deleteTitle", { name: c.name }), body: t("deleteBody") });
    if (!ok) return;
    del.mutate({ id: c.id, agentId: agent.id }, { onSuccess: () => notify.success(t("caseDeleted")) });
  };

  return (
    <div style={s.wrap}>
      <div style={s.header}>
        <h2 style={s.h2}>{t("title")}</h2>
        <Button
          kind="primary"
          icon="Play"
          loading={start.isPending}
          disabled={active !== null || (casesQ.data?.length ?? 0) === 0}
          onClick={() => start.mutate(agent.id)}
        >
          {start.isPending ? t("starting") : t("runEval")}
        </Button>
        <span style={s.progress} role="status" aria-live="polite">
          {active &&
            (active.status === "queued"
              ? t("queued")
              : t("progress", { done: active.progress.done, total: active.progress.total }))}
        </span>
      </div>

      <section style={s.section} aria-label={t("metricsTitle")}>
        {runsQ.isLoading ? (
          <Skeleton height={90} />
        ) : runsQ.isError ? (
          <ErrorState title={t("runsError")} onRetry={() => runsQ.refetch()} />
        ) : latest ? (
          <MetricTiles latest={latest} previous={previous} />
        ) : (
          <div style={s.muted}>{t("noCounted")}</div>
        )}
      </section>

      <section style={s.section}>
        <h3 style={s.h3}>{t("casesHeading")}</h3>
        {casesQ.isLoading ? (
          <Skeleton height={120} />
        ) : casesQ.isError ? (
          <ErrorState title={t("casesError")} onRetry={() => casesQ.refetch()} />
        ) : (casesQ.data ?? []).length === 0 ? (
          <EmptyState icon="FlaskConical" title={t("emptyCasesTitle")} body={t("emptyCases")} />
        ) : (
          <CaseList cases={casesQ.data ?? []} onEdit={setEditing} onDelete={onDelete} />
        )}
      </section>

      <section style={s.section}>
        <h3 style={s.h3}>{t("historyHeading")}</h3>
        {runsQ.isLoading ? (
          <Skeleton height={80} />
        ) : runsQ.isError ? null : runs.length === 0 ? (
          <div style={s.muted}>{t("historyEmpty")}</div>
        ) : (
          <RunHistory
            runs={runs}
            selected={selected}
            onToggle={(id) => setSelected((sel) => toggleSelected(sel, id))}
            onCompare={() => setPanel({ kind: "compare" })}
            onResults={(runId) => setPanel({ kind: "results", runId })}
          />
        )}
      </section>

      {panel?.kind === "compare" && cmpA && cmpB && (
        <CompareView a={cmpA} b={cmpB} onClose={() => setPanel(null)} />
      )}
      {panel?.kind === "results" && <RunResults runId={panel.runId} onClose={() => setPanel(null)} />}

      {editing && (
        <EvalCaseModal
          source={{ kind: "case", agentId: agent.id, caseData: editing }}
          onClose={() => setEditing(null)}
        />
      )}
      {dialog}
    </div>
  );
}
