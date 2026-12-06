/* FileGroup — one role group of the smart diff: a collapsible header (dot, label,
   description, files-with-findings counter, file count) and its FileCards. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Icon } from "@devdigest/ui";
import type { PrFile, SmartDiffRole } from "@devdigest/shared";
import { DEFAULT_COLLAPSED_ROLES, ROLE_DOT_COLOR } from "../constants";
import type { DiffCommentApi } from "../comments";
import { dotFor, s, chevronFor } from "../styles";
import { groupFindingFileCount, findingsByPath, type DiffFindingApi } from "../smart-diff";
import type { DiffNavTarget } from "../helpers";
import { FileCard } from "../FileCard";

export function FileGroup({
  role,
  files,
  commenting,
  findings,
  target,
}: {
  role: SmartDiffRole;
  files: PrFile[];
  commenting?: DiffCommentApi;
  findings?: DiffFindingApi;
  /** Deep-link target; a group that contains its file is forced open. */
  target?: DiffNavTarget | null;
}) {
  const t = useTranslations("prReview.smartDiff");
  const [open, setOpen] = React.useState(!DEFAULT_COLLAPSED_ROLES.includes(role));
  const forceOpen = !!target && files.some((f) => f.path === target.file);
  const targetFile = target?.file;
  const targetLine = target?.line;
  // Syncs the DOM state with the URL target; the user can still collapse it afterwards.
  React.useEffect(() => {
    if (forceOpen) setOpen(true);
  }, [forceOpen, targetFile, targetLine]);
  const findingFiles = findings
    ? groupFindingFileCount(files, findingsByPath(findings.findings))
    : 0;

  return (
    <div style={s.groupWrap}>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        style={s.groupHeader}
      >
        <Icon.ChevronRight size={13} style={chevronFor(open)} />
        <span aria-hidden style={dotFor(ROLE_DOT_COLOR[role])} />
        <span style={s.groupLabel}>{t(`${role}Label`)}</span>
        <span style={s.groupDesc}>{t(`${role}Description`)}</span>
        {findingFiles > 0 && (
          <span style={s.groupFindingCount} aria-label={t("findingFiles", { count: findingFiles })}>
            <span aria-hidden style={dotFor("var(--warn)", 6)} />
            {findingFiles}
          </span>
        )}
        <span style={s.groupCount}>{t("filesCount", { count: files.length })}</span>
      </button>
      {open && (
        <div style={s.groupList}>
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
        </div>
      )}
    </div>
  );
}
