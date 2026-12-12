/* AgentDashboardView — /eval/[agentId]: agent selector, 7/30/90-day range (kept in the URL),
   drop-alert banners, metric tiles with sparklines, the trend chart, and the runs table with
   Compare (and Promote) built from the shared eval pieces. Counted runs only feed the tiles,
   trend and alerts (the server decides); the runs table lists every run, single-case marked.
   An agent that cannot be loaded (404) shows the error state. */
"use client";

import React from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { EmptyState, ErrorState, Skeleton } from "@devdigest/ui";
import type { EvalAgentDashboard } from "@devdigest/shared";
import { AppShell } from "@/components/app-shell";
import { CompareView, MetricTiles, RunHistory, RunResults, canCompare, toggleSelected } from "@/components/eval";
import { ApiError } from "@/lib/api";
import { useAgent, useAgents } from "@/lib/hooks/agents";
import { useEvalDashboard, useEvalRuns } from "@/lib/hooks/eval";
import { TrendChart } from "../TrendChart";
import { RANGE_DAYS } from "./constants";
import { alertMetricKey, parseDaysParam, trendSparklines } from "./helpers";
import { s } from "./styles";

type Panel = { kind: "compare" } | { kind: "results"; runId: string } | null;

export function AgentDashboardView({ agentId }: { agentId: string }) {
  const t = useTranslations("eval.dashboard");
  const te = useTranslations("eval.evalsTab");
  const tp = useTranslations("eval.page");
  const router = useRouter();
  const search = useSearchParams();
  const days = parseDaysParam(search.get("days"));
  const agentQ = useAgent(agentId);
  const agentsQ = useAgents();
  const dashQ = useEvalDashboard(agentId, days);
  const runsQ = useEvalRuns({ kind: "agent", id: agentId });
  const [selected, setSelected] = React.useState<string[]>([]);
  const [panel, setPanel] = React.useState<Panel>(null);

  const agent = agentQ.data;
  const crumb = [
    { label: tp("crumbSkillsLab") },
    { label: tp("crumbEvalDashboard"), href: "/eval" },
    { label: agent?.name ?? tp("crumbEvals") },
  ];

  if (agentQ.isError || dashQ.isError) {
    const error = agentQ.error ?? dashQ.error;
    return (
      <AppShell crumb={crumb}>
        <ErrorState
          fullScreen
          title={t("loadError")}
          body={error instanceof ApiError ? error.message : undefined}
          onRetry={() => {
            void agentQ.refetch();
            void dashQ.refetch();
          }}
        />
      </AppShell>
    );
  }

  const go = (nextAgent: string, nextDays: number) => router.push(`/eval/${nextAgent}?days=${nextDays}`);
  const runs = runsQ.data ?? [];
  const byId = (id: string) => runs.find((r) => r.id === id);
  const [cmpA, cmpB] = canCompare(selected) ? [byId(selected[0]!), byId(selected[1]!)] : [undefined, undefined];

  return (
    <AppShell crumb={crumb}>
      <div style={s.page}>
        <div style={s.wrap}>
          <div style={s.toolbar}>
            <label style={s.field}>
              {t("agentLabel")}
              <select
                style={s.select}
                value={agentId}
                aria-label={t("agentLabel")}
                onChange={(e) => go(e.target.value, days)}
              >
                {!(agentsQ.data ?? []).some((a) => a.id === agentId) && (
                  <option value={agentId}>{agent?.name ?? agentId}</option>
                )}
                {(agentsQ.data ?? []).map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
            </label>
            <fieldset style={s.radios} role="radiogroup" aria-label={t("rangeLabel")}>
              {RANGE_DAYS.map((d) => (
                <label key={d} style={s.radio}>
                  <input
                    type="radio"
                    name="eval-range"
                    checked={days === d}
                    aria-label={t("rangeAria", { days: d })}
                    onChange={() => router.replace(`/eval/${agentId}?days=${d}`)}
                  />
                  {t("rangeOption", { days: d })}
                </label>
              ))}
            </fieldset>
          </div>

          {dashQ.isLoading || !dashQ.data ? (
            <div aria-busy="true" aria-label={t("loadingAgent")}>
              <Skeleton height={200} />
            </div>
          ) : (
            <DashboardBody
              data={dashQ.data}
              runsView={
                <section style={s.section}>
                  <h2 style={s.h2}>{t("runsHeading")}</h2>
                  {runsQ.isLoading ? (
                    <Skeleton height={80} />
                  ) : runs.length === 0 ? (
                    <div style={s.muted}>{te("historyEmpty")}</div>
                  ) : (
                    <RunHistory
                      runs={runs}
                      selected={selected}
                      onToggle={(id) => setSelected((sel) => toggleSelected(sel, id))}
                      onCompare={() => setPanel({ kind: "compare" })}
                      onResults={(runId) => setPanel({ kind: "results", runId })}
                    />
                  )}
                  {panel?.kind === "compare" && cmpA && cmpB && (
                    <CompareView a={cmpA} b={cmpB} onClose={() => setPanel(null)} {...(agent ? { promote: { agent } } : {})} />
                  )}
                  {panel?.kind === "results" && <RunResults runId={panel.runId} onClose={() => setPanel(null)} />}
                </section>
              }
            />
          )}
        </div>
      </div>
    </AppShell>
  );
}

function DashboardBody({ data, runsView }: { data: EvalAgentDashboard; runsView: React.ReactNode }) {
  const t = useTranslations("eval.dashboard");
  const te = useTranslations("eval.evalsTab");
  return (
    <>
      {data.alerts.map((a) => (
        <div key={a.metric} role="alert" style={s.alert}>
          {t("alertText", {
            metric: te(alertMetricKey(a.metric)),
            points: a.drop_points,
            version: a.agent_version,
            previous: a.previous_agent_version,
            dataset: a.dataset_version,
          })}
        </div>
      ))}

      <section style={s.section} aria-label={t("tilesHeading")}>
        {data.latest ? (
          <MetricTiles latest={data.latest} previous={data.previous} sparklines={trendSparklines(data.trend)} />
        ) : (
          <EmptyState icon="FlaskConical" title={t("noCounted")} />
        )}
      </section>

      <section style={s.section}>
        <h2 style={s.h2}>{t("trendTitle")}</h2>
        <TrendChart points={data.trend} datasetChanges={data.dataset_changes} />
      </section>

      {runsView}
    </>
  );
}
