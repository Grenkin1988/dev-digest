/* TabsView — one tab per agent run; the selected tab lists that agent's findings
   as FindingCards (Accept / Dismiss / eval case) plus "View trace". */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Button, Tabs } from "@devdigest/ui";
import type { MultiRunColumn } from "@devdigest/shared";
import { FindingCard } from "@/components/finding-card";
import { useFindingAction } from "@/lib/hooks/reviews";
import { formatDurationMs } from "@/lib/format-duration";
import { formatUsd } from "@/lib/format-cost";
import { columnName } from "../../helpers";
import { shortLabel, toFindingRecord } from "../MultiRunResults/helpers";
import { s } from "./styles";

export function TabsView({
  columns,
  prId,
  onTrace,
}: {
  columns: readonly MultiRunColumn[];
  prId: string;
  onTrace: (runId: string) => void;
}) {
  const t = useTranslations("multiAgent.column");
  const action = useFindingAction();
  const [selectedKey, setSelectedKey] = React.useState<string | null>(null);
  const selected = columns.find((c) => c.run_id === selectedKey) ?? columns[0];
  if (!selected) return null;

  const name = (c: MultiRunColumn) => columnName(c, t("deletedAgent"));
  const tabs = columns.map((c) => ({
    key: c.run_id,
    label: shortLabel(name(c)) + (c.status === "done" ? "" : ` · ${t(`status.${c.status}`)}`),
    count: c.findings.length,
  }));

  return (
    <div>
      <Tabs tabs={tabs} value={selected.run_id} onChange={setSelectedKey} pad="0" />
      <div style={s.detail}>
        <div style={s.detailHead}>
          <span style={s.detailName} title={name(selected)}>
            {name(selected)}
          </span>
          <span style={s.status(selected.status)}>{t(`status.${selected.status}`)}</span>
          <span style={s.meta}>
            {formatDurationMs(selected.duration_ms)} · {formatUsd(selected.cost_usd)}
          </span>
          <Button kind="tertiary" size="sm" icon="Code" onClick={() => onTrace(selected.run_id)}>
            {t("viewTrace")}
          </Button>
        </div>
        {selected.error && (
          <div style={s.reason} title={selected.error}>
            {t("reason", { message: selected.error })}
          </div>
        )}
        {selected.status === "running" && selected.findings.length === 0 && <div style={s.muted}>{t("running")}</div>}
        {selected.status === "done" && selected.findings.length === 0 && <div style={s.muted}>{t("noFindings")}</div>}
        <div style={s.list}>
          {selected.findings.map((f) => (
            <FindingCard
              key={f.id}
              f={toFindingRecord(f)}
              defaultExpanded
              pending={action.isPending}
              onAction={(kind, reply) => action.mutate({ findingId: f.id, action: kind, reply, prId })}
            />
          ))}
        </div>
      </div>
    </div>
  );
}
