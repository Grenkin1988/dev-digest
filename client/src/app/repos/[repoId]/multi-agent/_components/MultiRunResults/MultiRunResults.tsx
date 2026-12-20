/* MultiRunResults — results of one multi-run (?run=<id>): header + meta line, a
   Columns / Tabs switch (URL-owned by the parent), the agent runs, the trace drawer
   and the "Where agents disagree" block. Refetches when a run's SSE stream ends. */
"use client";

import React from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { Button, ErrorState, Skeleton } from "@devdigest/ui";
import { EvalCaseActionProvider } from "@/components/finding-card";
import { EvalCaseModal } from "@/components/eval-case-modal";
import RunTraceDrawer from "@/components/run-trace-drawer";
import { useMultiRun } from "@/lib/hooks/multi-agent";
import { useRunEvents } from "@/lib/hooks/reviews";
import { notify } from "@/lib/toast";
import { formatDurationMs } from "@/lib/format-duration";
import { formatUsd } from "@/lib/format-cost";
import { columnName } from "../../helpers";
import { ColumnsView } from "../ColumnsView";
import { TabsView } from "../TabsView";
import { DisagreementBlock } from "../DisagreementBlock";
import { failureToastFor, runningRunIds, toFindingRecord } from "./helpers";
import { s } from "./styles";

export type ResultsView = "columns" | "tabs";

export function MultiRunResults({
  repoId,
  runId,
  view,
  onViewChange,
}: {
  repoId: string;
  runId: string;
  view: ResultsView;
  onViewChange: (view: ResultsView) => void;
}) {
  const t = useTranslations("multiAgent");
  const { data, isLoading, isError, refetch } = useMultiRun(runId);
  const [traceRunId, setTraceRunId] = React.useState<string | null>(null);
  const [evalFindingId, setEvalFindingId] = React.useState<string | null>(null);
  const prevRunning = React.useRef<string[] | null>(null);

  const runningIds = React.useMemo(() => runningRunIds(data?.columns ?? []), [data]);
  // Each running agent's existing SSE stream; when one ends, read the final state.
  useRunEvents(runningIds, {
    toastErrors: false,
    onRunEnd: () => {
      void refetch();
    },
  });

  // One toast per multi-run when the last running agent ends and one failed (AC-36).
  React.useEffect(() => {
    if (!data) return;
    const failed = failureToastFor(prevRunning.current, data.columns);
    prevRunning.current = runningRunIds(data.columns);
    if (failed) {
      notify.error(
        t("failureToast", {
          agent: columnName(failed, t("column.deletedAgent")),
          message: failed.error ?? t("column.status.failed"),
        }),
      );
    }
  }, [data, t]);

  if (isLoading) {
    return (
      <div style={s.skeletons} aria-label={t("results.loading")}>
        <Skeleton height={28} width={320} />
        <Skeleton height={220} />
      </div>
    );
  }
  if (isError || !data) {
    return (
      <>
        <ErrorState title={t("results.errorTitle")} body={t("results.errorBody")} onRetry={() => void refetch()} />
        <Link href={`/repos/${repoId}/multi-agent`} style={s.errorLink}>
          {t("results.configureRun")}
        </Link>
      </>
    );
  }

  const traceColumn = traceRunId ? data.columns.find((c) => c.run_id === traceRunId) : undefined;

  return (
    <EvalCaseActionProvider openEvalCase={(f) => setEvalFindingId(f.id)}>
      <div style={s.head}>
        <div>
          <h1 style={s.title}>{t("results.title")}</h1>
          <div style={s.metaRow}>
            <Link href={`/repos/${repoId}/pulls/${data.pr_number}`} style={s.prLink}>
              #{data.pr_number}
            </Link>
            <span>
              {t("results.meta", {
                count: data.agent_count,
                duration: formatDurationMs(data.total_duration_ms),
                cost: formatUsd(data.total_cost_usd),
              })}
            </span>
          </div>
        </div>
        <div style={s.actions}>
          <Link href={`/repos/${repoId}/multi-agent`} style={s.configureLink}>
            {t("results.configureRun")}
          </Link>
          <div style={s.switch} role="group" aria-label={t("results.view")}>
            <Button kind="tertiary" size="sm" active={view === "columns"} aria-pressed={view === "columns"} onClick={() => onViewChange("columns")}>
              {t("results.columns")}
            </Button>
            <Button kind="tertiary" size="sm" active={view === "tabs"} aria-pressed={view === "tabs"} onClick={() => onViewChange("tabs")}>
              {t("results.tabs")}
            </Button>
          </div>
        </div>
      </div>

      {view === "tabs" ? (
        <TabsView columns={data.columns} prId={data.pr_id} onTrace={setTraceRunId} />
      ) : (
        <ColumnsView columns={data.columns} onTrace={setTraceRunId} />
      )}

      <DisagreementBlock columns={data.columns} groups={data.groups} />

      {traceColumn && (
        <RunTraceDrawer
          runId={traceColumn.run_id}
          agentName={traceColumn.agent_id === null ? null : traceColumn.agent_name}
          prNumber={data.pr_number}
          findings={traceColumn.findings.map(toFindingRecord)}
          running={traceColumn.status === "running"}
          toastErrors={false}
          onClose={() => setTraceRunId(null)}
        />
      )}
      {evalFindingId && (
        <EvalCaseModal source={{ kind: "finding", findingId: evalFindingId }} onClose={() => setEvalFindingId(null)} />
      )}
    </EvalCaseActionProvider>
  );
}
