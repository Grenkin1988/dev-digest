/* IndexStatusBar — the footer of the left panel: a status dot plus the doc index state
   ("Not indexed yet", "Indexing…", counts and age, or the failure). Presentational: the
   panel owns the status query and the Refresh mutation. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import type { IndexStatus } from "@devdigest/shared";
import { agoOf, indexView, type IndexView } from "../../helpers";
import { s } from "./styles";

const DOT_COLOR: Record<IndexView, string> = {
  done: "var(--ok)",
  running: "var(--warn)",
  error: "var(--crit)",
  never: "var(--text-muted)",
};

export function IndexStatusBar({
  status,
  refreshing,
  refreshFailed,
}: {
  status: IndexStatus | undefined;
  refreshing: boolean;
  refreshFailed: boolean;
}) {
  const t = useTranslations("context");
  const view = refreshing ? "running" : indexView(status?.status);

  let text: string;
  if (view === "running") text = t("index.running");
  else if (view === "error") text = t("index.failed", { message: status?.message ?? "" });
  else if (view === "done") {
    const ago = status?.last_indexed_at ? agoOf(status.last_indexed_at, Date.now()) : null;
    const parts = [
      t("index.done", { files: status?.files_indexed ?? 0, chunks: status?.chunks_indexed ?? 0 }),
      ago && t("index.last", { when: ago.key === "now" ? t("ago.now") : t(`ago.${ago.key}`, { count: ago.count }) }),
      status?.embeddings_off && t("index.embeddingsOff"),
    ];
    text = parts.filter(Boolean).join(" · ");
  } else text = t("index.never");

  return (
    <div style={s.bar}>
      <span style={s.dot(DOT_COLOR[view])} aria-hidden />
      <div>
        <div role="status" style={s.text(view === "error")} data-testid="index-status">
          {text}
        </div>
        {refreshFailed && (
          <div role="alert" style={s.text(true)}>
            {t("index.refreshFailed")}
          </div>
        )}
      </div>
    </div>
  );
}
