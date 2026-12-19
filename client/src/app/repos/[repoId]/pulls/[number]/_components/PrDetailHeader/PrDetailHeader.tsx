"use client";

import { useParams, useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { Icon, Avatar, Badge, Button, Tabs } from "@devdigest/ui";
import { AgentPicker } from "../AgentPicker";
import { LatestMultiRunLink } from "../LatestMultiRunLink";
import type { PrDetail } from "@/lib/types";
import { s } from "./styles";
import { useStickyOffsetVar } from "./useStickyOffsetVar";

/** GitHub merge state → colour token (open PRs fall back to warn). */
const STATUS_COLOR: Record<string, string> = { merged: "var(--ok)", closed: "var(--stale)" };

interface PrDetailHeaderProps {
  pr: PrDetail;
  prId: string | null;
  tab: string;
  findingsCount: number;
  /** github.com PR URL; null when the repo's full_name isn't known yet. */
  githubUrl?: string | null;
  onSetTab: (tab: string) => void;
  onRunStart: () => void;
  onRunsStarted: () => void;
}

export function PrDetailHeader({
  pr,
  prId,
  tab,
  findingsCount,
  githubUrl,
  onSetTab,
  onRunStart,
  onRunsStarted,
}: PrDetailHeaderProps) {
  const t = useTranslations("prReview.header");
  const tPicker = useTranslations("prReview.agentPicker");
  const statusColor = STATUS_COLOR[pr.status] ?? "var(--warn)";
  const rootRef = useStickyOffsetVar();
  const router = useRouter();
  const { repoId } = useParams<{ repoId: string }>();

  return (
    <div ref={rootRef} style={s.root}>
      <div style={s.titleRow}>
        <div style={s.titleCol}>
          <h1 style={s.h1}>
            <span className="mono" style={s.prNumber}>
              #{pr.number}
            </span>
            {pr.title}
          </h1>
          <div style={s.meta}>
            <span style={s.authorChip}>
              <Avatar name={pr.author} size={17} />
              {pr.author}
            </span>
            <span style={s.branchChip}>
              <Icon.GitBranch size={13} style={{ color: "var(--text-muted)" }} />
              <span className="mono" style={s.branchMono}>
                {pr.branch}
              </span>
              <Icon.ArrowRight size={11} />
              <span className="mono" style={s.branchMono}>
                {pr.base}
              </span>
            </span>
            <span className="mono tnum">
              <span style={{ color: "var(--code-add-text)" }}>+{pr.additions}</span>{" "}
              <span style={{ color: "var(--code-del-text)" }}>−{pr.deletions}</span>
            </span>
            <Badge dot bg="transparent" color={statusColor}>
              {pr.status}
            </Badge>
          </div>
        </div>
        <div style={s.actions}>
          <Button
            kind="ghost"
            size="sm"
            icon="ExternalLink"
            disabled={!githubUrl}
            onClick={() =>
              githubUrl && window.open(githubUrl, "_blank", "noopener,noreferrer")
            }
          >
            {t("viewOnGithub")}
          </Button>
          <Button
            kind="secondary"
            size="sm"
            icon="Users"
            onClick={() => router.push(`/repos/${repoId}/multi-agent?pr=${pr.number}`)}
          >
            {tPicker("multiAgentView")}
          </Button>
          {prId && <LatestMultiRunLink prId={prId} />}
          {prId && (
            <AgentPicker
              prId={prId}
              warnMerged={pr.status === "merged" || pr.status === "closed"}
              onRunStart={onRunStart}
              onRunsStarted={onRunsStarted}
            />
          )}
        </div>
      </div>
      {(pr.status === "merged" || pr.status === "closed") && (
        <div style={s.staleBanner}>
          <Icon.AlertTriangle size={13} style={{ color: "var(--warn)", flexShrink: 0 }} />
          <span>
            {t("mergedNotice", { status: pr.status })}
          </span>
        </div>
      )}
      <Tabs
        value={tab}
        onChange={onSetTab}
        pad="0"
        tabs={[
          { key: "overview", label: t("tabOverview"), icon: "FileText" },
          { key: "findings", label: t("tabFindings"), icon: "AlertOctagon", count: findingsCount || undefined },
          { key: "diff", label: t("tabDiff"), icon: "Code", count: pr.files_count },
        ]}
      />
    </div>
  );
}
