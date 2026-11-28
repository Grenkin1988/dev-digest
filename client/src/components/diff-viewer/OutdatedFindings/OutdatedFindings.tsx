/* OutdatedFindings — footer list for review findings whose line is not part of
   this file's patch (nothing is silently dropped). */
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
}: {
  findings: FindingRecord[];
  api: DiffFindingApi;
}) {
  const t = useTranslations("prReview.smartDiff");
  if (findings.length === 0) return null;
  return (
    <div style={cs.outdatedWrap}>
      <span style={cs.outdatedTitle}>{t("notOnDiffLine", { count: findings.length })}</span>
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
