"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Icon } from "@devdigest/ui";
import type { MissingItem } from "../../helpers";

const noteStyle: React.CSSProperties = {
  display: "flex",
  gap: 8,
  alignItems: "flex-start",
  fontSize: 12.5,
  color: "var(--text-secondary)",
};

/** "Missing data: intent (not derived) · issue #12 (no token) · PR body truncated · 2 docs dropped". */
export function MissingDataNote({ items }: { items: readonly MissingItem[] }) {
  const t = useTranslations("brief.missing");
  if (items.length === 0) return null;
  const parts = items.map((item) => {
    if (item.kind === "truncated") return t("truncated");
    if (item.kind === "dropped") return t("dropped", { count: item.count });
    return `${t(`input.${item.input}`, { ref: item.ref })} (${t(`reason.${item.reason}`)})`;
  });
  return (
    <div style={noteStyle} data-testid="brief-missing">
      <Icon.Info size={14} />
      <span>
        {t("title")}: {parts.join(" · ")}
      </span>
    </div>
  );
}
