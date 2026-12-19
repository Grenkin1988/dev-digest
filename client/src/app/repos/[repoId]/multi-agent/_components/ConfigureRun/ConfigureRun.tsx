/* ConfigureRun — pick a PR and the agents to fan out, see the estimate, start the
   multi-run (POST /pulls/:id/review {agentIds}) and move to ?run=<id>. */
"use client";

import React from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { Button, Checkbox, Dropdown, EmptyState, Icon, type DropdownItemDef } from "@devdigest/ui";
import { usePulls } from "@/lib/hooks/core";
import { useAgents } from "@/lib/hooks/agents";
import { useRunReview } from "@/lib/hooks/reviews";
import { useAgentEstimates } from "@/lib/hooks/multi-agent";
import { sortAgentsByName } from "@/lib/agent-order";
import { formatDurationMs } from "@/lib/format-duration";
import { formatUsd } from "@/lib/format-cost";
import { estimateTotal, formatEstimate } from "./helpers";
import { s } from "./styles";

export function ConfigureRun({ repoId, initialPrNumber }: { repoId: string; initialPrNumber: number | null }) {
  const t = useTranslations("multiAgent.configure");
  const router = useRouter();
  const pulls = usePulls(repoId);
  const agents = useAgents();
  const estimates = useAgentEstimates();
  const run = useRunReview();
  const [prNumber, setPrNumber] = React.useState<number | null>(initialPrNumber);
  const [selected, setSelected] = React.useState<ReadonlySet<string>>(new Set());

  // Only synced PRs (with an id) can be reviewed.
  const prs = React.useMemo(() => (pulls.data ?? []).filter((p) => p.id), [pulls.data]);
  const pr = prs.find((p) => p.number === prNumber) ?? null;
  const enabled = React.useMemo(() => sortAgentsByName((agents.data ?? []).filter((a) => a.enabled)), [agents.data]);
  const chosen = enabled.filter((a) => selected.has(a.id));
  // A failed estimate request means "no estimate" for every agent (AC-14).
  const estimateList = estimates.isError ? undefined : estimates.data;
  const estimateById = new Map((estimateList ?? []).map((e) => [e.agent_id, e]));
  const total = estimateTotal(
    chosen.map((a) => a.id),
    estimateList,
  );

  const toggle = (id: string, on: boolean) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });

  const items: DropdownItemDef[] = prs.map((p) => ({
    label: `#${p.number} · ${p.title}`,
    hint: p.status,
    onClick: () => setPrNumber(p.number),
  }));
  const prLabel = pr ? `#${pr.number} · ${pr.title}` : t("prPlaceholder");
  const canRun = !!pr?.id && chosen.length > 0 && !run.isPending;

  const launch = async () => {
    if (!pr?.id) return;
    try {
      const res = await run.mutateAsync({ prId: pr.id, agentIds: chosen.map((a) => a.id) });
      if (res.multi_agent_run_id) router.push(`?run=${res.multi_agent_run_id}`);
    } catch {
      /* the global mutation toast reports the failure */
    }
  };

  return (
    <div style={s.root}>
      <div>
        <h1 style={s.title}>{t("title")}</h1>
        <p style={s.subtitle}>{t("subtitle")}</p>
      </div>

      <section style={s.step}>
        <div style={s.stepTitle}>{t("prStep")}</div>
        {pulls.isError ? (
          <div style={s.error}>{t("prLoadFailed")}</div>
        ) : (
          <Dropdown
            width={420}
            items={items}
            trigger={
              <Button kind="secondary" iconRight="ChevronDown">
                {prLabel}
              </Button>
            }
          />
        )}
        {pr && (pr.status === "merged" || pr.status === "closed") && (
          <div style={s.warning}>
            <Icon.AlertTriangle size={13} style={{ color: "var(--warn)", flexShrink: 0 }} />
            <span>{pr.status === "merged" ? t("mergedWarning") : t("closedWarning")}</span>
          </div>
        )}
        {!pr && <EmptyState icon="GitPullRequest" title={t("prEmptyTitle")} body={t("prEmptyBody")} />}
      </section>

      <section style={s.step}>
        <div style={s.stepHead}>
          <span style={s.stepTitle}>{t("agentsStep")}</span>
          <span style={s.stepActions}>
            <Button kind="tertiary" size="sm" onClick={() => setSelected(new Set(enabled.map((a) => a.id)))}>
              {t("selectAll")}
            </Button>
            <Button kind="tertiary" size="sm" onClick={() => setSelected(new Set())}>
              {t("clear")}
            </Button>
          </span>
        </div>
        <div style={s.list}>
          {!agents.isLoading && enabled.length === 0 && <span style={s.muted}>{t("noAgents")}</span>}
          {enabled.map((a) => {
            const e = estimateById.get(a.id);
            return (
              <div key={a.id} style={s.row}>
                <Checkbox checked={selected.has(a.id)} onChange={(v) => toggle(a.id, v)} label={a.name} />
                <span style={s.estimate}>{formatEstimate(e?.avg_duration_ms, e?.avg_cost_usd)}</span>
              </div>
            );
          })}
        </div>
      </section>

      <div style={s.footer}>
        <Button kind="primary" icon="Play" disabled={!canRun} loading={run.isPending} onClick={launch}>
          {t("run", { count: chosen.length })}
        </Button>
        {chosen.length > 0 && (
          <span style={s.total}>
            {t("estimateTotal", {
              time: formatDurationMs(total.seconds == null ? null : total.seconds * 1000),
              cost: formatUsd(total.cost),
            })}
            {total.unknown && (total.seconds != null || total.cost != null) ? t("estimatePlusUnknown") : ""}
          </span>
        )}
      </div>
    </div>
  );
}
