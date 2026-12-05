/* PreviewPane — the right pane: header bar (file name, the single "Preview" segment,
   "Used by …") over the full-width rendered markdown. Shows a hint until a doc is chosen. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Icon } from "@devdigest/ui";
import type { ProjectDoc } from "@devdigest/shared";
import { DocPreview, splitPath } from "@/components/project-context";
import { s } from "./styles";

export function PreviewPane({
  doc,
  content,
  isLoading,
  isError,
  errorMessage,
  onRetry,
}: {
  doc: ProjectDoc | undefined;
  content: string | undefined;
  isLoading: boolean;
  isError: boolean;
  errorMessage?: string;
  onRetry: () => void;
}) {
  const t = useTranslations("context");
  if (!doc) {
    return (
      <div style={s.pane}>
        <div style={s.note}>{t("page.selectDoc")}</div>
      </div>
    );
  }
  return (
    <div style={s.pane}>
      <div style={s.header}>
        <span className="mono" style={s.name} title={doc.path}>
          {splitPath(doc.path).name}
        </span>
        <span style={s.segmented}>
          <span style={s.segment} aria-current="true">
            {t("page.preview")}
          </span>
        </span>
        <span style={s.usedBy} data-testid="used-by">
          <Icon.Users size={14} aria-hidden />
          {t("page.usedBy", { agents: doc.used_by.agents, skills: doc.used_by.skills })}
        </span>
      </div>
      <div style={s.body}>
        <DocPreview
          bare
          path={doc.path}
          content={content}
          isLoading={isLoading}
          isError={isError}
          errorMessage={errorMessage}
          onRetry={onRetry}
        />
      </div>
    </div>
  );
}
