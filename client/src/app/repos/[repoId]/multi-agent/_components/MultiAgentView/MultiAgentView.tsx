/* MultiAgentView — the Multi-Agent Review screen (/repos/:repoId/multi-agent):
   Configure run without `run`, otherwise the results of that multi-run. */
"use client";

import { useTranslations } from "next-intl";
import { AppShell } from "@/components/app-shell";
import { RepoNotFound } from "@/components/repo-not-found";
import { useRepoNotFound } from "@/lib/repo-context";
import { ConfigureRun } from "../ConfigureRun";
import { MultiRunResults } from "../MultiRunResults";
import { useMultiAgentParams } from "./useMultiAgentParams";
import { s } from "./styles";

export function MultiAgentView({ repoId }: { repoId: string }) {
  const t = useTranslations("multiAgent");
  const repoNotFound = useRepoNotFound(repoId);
  const { run, view, pr, setView } = useMultiAgentParams();

  const crumb = run
    ? [{ label: t("breadcrumb.root") }]
    : [{ label: t("breadcrumb.root"), href: `/repos/${repoId}/multi-agent` }, { label: t("breadcrumb.configure") }];

  return (
    <AppShell crumb={crumb}>
      <div style={s.page}>
        {repoNotFound ? (
          <RepoNotFound />
        ) : run ? (
          <MultiRunResults repoId={repoId} runId={run} view={view} onViewChange={setView} />
        ) : (
          <ConfigureRun key={pr ?? "none"} repoId={repoId} initialPrNumber={pr} />
        )}
      </div>
    </AppShell>
  );
}
