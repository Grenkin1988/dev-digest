/* EvalOverviewView — /eval: one row per agent that has eval cases (model chip, last counted
   run "vN · time · passed/scored", recall sparkline, recall / precision / citation), "Run all
   agents", and the 20 newest agent-owned runs of both scopes. Agent names are untrusted text
   and render as plain text nodes. Server state comes only from the eval hooks. */
"use client";

import React from "react";
import Link from "next/link";
import { useTimeZone, useTranslations } from "next-intl";
import {
  Badge,
  Button,
  EmptyState,
  ErrorState,
  Icon,
  ProgressBar,
  SectionLabel,
  Skeleton,
  Sparkline,
} from "@devdigest/ui";
import type { EvalOverviewCard, EvalOverviewRun, EvalRunAllResponse } from "@devdigest/shared";
import { AppShell } from "@/components/app-shell";
import { formatMetric } from "@/components/eval";
import { useEvalOverview, useRunAllAgents } from "@/lib/hooks/eval";
import { barPercent, formatRunTime, hasSparkline, metricSeries, type SparkMetric } from "./helpers";
import { METRIC_COLOR, s } from "./styles";

const METRICS = [
  { key: "recall", labelKey: "recallShort" },
  { key: "precision", labelKey: "precisionShort" },
  { key: "citation_accuracy", labelKey: "citationShort" },
] as const satisfies readonly { key: SparkMetric; labelKey: string }[];

export function EvalOverviewView() {
  const t = useTranslations("eval.overview");
  const tp = useTranslations("eval.page");
  const { data, isLoading, isError, refetch } = useEvalOverview();
  const runAll = useRunAllAgents();
  const crumb = [{ label: tp("crumbSkillsLab") }, { label: tp("crumbEvalDashboard") }];

  return (
    <AppShell crumb={crumb}>
      <div style={{ padding: "36px 40px 44px" }}>
        <div style={s.wrap}>
          <div style={s.header}>
            <div style={s.headText}>
              <h1 style={s.h1}>{t("title")}</h1>
              <p style={s.subtitle}>{t("subtitle")}</p>
            </div>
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
                <SectionLabel icon="Cpu">{t("cardsHeading")}</SectionLabel>
                <div style={s.rows}>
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
  const timeZone = useTimeZone();
  const na = t("na");
  const recallSeries = metricSeries(card.sparkline, "recall");
  return (
    <Link href={`/eval/${card.agent_id}`} style={s.card} data-testid="eval-agent-card">
      <span style={s.iconTile} aria-hidden="true">
        <Icon.Cpu size={20} />
      </span>
      <div style={s.identity}>
        <div style={s.nameLine}>
          <span style={s.name}>{card.agent_name}</span>
          <Badge mono>{card.model}</Badge>
        </div>
        <div style={s.sub}>
          {card.last_counted_at
            ? t("lastRun", {
                version: card.last_agent_version ?? "?",
                time: formatRunTime(card.last_counted_at, timeZone),
                passed: card.last_passed ?? 0,
                scored: card.last_scored ?? 0,
              })
            : t("neverRun")}
        </div>
      </div>
      <div style={s.spark}>
        {hasSparkline(recallSeries) && (
          <span role="img" aria-label={t("sparkAria", { metric: t("recall") })}>
            <Sparkline data={recallSeries} color={METRIC_COLOR.recall} w={88} h={30} />
          </span>
        )}
      </div>
      {METRICS.map((m) => (
        <div key={m.key} style={s.metric}>
          <span style={s.metricLabel}>{t(m.labelKey)}</span>
          <span className="tnum" style={{ ...s.metricValue, color: METRIC_COLOR[m.key] }}>
            {formatMetric(card[m.key], na)}
          </span>
        </div>
      ))}
      <Icon.ChevronRight size={16} style={s.chevron} aria-hidden="true" />
    </Link>
  );
}

function RecentRuns({ runs }: { runs: EvalOverviewRun[] }) {
  const t = useTranslations("eval.overview");
  const timeZone = useTimeZone();
  const na = t("na");
  return (
    <section style={s.section}>
      <SectionLabel icon="History">
        <h2 style={{ font: "inherit", margin: 0 }}>{t("recentHeading")}</h2>
      </SectionLabel>
      {runs.length === 0 ? (
        <div style={s.muted}>{t("recentEmpty")}</div>
      ) : (
        <div style={s.tableCard}>
          <table style={s.table}>
            <thead style={s.srOnly}>
              <tr>
                {["colAgent", "colRanAt", "colVersion", "recall", "precision", "citation", "colPassed"].map((k) => (
                  <th key={k} scope="col">
                    {t(k)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {runs.map((r, i) => {
                const td = i === 0 ? s.tdFirst : s.td;
                return (
                  <tr key={r.id} data-testid="eval-overview-run">
                    <td style={td}>
                      <span style={s.agentCell}>
                        {r.agent_name}
                        {r.scope === "single_case" && <Badge>{t("scopeSingleCase")}</Badge>}
                        {r.status !== "done" && <Badge>{t(`status.${r.status}`)}</Badge>}
                      </span>
                    </td>
                    <td style={td} className="mono">
                      <span style={s.timeCell}>{formatRunTime(r.ran_at, timeZone)}</span>
                    </td>
                    <td style={td} className="mono">
                      <span style={s.version}>v{r.agent_version}</span>
                    </td>
                    {METRICS.map((m) => (
                      <td key={m.key} style={td}>
                        <span style={s.barCell}>
                          <span style={s.bar}>
                            <ProgressBar value={barPercent(r[m.key])} color={METRIC_COLOR[m.key]} />
                          </span>
                          <span className="mono tnum" style={s.barValue}>
                            {formatMetric(r[m.key], na)}
                          </span>
                        </span>
                      </td>
                    ))}
                    <td style={td} className="tnum">
                      <span style={s.pass}>
                        {r.passed}/{r.scored}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
