"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Badge, Button, ErrorState, Icon, Skeleton } from "@devdigest/ui";
import { useBlastRadius } from "@/lib/hooks/blast";
import { useResyncRepoIntel } from "@/lib/hooks/repo-intel";
import { SymbolGroup } from "./_components/SymbolGroup";
import { ENDPOINT_TONE } from "./constants";
import { canResync, initialOpen, linkSha, reasonKey } from "./helpers";
import { s } from "./styles";

interface BlastRadiusCardProps {
  prId: string | null | undefined;
  /** The PR's head SHA: the link fallback when the index has no SHA. */
  headSha: string;
  repoId: string;
  /** `owner/repo`, or null when unknown (callers then render without links). */
  repoFullName: string | null;
}

/** Overview "BLAST RADIUS" card: changed symbols, their callers and the endpoints/crons they reach. */
export function BlastRadiusCard({ prId, headSha, repoId, repoFullName }: BlastRadiusCardProps) {
  const t = useTranslations("blast");
  const query = useBlastRadius(prId);
  const resync = useResyncRepoIntel(repoId);
  // Only the user's toggles are stored; the default (first group open) is derived.
  const [toggled, setToggled] = React.useState<Record<string, boolean>>({});
  const view = query.data;

  const header = (
    <div style={s.header}>
      <span style={s.title}>
        <Icon.Zap size={14} />
        {t("title")}
      </span>
      {view?.degraded && (
        <Badge color="var(--warn)" bg="var(--warn-bg)" icon="AlertTriangle">
          {t("degraded.title")}
        </Badge>
      )}
    </div>
  );

  if (query.isLoading) {
    return (
      <section style={s.card} data-testid="blast-card" data-state="loading" aria-busy="true">
        {header}
        <Skeleton height={16} />
        <Skeleton height={16} width="70%" />
      </section>
    );
  }
  if (query.isError || !view) {
    return (
      <section style={s.card} data-testid="blast-card" data-state="error">
        {header}
        <ErrorState title={t("loadError")} onRetry={() => query.refetch()} />
      </section>
    );
  }

  const sha = linkSha(view, headSha);
  const firstOpen = initialOpen(view.downstream);
  const stats = [
    { key: "symbols", icon: Icon.Code, count: view.stats.symbols },
    { key: "callers", icon: Icon.CornerDownRight, count: view.stats.callers },
    { key: "endpoints", icon: Icon.Globe, count: view.stats.endpoints },
    { key: "crons", icon: Icon.Clock, count: view.stats.crons },
  ] as const;

  return (
    <section
      style={s.card}
      data-testid="blast-card"
      data-state={view.degraded ? "degraded" : "ready"}
    >
      {header}
      {view.degraded && view.reason && (
        <div style={s.notice} role="status" data-testid="blast-degraded" data-reason={view.reason}>
          <Icon.AlertTriangle size={14} />
          <span style={s.noticeText}>{t(reasonKey(view.reason))}</span>
          {canResync(view.reason) && (
            <Button
              size="sm"
              kind="secondary"
              icon="RefreshCw"
              loading={resync.isPending}
              disabled={resync.isPending}
              onClick={() => resync.mutate()}
            >
              {resync.isPending ? t("degraded.resyncing") : t("degraded.resync")}
            </Button>
          )}
        </div>
      )}
      <div style={s.stats} data-testid="blast-stats">
        {stats.map(({ key, icon: StatIcon, count }) => (
          <span key={key} style={s.stat}>
            <StatIcon size={13} />
            <span className="tnum">{count}</span> {t(`stat.${key}`)}
          </span>
        ))}
      </div>
      {view.downstream.length === 0 ? (
        <p style={s.muted} data-testid="blast-empty">
          {t("noDownstream", { count: view.changed_symbols.length })}
        </p>
      ) : (
        <div style={s.groups}>
          {view.downstream.map((impact) => (
            <SymbolGroup
              key={impact.symbol}
              impact={impact}
              open={toggled[impact.symbol] ?? impact.symbol === firstOpen}
              onToggle={() =>
                setToggled((prev) => ({
                  ...prev,
                  [impact.symbol]: !(prev[impact.symbol] ?? impact.symbol === firstOpen),
                }))
              }
              repoFullName={repoFullName}
              sha={sha}
            />
          ))}
        </div>
      )}
      {view.other_endpoints.length > 0 && (
        <div style={s.other}>
          <span>{t("otherEndpoints")}:</span>
          {view.other_endpoints.map((e) => (
            <Badge key={e} icon="Globe" mono {...ENDPOINT_TONE}>
              <span data-testid="blast-endpoint">{e}</span>
            </Badge>
          ))}
        </div>
      )}
    </section>
  );
}
