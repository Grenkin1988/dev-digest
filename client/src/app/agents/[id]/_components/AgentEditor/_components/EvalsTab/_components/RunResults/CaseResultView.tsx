/* CaseResultView — one case result of a run: the expectation items vs the
   findings the agent kept, which pairs matched, and every dropped finding with
   its grounding reason (AC-32). All text comes from the model, a user or a diff,
   so it renders as plain text. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import type { EvalCaseResultDto } from "@devdigest/shared";
import { formatSpan } from "../../helpers";
import { s } from "./styles";

export function CaseResultView({ result }: { result: EvalCaseResultDto }) {
  const t = useTranslations("eval.evalsTab");
  return (
    <div style={s.detail} data-testid="case-result">
      {result.error && <div style={s.error}>{t("caseError", { error: result.error })}</div>}

      <div>
        <h4 style={s.h4}>{t("expectedHeading")}</h4>
        {result.expectation.length === 0 ? (
          <div style={s.muted}>{t("noExpected")}</div>
        ) : (
          <ol style={s.list}>
            {result.expectation.map((item, i) => (
              <li key={i}>
                {item.kind === "must_find" ? t("kindMustFind") : t("kindMustNotFlag")} ·{" "}
                <span className="mono">{formatSpan(item.file, item.start_line, item.end_line)}</span>
                {item.title ? ` · ${item.title}` : ""}
              </li>
            ))}
          </ol>
        )}
      </div>

      <div>
        <h4 style={s.h4}>{t("actualHeading")}</h4>
        {result.kept.length === 0 ? (
          <div style={s.muted}>{t("noKept")}</div>
        ) : (
          <ol style={s.list}>
            {result.kept.map((f, i) => (
              <li key={i}>
                {f.severity} · {f.category} · <span className="mono">{formatSpan(f.file, f.start_line, f.end_line)}</span> · {f.title}
                <div style={s.rationale}>{f.rationale}</div>
              </li>
            ))}
          </ol>
        )}
      </div>

      <div>
        <h4 style={s.h4}>{t("matchesHeading")}</h4>
        {result.matches.length === 0 ? (
          <div style={s.muted}>{t("noMatches")}</div>
        ) : (
          <ul style={s.list}>
            {result.matches.map((m, i) => (
              <li key={i}>{t("matchPair", { item: m.item_index + 1, finding: m.finding_index + 1 })}</li>
            ))}
          </ul>
        )}
      </div>

      <div>
        <h4 style={s.h4}>{t("droppedHeading")}</h4>
        {result.dropped.length === 0 ? (
          <div style={s.muted}>{t("noDropped")}</div>
        ) : (
          <ul style={s.list}>
            {result.dropped.map((d, i) => (
              <li key={i}>
                <span className="mono">{formatSpan(d.finding.file, d.finding.start_line, d.finding.end_line)}</span> · {d.finding.title}
                <div style={s.reason}>{t("droppedReason", { reason: d.reason })}</div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
