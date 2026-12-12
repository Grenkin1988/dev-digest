/* LastResult — the case's newest result: status, "expected N, got M", duration and cost,
   or "never run". Reads the live list item (it refreshes when a run finishes) and falls
   back to the item the modal was opened with. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import type { EvalCaseListItem, EvalCaseStatus } from "@devdigest/shared";
import { useEvalCases, type EvalOwner } from "@/lib/hooks/eval";
import { formatUsd } from "@/lib/format-cost";
import { formatDuration } from "../helpers";
import { s } from "../styles";

const STATUS_KEY: Record<EvalCaseStatus, string> = {
  passed: "statusPassed",
  failed: "statusFailed",
  error: "statusError",
};

export function LastResult({ owner, item }: { owner: EvalOwner; item: EvalCaseListItem }) {
  const t = useTranslations("eval.caseModal");
  const live = useEvalCases(owner).data?.find((c) => c.id === item.id);
  const last = (live ?? item).last_result;
  return (
    <div style={s.lastResult} role="status">
      <strong>{t("lastResultLabel")}:</strong>{" "}
      {last
        ? t("lastResultLine", {
            status: t(STATUS_KEY[last.status]),
            expected: last.expected_count,
            got: last.got_count,
            duration: formatDuration(last.duration_ms),
            cost: formatUsd(last.cost_usd),
          })
        : t("lastResultNever")}
    </div>
  );
}
