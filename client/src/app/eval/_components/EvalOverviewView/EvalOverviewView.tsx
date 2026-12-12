/* EvalOverviewView — /eval: one card per agent that has eval cases (model chip, last
   counted run, recall / precision / citation with sparklines), "Run all agents", and the
   20 newest agent-owned runs of both scopes. Agent names are untrusted text and render as
   plain text nodes. Server state comes only from the eval hooks. */
"use client";

import React from "react";
import Link from "next/link";
import { useFormatter, useTranslations } from "next-intl";
import { Badge, Button, EmptyState, ErrorState, Skeleton, Sparkline } from "@devdigest/ui";
import type { EvalOverviewCard, EvalOverviewRun, EvalRunAllResponse } from "@devdigest/shared";
import { AppShell } from "@/components/app-shell";
import { formatMetric } from "@/components/eval";
import { useEvalOverview, useRunAllAgents } from "@/lib/hooks/eval";
import { hasSparkline, metricSeries, type SparkMetric } from "./helpers";
import { s } from "./styles";

const METRICS = [
  { key: "recall", labelKey: "recall" },
  { key: "precision", labelKey: "precision" },
  { key: "citation_accuracy", labelKey: "citation" },
] as const satisfies readonly { key: SparkMetric; labelKey: string }[];

export function EvalOverviewView() {
  const t = useTranslations("eval.overview");
  const tp = useTranslations("eval.page");
  const { data, isLoading, isError, refetch } = useEvalOverview();
  const runAll = useRunAllAgents();
  const crumb = [{ label: tp("crumbSkillsLab") }, { label: tp("crumbEvalDashboard") }];

  return (
    <AppShell crumb={crumb}>
      <div style={{ padding: "24px 32px 44px" }}>
        <div style={s.wrap}>
          <div style={s.header}>
            <h1 style={s.h1}>{t("title")}</h1>
            <Button kind="primary" icon="Play" loading={runAll.isPending} onClick={() => runAll.mutate()}>
              {runAll.isPending ? t("starting") : t("runAll")}
            </Button>
          </div>
          <div style={s.summary} role="status" aria-live="polite">
            {runAll.data && <RunAllSummary result={runAll.data} />}
          </div>

          {isLoading ? (
            <div aria-busy="true" aria-label={t("loading")}>
              <Skeleton height={140} />
            </div>
          ) : isError || !data ? (
            <ErrorState title={t("error")} onRetry={() => refetch()} />
          ) : data.cards.length === 0 && data.recent_runs.length === 0 ? (
            <EmptyState icon="FlaskConical" title={t("empty")} />
          ) : (
            <>
              <section style={s.section} aria-label={t("cardsHeading")}>
                <div style={s.grid}>
                  {data.cards.map((card) => (
                    <AgentCard key={card.agent_id} card={card} />
                  ))}
                </div>
              </section>
              <RecentRuns runs={data.recent_runs} />
            </>
          )}
        </div>
      </div>
    </AppShell>
  );
}

function RunAllSummary({ result }: { result: EvalRunAllResponse }) {
  const t = useTranslations("eval.overview");
  return (
    <>
      <span>{t("summaryStarted", { count: result.started.length })}</span>
      {result.skipped.length > 0 && (
        <>
          {" "}
          <span>{t("summarySkipped")}</span>{" "}
          {result.skipped.map((sk, i) => (
            <span key={sk.agent_id}>
              {i > 0 && ", "}
              {t("skippedItem", { name: sk.agent_name, reason: t(`skip.${sk.reason}`) })}
            </span>
          ))}
        </>
      )}
    </>
  );
}

function AgentCard({ card }: { card: EvalOverviewCard }) {
  const t = useTranslations("eval.overview");
  const format = useFormatter();
  const na = t("na");
  return (
    <Link href={`/eval/${card.agent_id}`} style={s.card} data-testid="eval-agent-card">
      <div style={s.cardHead}>
        <span style={s.name}>{card.agent_name}</span>
        <Badge mono>{card.model}</Badge>
      </div>
      <div style={s.muted}>
        {card.last_counted_at
          ? t("lastRun", { time: format.relativeTime(new Date(card.last_counted_at)) })
          : t("neverRun")}
      </div>
      {METRICS.map((m) => {
        const series = metricSeries(card.sparkline, m.key);
        return (
          <div key={m.key} style={s.metric}>
            <span>{t(m.labelKey)}</span>
            <span style={s.metricValue}>{formatMetric(card[m.key], na)}</span>
            {hasSparkline(series) && (
              <span role="img" aria-label={t("sparkAria", { metric: t(m.labelKey) })}>
                <Sparkline data={series} w={64} h={20} />
              </span>
            )}
          </div>
        );
      })}
    </Link>
  );
}

function RecentRuns({ runs }: { runs: EvalOverviewRun[] }) {
  const t = useTranslations("eval.overview");
  const format = useFormatter();
  const na = t("na");
  return (
    <section style={s.section}>
      <h2 style={s.h2}>{t("recentHeading")}</h2>
      {runs.length === 0 ? (
        <div style={s.muted}>{t("recentEmpty")}</div>
      ) : (
        <div style={s.scroll}>
          <table style={s.table}>
            <thead>
              <tr>
                {["colAgent", "colScope", "colStatus", "colRanAt", "recall", "precision", "citation"].map((k) => (
                  <th key={k} style={s.th} scope="col">
                    {t(k)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {runs.map((r) => (
                <tr key={r.id} data-testid="eval-overview-run">
                  <td style={s.td}>{r.agent_name}</td>
                  <td style={s.td}>{r.scope === "single_case" ? t("scopeSingleCase") : t("scopeFull")}</td>
                  <td style={s.td}>{t(`status.${r.status}`)}</td>
                  <td style={s.td}>{format.dateTime(new Date(r.ran_at), { dateStyle: "medium", timeStyle: "short" })}</td>
                  <td style={s.td}>{formatMetric(r.recall, na)}</td>
                  <td style={s.td}>{formatMetric(r.precision, na)}</td>
                  <td style={s.td}>{formatMetric(r.citation_accuracy, na)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
