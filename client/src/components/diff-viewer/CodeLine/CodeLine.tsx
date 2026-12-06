/* CodeLine — one rendered diff line: gutter number, +/- sign, text, plus the
   hover "+" affordance, any anchored comment threads, and an inline composer. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { SEV } from "@devdigest/ui";
import type { FindingRecord } from "@devdigest/shared";
import { FindingCard } from "@/components/finding-card";
import { commentTargetFor, type CommentThread, type DiffCommentApi, cs } from "../comments";
import { type Line } from "../helpers";
import { topSeverity, type DiffFindingApi } from "../smart-diff";
import { s, lineRowFor, lineSignFor, findingBarFor } from "../styles";
import { LineFindingLabel } from "../FindingMarks";
import { CommentThreadView } from "../CommentThreadView";
import { InlineComposer } from "../InlineComposer";

const NO_FINDINGS: FindingRecord[] = [];

export function CodeLine({
  ln,
  path,
  threads,
  commenting,
  lineFindings = NO_FINDINGS,
  findings,
  highlighted = false,
}: {
  ln: Line;
  path: string;
  threads: CommentThread[];
  commenting?: DiffCommentApi;
  /** Review findings anchored to this line. */
  lineFindings?: FindingRecord[];
  findings?: DiffFindingApi;
  /** This line is the deep-link target (briefly highlighted). */
  highlighted?: boolean;
}) {
  const t = useTranslations("shell.diffViewer");
  const [hover, setHover] = React.useState(false);
  const [composing, setComposing] = React.useState(false);

  if (ln.kind === "hunk") {
    return (
      <div className="mono" style={s.hunk}>
        {ln.text}
      </div>
    );
  }

  const sign = ln.kind === "add" ? "+" : ln.kind === "del" ? "−" : "";
  const target = commenting?.canComment ? commentTargetFor(ln) : null;
  const showAdd = hover && !!target && !composing;
  const topSev = topSeverity(lineFindings);
  // The bar spans the line and the finding cards under it.
  const wrapStyle = topSev ? { ...cs.rowWrap, ...findingBarFor(SEV[topSev].c) } : cs.rowWrap;
  // New-side anchor for deep links (added and context lines only).
  const newLine = ln.kind === "del" ? undefined : ln.newNo;

  return (
    <div
      style={newLine === undefined ? wrapStyle : { ...wrapStyle, ...s.lineAnchor }}
      data-new-line={newLine}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
    >
      <div style={highlighted ? { ...lineRowFor(ln.kind), ...s.lineHighlight } : lineRowFor(ln.kind)}>
        <span className="mono tnum" style={{ ...s.lineNo, position: "relative" }}>
          {showAdd && target && (
            <button
              type="button"
              title={t("addComment")}
              aria-label={t("addComment")}
              onClick={() => setComposing(true)}
              style={cs.addBtn}
            >
              +
            </button>
          )}
          {ln.newNo ?? ln.oldNo ?? ""}
        </span>
        <span className="mono" style={lineSignFor(ln.kind)}>
          {sign}
        </span>
        <span className="mono" style={s.lineText}>
          {ln.text || " "}
        </span>
        {topSev && <LineFindingLabel severity={topSev} />}
      </div>

      {commenting &&
        commenting.showComments &&
        threads.map((th) => (
          <CommentThreadView key={th.rootId} thread={th} commenting={commenting} path={path} />
        ))}

      {findings && findings.show && lineFindings.length > 0 && (
        <div style={cs.thread}>
          {lineFindings.map((f) => (
            <FindingCard
              key={f.id}
              f={f}
              defaultExpanded
              pending={findings.pendingId === f.id}
              onAction={(action) => findings.onAction(f, action)}
              repoFullName={findings.repoFullName}
              headSha={findings.headSha}
            />
          ))}
        </div>
      )}

      {commenting && composing && target && (
        <InlineComposer
          commenting={commenting}
          path={path}
          line={target.line}
          side={target.side}
          onClose={() => setComposing(false)}
        />
      )}
    </div>
  );
}
