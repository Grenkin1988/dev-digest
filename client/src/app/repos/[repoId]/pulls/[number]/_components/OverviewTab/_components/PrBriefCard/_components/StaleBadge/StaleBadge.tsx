"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Badge } from "@devdigest/ui";
import { shortSha } from "../../helpers";

/** "Stale: brief at <sha>, PR head is <sha>" (the Refresh button sits next to it). */
export function StaleBadge({ briefSha, headSha }: { briefSha: string; headSha: string }) {
  const t = useTranslations("brief");
  return (
    <Badge icon="AlertTriangle" color="var(--warn)" bg="var(--warn-bg)">
      {t("stale", { briefSha: shortSha(briefSha), headSha: shortSha(headSha) })}
    </Badge>
  );
}
