/* ProjectContextView — the Project Context screen (/repos/:repoId/context): a left panel
   (search roots, Refresh, doc tree, index status) and a right pane with the read-only
   markdown preview and how many agents/skills use the doc. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { EmptyState, ErrorState, Skeleton } from "@devdigest/ui";
import { AppShell } from "@/components/app-shell";
import { RepoNotFound } from "@/components/repo-not-found";
import { ApiError } from "@/lib/api";
import { useDocPreview, useProjectDocs } from "@/lib/hooks/project-context";
import { useActiveRepo, useRepoNotFound } from "@/lib/repo-context";
import { ContextPanel } from "./_components/ContextPanel";
import { DocTree } from "./_components/DocTree";
import { PreviewPane } from "./_components/PreviewPane";
import { groupByFolder } from "./helpers";
import { s } from "./styles";

export function ProjectContextView({ repoId }: { repoId: string }) {
  const t = useTranslations("context");
  const { activeRepo } = useActiveRepo();
  const repoNotFound = useRepoNotFound(repoId);
  const { data, isLoading, isError, refetch } = useProjectDocs(repoNotFound ? null : repoId, "");
  const [selected, setSelected] = React.useState<string | null>(null);
  const preview = useDocPreview(repoNotFound ? null : repoId, selected);

  const crumb = [
    ...(activeRepo ? [{ label: activeRepo.full_name, mono: true }] : []),
    { label: t("page.crumb") },
  ];
  if (repoNotFound) {
    return (
      <AppShell crumb={crumb}>
        <RepoNotFound />
      </AppShell>
    );
  }

  const available = data?.state === "available" ? data : null;
  const doc = available?.docs.find((d) => d.path === selected);

  let treeArea: React.ReactNode = null;
  let paneMessage: React.ReactNode = null;
  if (isLoading) treeArea = <Skeleton height={160} />;
  else if (isError || !data) treeArea = <ErrorState title={t("page.loadError")} onRetry={() => refetch()} />;
  else if (data.state === "not_available") paneMessage = <EmptyState icon="GitBranch" title={t("notCloned")} />;
  else if (data.docs.length === 0) {
    paneMessage = <EmptyState icon="FileText" title={t("empty", { roots: data.search_roots.join(", ") })} />;
  } else {
    treeArea = (
      <nav aria-label={t("page.tree")}>
        <DocTree nodes={groupByFolder(data.docs)} selected={selected} onSelect={setSelected} />
        {data.truncated && <div style={s.note}>{t("page.truncated", { shown: data.docs.length, total: data.total })}</div>}
      </nav>
    );
  }

  return (
    <AppShell crumb={crumb}>
      <div style={s.page}>
        <ContextPanel repoId={repoId} roots={available?.search_roots ?? []}>
          {treeArea}
        </ContextPanel>
        {paneMessage ? (
          <div style={s.centered}>{paneMessage}</div>
        ) : (
          <PreviewPane
            doc={doc}
            content={preview.data?.content}
            isLoading={preview.isLoading}
            isError={preview.isError}
            errorMessage={preview.error instanceof ApiError ? preview.error.message : undefined}
            onRetry={() => preview.refetch()}
          />
        )}
      </div>
    </AppShell>
  );
}
