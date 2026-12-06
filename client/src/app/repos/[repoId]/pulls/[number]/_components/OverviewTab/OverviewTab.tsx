"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Icon, SectionLabel } from "@devdigest/ui";
import type { PrDetail } from "@devdigest/shared";
import { RunCostBadge } from "@/components/run-cost-badge";
import { BlastRadiusCard } from "./_components/BlastRadiusCard";
import { IntentCard } from "./_components/IntentCard";
import { PrBriefCard } from "./_components/PrBriefCard";
import { s } from "./styles";

interface OverviewTabProps {
  pr: Pick<
    PrDetail,
    | "id"
    | "number"
    | "head_sha"
    | "body"
    | "cost_usd"
    | "tokens_in"
    | "tokens_out"
    | "latest_round_cost_usd"
    | "latest_round_tokens_in"
    | "latest_round_tokens_out"
  >;
  repoId: string;
  /** `owner/repo` for GitHub deep-links; null when unknown. */
  repoFullName: string | null;
}

export function OverviewTab({ pr, repoId, repoFullName }: OverviewTabProps) {
  const t = useTranslations("runCost");
  const tBrief = useTranslations("brief");
  return (
    <>
      {/* PR Brief header block: the review cost rows; the brief card follows below. */}
      <section>
        <SectionLabel icon="FileText">{tBrief("title")}</SectionLabel>
        <div style={s.briefCard} data-testid="pr-brief">
          {/* Total of all completed runs, then the latest round alone — "—" until
              a run with usage data completes. */}
          <div style={s.costRow} title={t("overviewHint")} data-testid="overview-cost">
            <Icon.DollarSign size={12} />
            <span>{t("overviewLabel")}</span>
            <RunCostBadge
              variant="detailed"
              costUsd={pr.cost_usd}
              tokensIn={pr.tokens_in}
              tokensOut={pr.tokens_out}
            />
          </div>
          <div
            style={s.costRow}
            title={t("overviewLatestHint")}
            data-testid="overview-cost-latest-round"
          >
            <span>{t("overviewLatestLabel")}</span>
            <RunCostBadge
              variant="detailed"
              costUsd={pr.latest_round_cost_usd}
              tokensIn={pr.latest_round_tokens_in}
              tokensOut={pr.latest_round_tokens_out}
            />
          </div>
        </div>
      </section>
      {/* The AI brief (summary, risk areas, review focus), then the Intent card first and
          the Blast radius card in the right slot. */}
      <PrBriefCard prId={pr.id} headSha={pr.head_sha} repoId={repoId} number={pr.number}>
        <div style={s.briefRow}>
          <IntentCard prId={pr.id} headSha={pr.head_sha} />
          <BlastRadiusCard
            prId={pr.id}
            headSha={pr.head_sha}
            repoId={repoId}
            repoFullName={repoFullName}
          />
        </div>
      </PrBriefCard>
      {pr.body && (
        <section>
          <SectionLabel icon="MessageSquare">Description</SectionLabel>
          <div style={s.descriptionBox}>{pr.body}</div>
        </section>
      )}
    </>
  );
}
