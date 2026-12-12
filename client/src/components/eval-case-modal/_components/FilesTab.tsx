/* FilesTab — the files of the case diff with additions and deletions. Read only: the paths
   come from untrusted diff text and render as plain text nodes. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { parseDiffFiles } from "../diff-files";
import { s } from "../styles";

export function FilesTab({ diff }: { diff: string }) {
  const t = useTranslations("eval.caseModal");
  const files = React.useMemo(() => parseDiffFiles(diff), [diff]);
  if (files.length === 0) return <div style={s.hint}>{t("filesEmpty")}</div>;
  return (
    <ul style={s.fileList} aria-label={t("filesHeading")}>
      {files.map((f, i) => (
        <li key={`${i}:${f.path}`} style={s.fileRow}>
          <span className="mono" style={s.filePath}>
            {f.path}
          </span>
          <span style={s.fileStat}>{t("fileStat", { additions: f.additions, deletions: f.deletions })}</span>
        </li>
      ))}
    </ul>
  );
}
