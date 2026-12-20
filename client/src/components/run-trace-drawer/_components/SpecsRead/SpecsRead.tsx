/* SpecsRead — the "Specs read" value of the trace Configuration section. A trace with
   `project_docs` lists each doc: injected ones with their token cost, skipped ones with
   the reason. A trace stored before the feature lists `specs_read` paths as before. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import type { RunTrace } from "@devdigest/shared";
import { s } from "../../styles";

export function SpecsRead({ trace }: { trace: RunTrace }) {
  const t = useTranslations("runs");
  const docs = trace.project_docs;

  if (docs) {
    if (docs.length === 0) return <span style={s.specsNone}>{t("trace.config.none")}</span>;
    return (
      <div style={s.specsList}>
        {docs.map((d) => (
          <div key={`${d.origin.kind}:${d.origin.skill_name ?? ""}:${d.path}`} data-testid="spec-doc" style={s.specDoc}>
            <span className="mono" style={s.spec}>
              {d.path}
            </span>
            <span style={s.spec}>
              {d.status === "injected"
                ? t("trace.config.specTokens", { count: d.tokens })
                : t(`trace.config.docStatus.${d.status}`)}
            </span>
            {d.origin.kind === "skill" && d.origin.skill_name && (
              <span style={s.spec}>{t("trace.config.fromSkill", { name: d.origin.skill_name })}</span>
            )}
            {d.changed_in_pr && <span style={s.spec}>{t("trace.config.changedInPr")}</span>}
          </div>
        ))}
      </div>
    );
  }

  return (
    <div style={s.specsWrap}>
      {trace.specs_read.length === 0 ? (
        <span style={s.specsNone}>{t("trace.config.none")}</span>
      ) : (
        trace.specs_read.map((sp, i) => (
          <span key={i} className="mono" style={s.spec}>
            {sp}
          </span>
        ))
      )}
    </div>
  );
}
