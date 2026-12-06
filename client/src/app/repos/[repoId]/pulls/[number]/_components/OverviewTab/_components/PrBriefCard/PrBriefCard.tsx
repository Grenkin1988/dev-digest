"use client";

import React from "react";
import { useFormatter, useTranslations } from "next-intl";
import { Badge, Button, Icon } from "@devdigest/ui";
import type { PrBriefRecord } from "@devdigest/shared";
import { ApiError } from "@/lib/api";
import { formatUsd } from "@/lib/format-cost";
import { useGenerateBrief, usePrBrief } from "@/lib/hooks/brief";
import { CONFIG_ERROR_CODE, SETTINGS_HREF } from "./constants";
import { missingItems, shortSha } from "./helpers";
import { s } from "./styles";
import { BriefError } from "./_components/BriefError";
import { BriefSkeleton } from "./_components/BriefSkeleton";
import { FocusList } from "./_components/FocusList";
import { MissingDataNote } from "./_components/MissingDataNote";
import { RiskList } from "./_components/RiskList";
import { StaleBadge } from "./_components/StaleBadge";

interface PrBriefCardProps {
  prId: string | null | undefined;
  /** The PR's current head SHA (staleness is judged against it). */
  headSha: string;
  repoId: string;
  /** PR number: the Files changed links point at `/repos/:repoId/pulls/:number`. */
  number: number;
  /** The existing Intent and Blast radius cards, shown below the brief. */
  children?: React.ReactNode;
}

/** Overview "PR BRIEF": the AI summary, risk areas and review focus of a PR, with Generate / Refresh. */
export function PrBriefCard({ prId, headSha, repoId, number, children }: PrBriefCardProps) {
  const t = useTranslations("brief");
  const query = usePrBrief(prId);
  const mutation = useGenerateBrief(prId);
  const base = `/repos/${repoId}/pulls/${number}`;
  const generating = mutation.isPending;
  const brief = query.data?.brief ?? null;
  const stale = !!brief && (query.data?.stale === true || brief.head_sha !== headSha);
  const configError =
    mutation.error instanceof ApiError && mutation.error.code === CONFIG_ERROR_CODE
      ? mutation.error.message
      : null;

  const action = (
    <Button
      size="sm"
      kind="secondary"
      icon={brief ? "RefreshCw" : undefined}
      loading={generating}
      disabled={query.isPending || generating}
      onClick={() => mutation.mutate()}
    >
      {generating ? t("generating") : brief ? t("refresh") : t("generate")}
    </Button>
  );

  return (
    <div style={s.wrap}>
      <section style={s.panel} aria-busy={generating} data-testid="pr-brief-card">
        {query.isError && !brief ? (
          <BriefError title={t("loadFailed")} onRetry={() => void query.refetch()} />
        ) : query.isPending || generating ? (
          <>
            <div style={s.header}>
              <span style={s.spacer} />
              {!query.isPending && action}
            </div>
            <BriefSkeleton />
          </>
        ) : brief ? (
          <BriefBody
            brief={brief}
            base={base}
            stale={stale}
            headSha={headSha}
            action={action}
          />
        ) : (
          <div style={s.header}>
            <span style={{ ...s.muted, ...s.spacer }}>{t("empty")}</span>
            {action}
          </div>
        )}
        {mutation.isError && (
          <BriefError
            title={t("generateFailed")}
            onRetry={() => mutation.mutate()}
            disabled={generating}
            configMessage={configError}
            settingsHref={SETTINGS_HREF}
          />
        )}
      </section>
      {children}
    </div>
  );
}

function BriefBody({
  brief,
  base,
  stale,
  headSha,
  action,
}: {
  brief: PrBriefRecord;
  base: string;
  stale: boolean;
  headSha: string;
  action: React.ReactNode;
}) {
  const t = useTranslations("brief");
  const format = useFormatter();
  const missing = missingItems(brief);
  return (
    <>
      <div style={s.header}>
        <Badge icon="Sparkles">{t("aiGenerated")}</Badge>
        {stale && <StaleBadge briefSha={brief.head_sha} headSha={headSha} />}
        <span style={s.spacer} />
        {action}
      </div>
      <p style={s.summary}>{brief.summary}</p>
      {missing.length > 0 && <MissingDataNote items={missing} />}
      <div style={s.section}>
        <h3 style={s.sectionTitle}>
          <Icon.AlertTriangle size={13} />
          {t("block.risks")}
          <Badge>{t("aiGenerated")}</Badge>
        </h3>
        <RiskList risks={brief.risks} base={base} />
      </div>
      <div style={s.section}>
        <h3 style={s.sectionTitle}>
          <Icon.Target size={13} />
          {t("focusCount", { count: brief.review_focus.length })}
          <Badge>{t("aiGenerated")}</Badge>
        </h3>
        <FocusList items={brief.review_focus} base={base} />
      </div>
      <div style={s.footer}>
        {t("footer", {
          time: format.relativeTime(new Date(brief.generated_at)),
          sha: shortSha(brief.head_sha),
          model: brief.model,
          cost: formatUsd(brief.cost_usd),
        })}
      </div>
    </>
  );
}
