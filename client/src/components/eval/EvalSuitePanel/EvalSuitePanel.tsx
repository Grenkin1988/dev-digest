/* EvalSuitePanel — the Evals UI of one owner (an agent or a skill): run button with live
   progress and "Pass x/N", metric tiles of the latest counted run, the case list (run one
   case, edit opens the case modal, delete asks first), "New eval case", the run history and
   the compare / results panels. Tiles and Compare render only when `features` allows them
   (a skill has neither). Server state comes only from the eval hooks; the display rules
   live in ../helpers.ts. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Button, EmptyState, ErrorState, Skeleton } from "@devdigest/ui";
import type { Agent, EvalCaseListItem, EvalSuiteRun } from "@devdigest/shared";
import { useConfirm } from "@/components/confirm-dialog";
import { EvalCaseModal, type EvalCaseModalSource } from "@/components/eval-case-modal";
import {
  isActiveRunConflict,
  useDeleteEvalCase,
  useEvalCases,
  useEvalRuns,
  useStartEvalRun,
  type EvalOwner,
  type StartEvalRunInput,
} from "@/lib/hooks/eval";
import { notify } from "@/lib/toast";
import { CaseList } from "../CaseList";
import { CompareView } from "../CompareView";
import { FINISH_TOAST } from "../constants";
import { activeRun, canCompare, finishedRuns, latestCountedRuns, passCount, toggleSelected } from "../helpers";
import { MetricTiles } from "../MetricTiles";
import { RunHistory } from "../RunHistory";
import { RunResults } from "../RunResults";
import { s } from "./styles";

type Panel = { kind: "compare" } | { kind: "results"; runId: string } | null;
type Editing = { kind: "new" } | { kind: "case"; item: EvalCaseListItem } | null;

export interface EvalSuiteFeatures {
  /** Metric tiles of the latest counted run. */
  metrics: boolean;
  /** Pick two runs and compare them. */
  compare: boolean;
}

export function EvalSuitePanel({
  owner,
  features,
  hostAgentId,
  promote,
}: {
  owner: EvalOwner;
  features: EvalSuiteFeatures;
  /** A skill's chosen host agent; a skill run cannot start without one (AC-59). */
  hostAgentId?: string | undefined;
  /** Agent-owned compare only: lets Compare promote a stored version. */
  promote?: { agent: Agent };
}) {
  const t = useTranslations("eval.evalsTab");
  const runsQ = useEvalRuns(owner);
  const casesQ = useEvalCases(owner);
  const start = useStartEvalRun();
  const del = useDeleteEvalCase();
  const { confirm, dialog } = useConfirm();
  const [selected, setSelected] = React.useState<string[]>([]);
  const [panel, setPanel] = React.useState<Panel>(null);
  const [editing, setEditing] = React.useState<Editing>(null);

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
  const cases = casesQ.data ?? [];
  const active = activeRun(runs);
  const { latest, previous } = latestCountedRuns(runs);
  const pass = passCount(runs);
  const needsHost = owner.kind === "skill" && !hostAgentId;
  const byId = (id: string) => runs.find((r) => r.id === id);
  const [cmpA, cmpB] = canCompare(selected) ? [byId(selected[0]!), byId(selected[1]!)] : [undefined, undefined];

  const onStartError = (err: unknown) => {
    // 409: the owner already has an active run; any other failure shows its message.
    if (isActiveRunConflict(err)) notify.toast(t("runInProgress"), "info");
    else notify.error(err instanceof Error ? err.message : t("startFailed"));
  };
  const runInput = (caseId?: string): StartEvalRunInput => ({
    owner,
    ...(caseId ? { caseId } : {}),
    ...(hostAgentId ? { hostAgentId } : {}),
  });

  const onDelete = async (c: EvalCaseListItem) => {
    const ok = await confirm({ title: t("deleteTitle", { name: c.name }), body: t("deleteBody") });
    if (!ok) return;
    del.mutate({ id: c.id, owner }, { onSuccess: () => notify.success(t("caseDeleted")) });
  };

  const modalSource = (e: NonNullable<Editing>): EvalCaseModalSource =>
    e.kind === "new"
      ? { kind: "new", owner, hostAgentId }
      : { kind: "case", owner, caseData: e.item, hostAgentId };

  return (
    <div style={s.wrap}>
      <div style={s.header}>
        <h2 style={s.h2}>{t("title")}</h2>
        <Button
          kind="primary"
          icon="Play"
          loading={start.isPending}
          disabled={active !== null || cases.length === 0 || needsHost}
          onClick={() => start.mutate(runInput(), { onError: onStartError })}
        >
          {start.isPending ? t("starting") : owner.kind === "skill" ? t("runAllEvals") : t("runEval")}
        </Button>
        <Button kind="secondary" icon="Plus" onClick={() => setEditing({ kind: "new" })}>
          {t("newCaseButton")}
        </Button>
        {pass && <span style={s.progress}>{t("passSummary", { passed: pass.passed, total: pass.scored })}</span>}
        {needsHost && <span style={s.progress}>{t("pickHost")}</span>}
        <span style={s.progress} role="status" aria-live="polite">
          {active &&
            (active.status === "queued"
              ? t("queued")
              : t("progress", { done: active.progress.done, total: active.progress.total }))}
        </span>
      </div>

      {features.metrics && (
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
      )}

      <section style={s.section}>
        <h3 style={s.h3}>{t("casesHeading")}</h3>
        {casesQ.isLoading ? (
          <Skeleton height={120} />
        ) : casesQ.isError ? (
          <ErrorState title={t("casesError")} onRetry={() => casesQ.refetch()} />
        ) : cases.length === 0 ? (
          <EmptyState icon="FlaskConical" title={t("emptyCasesTitle")} body={t("emptyCases")} />
        ) : (
          <CaseList
            cases={cases}
            runDisabled={active !== null || start.isPending || needsHost}
            onRun={(c) => start.mutate(runInput(c.id), { onError: onStartError })}
            onEdit={(c) => setEditing({ kind: "case", item: c })}
            onDelete={onDelete}
          />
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
            variant={features.compare ? "agent" : "skill"}
            selected={selected}
            onToggle={(id) => setSelected((sel) => toggleSelected(sel, id))}
            onCompare={() => setPanel({ kind: "compare" })}
            onResults={(runId) => setPanel({ kind: "results", runId })}
          />
        )}
      </section>

      {features.compare && panel?.kind === "compare" && cmpA && cmpB && (
        <CompareView a={cmpA} b={cmpB} onClose={() => setPanel(null)} {...(promote ? { promote } : {})} />
      )}
      {panel?.kind === "results" && <RunResults runId={panel.runId} onClose={() => setPanel(null)} />}

      {editing && <EvalCaseModal source={modalSource(editing)} onClose={() => setEditing(null)} />}
      {dialog}
    </div>
  );
}
