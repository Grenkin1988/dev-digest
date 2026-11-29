/* OutdatedFindings — footer list for review findings that have no place in the
   rendered diff, so nothing is silently dropped:
   - scope "line": in a file card, findings whose line is not part of its patch;
   - scope "diff": after the whole diff, findings whose file is not in the diff. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { FindingCard } from "@/components/finding-card";
import { cs } from "../comments";
import type { DiffFindingApi } from "../smart-diff";
import type { FindingRecord } from "@devdigest/shared";

export function OutdatedFindings({
  findings,
  api,
  scope = "line",
}: {
  findings: FindingRecord[];
  api: DiffFindingApi;
  scope?: "line" | "diff";
}) {
  const t = useTranslations("prReview.smartDiff");
  if (findings.length === 0) return null;
  return (
    <div style={scope === "diff" ? cs.orphanWrap : cs.outdatedWrap}>
      <span style={cs.outdatedTitle}>
        {t(scope === "diff" ? "notInDiff" : "notOnDiffLine", { count: findings.length })}
      </span>
      {findings.map((f) => (
        <FindingCard
          key={f.id}
          f={f}
          defaultExpanded
          pending={api.pendingId === f.id}
          onAction={(action) => api.onAction(f, action)}
          repoFullName={api.repoFullName}
          headSha={api.headSha}
        />
      ))}
    </div>
  );
}
