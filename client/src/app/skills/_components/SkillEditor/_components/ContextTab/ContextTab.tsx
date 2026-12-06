/* Context tab of the skill editor: the repo docs attached to this skill, in order, for
   the active repository. Any agent that uses the skill inherits them for that repo.
   Every change is saved at once (PUT replaces the list). */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Badge, EmptyState, ErrorState, Skeleton } from "@devdigest/ui";
import type { Skill } from "@devdigest/shared";
import { ApiError } from "@/lib/api";
import { useDocPicker, useSaveSkillContext, useSkillContext } from "@/lib/hooks/project-context";
import { useActiveRepo } from "@/lib/repo-context";
import { useToast } from "@/lib/toast";
import { ContextDocPicker, DocPreview, NoRepoState, effectiveTokens, offendingPaths } from "@/components/project-context";
import { serializeAttached } from "./helpers";
import { s } from "./styles";

export function ContextTab({ skill }: { skill: Skill }) {
  const t = useTranslations("skills");
  const tc = useTranslations("context");
  const toast = useToast();
  const { repoId, activeRepo, reposLoaded } = useActiveRepo();
  const ctx = useSkillContext(skill.id, repoId);
  const picker = useDocPicker(repoId);
  const save = useSaveSkillContext(skill.id, repoId);

  if (!reposLoaded) return <Skeleton height={160} />;
  if (!repoId || !activeRepo) return <NoRepoState />;
  if (ctx.isLoading) return <Skeleton height={160} />;
  if (ctx.isError || !ctx.data) {
    return <ErrorState title={tc("tab.loadError")} onRetry={() => ctx.refetch()} />;
  }
  if (ctx.data.state === "not_available") {
    return <EmptyState icon="GitBranch" title={tc("notCloned")} />;
  }

  const { attached } = ctx.data;
  const onSave = (paths: string[]) =>
    save.mutate(paths, {
      onError: (err) => {
        const bad = err instanceof ApiError ? offendingPaths(err.details) : [];
        toast.error(bad.length ? tc("tab.saveInvalid", { paths: bad.join(", ") }) : tc("tab.saveFailed"));
      },
    });

  return (
    <div style={s.wrap}>
      <div style={s.header}>
        <h2 style={s.h2}>{t("context.title")}</h2>
        <Badge color="var(--accent)" bg="var(--accent-bg)">
          {t("context.attachedCount", { count: attached.length })}
        </Badge>
        <span style={s.repo}>{tc("tab.repo", { name: activeRepo.full_name })}</span>
      </div>
      <p style={s.hint}>{t("context.inheritance")}</p>

      <ContextDocPicker
        attached={attached}
        onSave={onSave}
        q={picker.q}
        onQChange={picker.setQ}
        previewPath={picker.previewPath}
        onPreviewChange={picker.setPreviewPath}
        source={{
          data: picker.list.data,
          isLoading: picker.list.isLoading,
          isError: picker.list.isError,
          onRetry: () => picker.list.refetch(),
          serverFiltered: picker.serverFiltered,
        }}
      >
        {picker.previewPath && (
          <DocPreview
            path={picker.previewPath}
            content={picker.preview.data?.content}
            isLoading={picker.preview.isLoading}
            isError={picker.preview.isError}
            errorMessage={picker.preview.error instanceof ApiError ? picker.preview.error.message : undefined}
            onRetry={() => picker.preview.refetch()}
          />
        )}
      </ContextDocPicker>

      {attached.length > 0 && (
        <div style={s.serializes} data-testid="serializes-as">
          <div style={s.serializesTitle}>{t("context.serializesAs")}</div>
          <pre className="mono" style={s.pre}>
            {serializeAttached(attached)}
          </pre>
        </div>
      )}
      <div style={s.footer}>{t("context.tokens", { count: effectiveTokens(attached) })}</div>
    </div>
  );
}
