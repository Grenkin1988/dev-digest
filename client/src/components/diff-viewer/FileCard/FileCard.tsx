/* FileCard — one collapsible file in the diff: header (path, findings dot, +/- stat,
   comment count) and, when open, its parsed lines plus any outdated comments and
   review findings that aren't on a diff line. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Icon } from "@devdigest/ui";
import type { PrFile } from "@/lib/types";
import { AUTO_EXPAND_MAX_LINES, TARGET_HIGHLIGHT_MS } from "../constants";
import { lineInRendered, parsePatch, type Line } from "../helpers";
import {
  buildThreads,
  keysForLine,
  partitionThreads,
  type CommentThread,
  type DiffCommentApi,
} from "../comments";
import { findingsForFile, findingsOnLine, partitionFindings, topSeverity, type DiffFindingApi } from "../smart-diff";
import { s, chevronFor } from "../styles";
import { CodeLine } from "../CodeLine";
import { OutdatedComments } from "../OutdatedComments";
import { OutdatedFindings } from "../OutdatedFindings";
import { FileFindingDot } from "../FindingMarks";

/** Threads anchored to a given parsed line (RIGHT=new, LEFT=old). */
function threadsForLine(ln: Line, matched: Map<string, CommentThread[]>): CommentThread[] {
  if (matched.size === 0) return [];
  const out: CommentThread[] = [];
  for (const key of keysForLine(ln)) {
    const list = matched.get(key);
    if (list) out.push(...list);
  }
  return out;
}

/** Own component so the `brief` messages are read only when the notice shows. */
function LineOutsideNotice({ line }: { line: number }) {
  const t = useTranslations("brief.diffNav");
  return (
    <div role="status" style={s.targetNotice}>
      {t("lineOutside", { line })}
    </div>
  );
}

export function FileCard({
  file,
  commenting,
  findings,
  isTarget = false,
  targetLine = null,
}: {
  file: PrFile;
  commenting?: DiffCommentApi;
  findings?: DiffFindingApi;
  /** This file is the deep-link target: open, scroll to and highlight it. */
  isTarget?: boolean;
  /** New-side line of the target to scroll to and highlight (null = the whole card). */
  targetLine?: number | null;
}) {
  const t = useTranslations("shell");
  const [open, setOpen] = React.useState(
    (file.additions ?? 0) + (file.deletions ?? 0) <= AUTO_EXPAND_MAX_LINES
  );
  const [highlight, setHighlight] = React.useState(false);
  const cardRef = React.useRef<HTMLDivElement>(null);
  const scrolledFor = React.useRef<string | null>(null);
  const lines = React.useMemo(() => parsePatch(file.patch), [file.patch]);
  const lineMissing = isTarget && targetLine !== null && !lineInRendered(lines, targetLine);

  // A new target opens the card and starts the ~2 s highlight (timer cleaned up).
  React.useEffect(() => {
    if (!isTarget) {
      scrolledFor.current = null;
      return;
    }
    setOpen(true);
    setHighlight(true);
    const timer = setTimeout(() => setHighlight(false), TARGET_HIGHLIGHT_MS);
    return () => clearTimeout(timer);
  }, [isTarget, targetLine]);

  // Once the body is rendered, scroll the line (or the card) into view, once per target.
  React.useEffect(() => {
    if (!isTarget || !open) return;
    const key = `${file.path}:${targetLine ?? ""}`;
    if (scrolledFor.current === key) return;
    scrolledFor.current = key;
    const line =
      targetLine !== null && !lineMissing
        ? cardRef.current?.querySelector(`[data-new-line="${targetLine}"]`)
        : null;
    (line ?? cardRef.current)?.scrollIntoView?.({ block: "center" });
  }, [isTarget, open, targetLine, lineMissing, file.path]);

  // Group this file's comments into threads, then split into ones we can anchor
  // to a rendered line vs. "outdated" (GitHub dropped the line / it's not here).
  const comments = commenting?.comments;
  const { matched, outdated } = React.useMemo(() => {
    if (!comments) return { matched: new Map<string, CommentThread[]>(), outdated: [] };
    const fileThreads = buildThreads(comments.filter((c) => c.path === file.path));
    const renderedKeys = new Set<string>();
    for (const ln of lines) for (const k of keysForLine(ln)) renderedKeys.add(k);
    return partitionThreads(fileThreads, renderedKeys);
  }, [comments, file.path, lines]);

  // Same split for this file's review findings (anchored by RIGHT:start_line).
  const allFindings = findings?.findings;
  const fileFindings = React.useMemo(
    () => (allFindings ? findingsForFile(allFindings, file.path) : []),
    [allFindings, file.path],
  );
  const { matched: matchedFindings, unanchored } = React.useMemo(() => {
    const renderedKeys = new Set<string>();
    for (const ln of lines) for (const k of keysForLine(ln)) renderedKeys.add(k);
    return partitionFindings(fileFindings, renderedKeys);
  }, [fileFindings, lines]);
  const fileTop = topSeverity(fileFindings);

  const commentCount = commenting
    ? commenting.comments.filter((c) => c.path === file.path).length
    : 0;

  return (
    <div
      ref={cardRef}
      style={{
        ...s.fileCard,
        ...(isTarget ? s.fileCardTarget : null),
        ...(isTarget && highlight && (targetLine === null || lineMissing) ? s.fileCardHighlight : null),
      }}
      data-diff-target={isTarget ? "true" : undefined}
    >
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        style={s.fileHeaderBtn}
      >
        <Icon.ChevronRight size={13} style={chevronFor(open)} />
        <Icon.FileText size={14} style={s.fileIcon} />
        <span className="mono" style={s.filePath}>
          {file.path}
        </span>
        {fileTop && <FileFindingDot severity={fileTop} />}
        <span className="mono tnum" style={s.fileStat}>
          <span style={s.addText}>+{file.additions}</span>{" "}
          <span style={s.delText}>−{file.deletions}</span>
        </span>
        {commentCount > 0 && (
          <span style={s.commentCount}>
            <Icon.MessageSquare size={12} />
            {commentCount}
          </span>
        )}
      </button>
      {open && (
        <div style={s.fileBody}>
          {lineMissing && targetLine !== null && <LineOutsideNotice line={targetLine} />}
          {lines.length === 0 ? (
            <div style={s.noDiff}>{t("diffViewer.noDiffText")}</div>
          ) : (
            lines.map((ln, i) => (
              <CodeLine
                key={i}
                ln={ln}
                path={file.path}
                threads={threadsForLine(ln, matched)}
                commenting={commenting}
                lineFindings={findingsOnLine(ln, matchedFindings)}
                findings={findings}
                highlighted={
                  isTarget &&
                  highlight &&
                  targetLine !== null &&
                  ln.kind !== "del" &&
                  ln.newNo === targetLine
                }
              />
            ))
          )}
          {commenting && commenting.showComments && <OutdatedComments threads={outdated} />}
          {findings && findings.show && <OutdatedFindings findings={unanchored} api={findings} />}
        </div>
      )}
    </div>
  );
}
