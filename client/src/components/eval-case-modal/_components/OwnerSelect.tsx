/* OwnerSelect — the owner agent of a case made from a finding. Preselected from
   the review's agent; the user must pick one when the review has none (AC-5). */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { useAgents } from "@/lib/hooks/agents";
import { s } from "../styles";

export function OwnerSelect({ value, onChange }: { value: string; onChange: (id: string) => void }) {
  const t = useTranslations("eval");
  const { data: agents } = useAgents();
  return (
    <select
      value={value}
      aria-label={t("caseModal.ownerAgent")}
      onChange={(e) => onChange(e.target.value)}
      style={s.select}
    >
      <option value="">{t("caseModal.ownerPlaceholder")}</option>
      {(agents ?? []).map((a) => (
        <option key={a.id} value={a.id}>
          {a.name}
        </option>
      ))}
    </select>
  );
}
