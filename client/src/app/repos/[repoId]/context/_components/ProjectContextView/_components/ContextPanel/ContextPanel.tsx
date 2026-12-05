/* ContextPanel — the left panel of the Project Context screen: title and search roots,
   the Refresh (re-index) button, the doc area (tree or its loading/error state) and the
   index status footer. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { IconBtn } from "@devdigest/ui";
import { useDocIndexStatus, useReindexDocs } from "@/lib/hooks/project-context";
import { indexView } from "../../helpers";
import { IndexStatusBar } from "../IndexStatusBar";
import { s } from "./styles";

export function ContextPanel({
  repoId,
  roots,
  children,
}: {
  repoId: string;
  /** Configured search roots (empty until the doc list has loaded). */
  roots: string[];
  /** The doc area: the tree, or its loading / error state. */
  children: React.ReactNode;
}) {
  const t = useTranslations("context");
  const { data: status } = useDocIndexStatus(repoId);
  const reindex = useReindexDocs(repoId);
  const busy = indexView(status?.status) === "running" || reindex.isPending;

  return (
    <aside style={s.panel} aria-label={t("panel.title")}>
      <div style={s.header}>
        <div style={s.label}>{t("panel.title")}</div>
        {roots.length > 0 && (
          <div className="mono" style={s.roots}>
            {roots.join(" · ")}
          </div>
        )}
      </div>
      <div style={s.toolbar}>
        <IconBtn icon="RefreshCw" size={28} label={t("index.refresh")} onClick={() => !busy && reindex.mutate()} />
      </div>
      <div style={s.body}>{children}</div>
      <IndexStatusBar status={status} refreshing={busy} refreshFailed={reindex.isError} />
    </aside>
  );
}
