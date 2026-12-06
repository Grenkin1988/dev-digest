"use client";

import React from "react";
import { useTranslations } from "next-intl";
import type { BriefRisk } from "@devdigest/shared";
import { sortRisks } from "../../helpers";
import { RiskItem } from "../RiskItem";

const listStyle: React.CSSProperties = {
  margin: 0,
  padding: 0,
  listStyle: "none",
  display: "flex",
  flexDirection: "column",
  gap: 8,
};
const mutedStyle: React.CSSProperties = { fontSize: 13, color: "var(--text-muted)", margin: 0 };

/** The brief's risks, highest severity first; a friendly line when there are none. */
export function RiskList({ risks, base }: { risks: readonly BriefRisk[]; base: string }) {
  const t = useTranslations("brief");
  if (risks.length === 0) return <p style={mutedStyle}>{t("noRisks")}</p>;
  return (
    <ul style={listStyle}>
      {sortRisks(risks).map((risk, i) => (
        <RiskItem key={`${risk.refs[0]?.file ?? ""}#${i}`} risk={risk} base={base} />
      ))}
    </ul>
  );
}
