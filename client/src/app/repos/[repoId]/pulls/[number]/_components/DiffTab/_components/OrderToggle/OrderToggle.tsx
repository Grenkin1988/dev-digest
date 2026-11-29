/* OrderToggle — segmented "Smart order | Original order" switch for the Files changed tab. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Button } from "@devdigest/ui";

export type DiffOrder = "smart" | "original";

const ORDERS = [
  { id: "smart", labelKey: "smartOrder" },
  { id: "original", labelKey: "originalOrder" },
] as const satisfies readonly { id: DiffOrder; labelKey: string }[];

export function OrderToggle({
  value,
  onChange,
  disabled,
}: {
  value: DiffOrder;
  onChange: (order: DiffOrder) => void;
  /** Smart order needs the grouping from the server; disabled when it failed to load. */
  disabled?: boolean;
}) {
  const t = useTranslations("prReview.smartDiff");
  return (
    <div role="group" aria-label={t("orderLabel")} style={{ display: "inline-flex", gap: 4 }}>
      {ORDERS.map((o) => (
        <Button
          key={o.id}
          kind={value === o.id ? "secondary" : "ghost"}
          size="sm"
          active={value === o.id}
          aria-pressed={value === o.id}
          disabled={disabled && o.id === "smart"}
          onClick={() => onChange(o.id)}
        >
          {t(o.labelKey)}
        </Button>
      ))}
    </div>
  );
}
