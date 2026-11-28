/* FindingMarks — the small severity cues the diff shows for review findings:
   a dot on the file header and a text label on an anchored line. Colour is never
   the only signal (aria-label / visible text). */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { SEV } from "@devdigest/ui";
import type { CounterSeverity } from "@/components/severity-counters";
import { SEVERITY_LINE_LABEL_KEY } from "../constants";
import { dotFor, lineLabelFor } from "../styles";

/** Dot after the file path: this file has review findings. */
export function FileFindingDot({ severity }: { severity: CounterSeverity }) {
  const t = useTranslations("prReview.smartDiff");
  return (
    <span
      role="img"
      aria-label={t("fileHasFindings")}
      title={t("fileHasFindings")}
      style={dotFor(SEV[severity].c)}
    />
  );
}

/** Right-hand label of an anchored line ("blocker" / "warning" / "suggestion"). */
export function LineFindingLabel({ severity }: { severity: CounterSeverity }) {
  const t = useTranslations("prReview.smartDiff");
  return (
    <span className="mono" style={lineLabelFor(SEV[severity].c)}>
      {t(SEVERITY_LINE_LABEL_KEY[severity])}
    </span>
  );
}
