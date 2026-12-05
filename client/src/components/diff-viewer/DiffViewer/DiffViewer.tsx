/* DiffViewer — basic GitHub-style unified diff viewer. Renders real PrFile.patch
   (unified-diff text from the F1 API) as collapsible FileCards: a flat list, or
   (when `groups` is given) role groups in the server's order.
   Optional inline comments (Files changed tab): hover a line → "+" → comment,
   posted live to GitHub; existing GitHub review comments render inline.
   Optional review findings: dot on the file, bar + label on the line, card under it.
   Findings on files the diff doesn't contain are listed after it. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import type { SmartDiffGroup } from "@devdigest/shared";
import type { PrFile } from "@/lib/types";
import { type DiffCommentApi } from "../comments";
import type { DiffNavTarget } from "../helpers";
import { findingsOutsideFiles, groupFilesByRole, type DiffFindingApi } from "../smart-diff";
import { s } from "../styles";
import { FileCard } from "../FileCard";
import { FileGroup } from "../FileGroup";
import { OutdatedFindings } from "../OutdatedFindings";

export function DiffViewer({
  files,
  commenting,
  groups,
  findings,
  target,
}: {
  files: PrFile[];
  commenting?: DiffCommentApi;
  groups?: SmartDiffGroup[];
  findings?: DiffFindingApi;
  /** Deep-link target (`?file` / `?line`): its group and card open, scroll and highlight. */
  target?: DiffNavTarget | null;
}) {
  const t = useTranslations("shell");
  const grouped = React.useMemo(
    () => (groups && files ? groupFilesByRole(files, groups) : null),
    [files, groups],
  );
  const orphans = React.useMemo(
    () => (findings ? findingsOutsideFiles(findings.findings, files ?? []) : []),
    [findings, files],
  );
  const orphanBlock =
    findings && findings.show ? <OutdatedFindings findings={orphans} api={findings} scope="diff" /> : null;

  if (!files || files.length === 0) {
    return (
      <div style={s.list}>
        <div style={s.empty}>{t("diffViewer.noChangedFiles")}</div>
        {orphanBlock}
      </div>
    );
  }
  if (grouped) {
    return (
      <div style={s.list}>
        {grouped.map((g) => (
          <FileGroup
            key={g.role}
            role={g.role}
            files={g.files}
            commenting={commenting}
            findings={findings}
            target={target}
          />
        ))}
        {orphanBlock}
      </div>
    );
  }
  return (
    <div style={s.list}>
      {files.map((f) => (
        <FileCard
          key={f.path}
          file={f}
          commenting={commenting}
          findings={findings}
          isTarget={target?.file === f.path}
          targetLine={target?.file === f.path ? target.line : null}
        />
      ))}
      {orphanBlock}
    </div>
  );
}
