/* Context tab of the agent editor: the repo docs attached to this agent, in order,
   for the active repository. Every change is saved at once (PUT replaces the list).
   Docs brought in by the agent's enabled skills are listed read-only below. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Badge, EmptyState, ErrorState, Skeleton } from "@devdigest/ui";
import type { Agent } from "@devdigest/shared";
import { ApiError } from "@/lib/api";
import { useAgentContext, useDocPicker, useProjectDocs, useSaveAgentContext } from "@/lib/hooks/project-context";
import { useActiveRepo } from "@/lib/repo-context";
import { useToast } from "@/lib/toast";
import {
  CONTEXT_BUDGET_TOKENS,
  ContextDocPicker,
  DocPreview,
  NoRepoState,
  effectiveTokens,
  offendingPaths,
  splitPath,
} from "@/components/project-context";
import { s } from "./styles";

export function ContextTab({ agent }: { agent: Agent }) {
  const t = useTranslations("agents");
  const tc = useTranslations("context");
  const toast = useToast();
  const { repoId, activeRepo, reposLoaded } = useActiveRepo();
  const ctx = useAgentContext(agent.id, repoId);
  const docs = useProjectDocs(repoId, "");
  const picker = useDocPicker(repoId);
  const save = useSaveAgentContext(agent.id, repoId);

  if (!reposLoaded) return <Skeleton height={160} />;
  if (!repoId || !activeRepo) return <NoRepoState />;
  if (ctx.isLoading) return <Skeleton height={160} />;
  if (ctx.isError || !ctx.data) {
    return <ErrorState title={tc("tab.loadError")} onRetry={() => ctx.refetch()} />;
  }
  if (ctx.data.state === "not_available") {
    return <EmptyState icon="GitBranch" title={tc("notCloned")} />;
  }

  const { attached, inherited } = ctx.data;
  const total = docs.data?.state === "available" ? docs.data.total : attached.length;
  const used = effectiveTokens(attached, inherited);
  const over = used > CONTEXT_BUDGET_TOKENS;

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
          {t("context.attachedOf", { attached: attached.length, total })}
        </Badge>
        <span style={s.repo}>{tc("tab.repo", { name: activeRepo.full_name })}</span>
      </div>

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

      {inherited.some((g) => g.docs.length > 0) && (
        <section aria-label={tc("tab.inheritedTitle")}>
          <h3 style={s.inheritedTitle}>{tc("tab.inheritedTitle")}</h3>
          {inherited.flatMap((g) =>
            g.docs.map((d) => (
              <div key={`${g.skill_id}:${d.path}`} style={s.inheritedRow} data-testid="inherited-doc">
                <span className="mono">{splitPath(d.path).name}</span>
                <span className="mono">{splitPath(d.path).folder}</span>
                {d.tokens != null && <span>{tc("picker.tokens", { count: d.tokens })}</span>}
                <span>{tc("tab.inheritedFrom", { skill: g.skill_name })}</span>
              </div>
            )),
          )}
        </section>
      )}

      <div style={s.footer(over)} data-testid="context-budget" data-over={over}>
        {tc("tab.budget", { used, budget: CONTEXT_BUDGET_TOKENS })}
      </div>
      {over && <p style={s.note}>{tc("tab.overBudget", { budget: CONTEXT_BUDGET_TOKENS })}</p>}
      <p style={s.note}>{tc("tab.untrustedNote")}</p>
    </div>
  );
}
