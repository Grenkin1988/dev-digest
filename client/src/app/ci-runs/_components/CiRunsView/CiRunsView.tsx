/* CiRunsView — /ci-runs: the latest ingested CI runs. Refreshes from GitHub once on mount and on
   the Refresh button; rows stay visible while it runs. Repos that could not be read are listed in
   a banner. Server state comes only from the CI hooks. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Button, EmptyState, ErrorState, Skeleton } from "@devdigest/ui";
import { AppShell } from "@/components/app-shell";
import { CiRunsTable } from "@/components/ci-runs-table";
import { useCiRuns, useRefreshCiRuns } from "@/lib/hooks/ci";
import { s } from "./styles";

export function CiRunsView() {
  const t = useTranslations("ci.runs");
  const tp = useTranslations("ci.page");
  const { data, isLoading, isError, refetch } = useCiRuns();
  const refresh = useRefreshCiRuns();
  const { mutate: refreshRuns } = refresh;

  // Pull new workflow runs from GitHub once when the screen opens (the ref also stops the
  // StrictMode dev double-run from refreshing twice).
  const startedRef = React.useRef(false);
  React.useEffect(() => {
    if (startedRef.current) return;
    startedRef.current = true;
    refreshRuns();
  }, [refreshRuns]);

  const failedRepos = refresh.data?.failed_repos ?? [];

  return (
    <AppShell crumb={[{ label: tp("crumb") }]}>
      <div style={{ padding: "36px 40px 44px" }}>
        <div style={s.wrap}>
          <div style={s.header}>
            <div style={s.headText}>
              <h1 style={s.h1}>{t("title")}</h1>
              <p style={s.subtitle}>{t("subtitle")}</p>
            </div>
            <Button
              kind="secondary"
              icon="RefreshCw"
              disabled={refresh.isPending}
              onClick={() => refreshRuns()}
            >
              {refresh.isPending ? t("refreshing") : t("refresh")}
            </Button>
          </div>

          {failedRepos.length > 0 && (
            <div role="alert" style={s.banner}>
              {t("failedBanner", { repos: failedRepos.join(", ") })}
            </div>
          )}

          {isLoading ? (
            <div aria-busy="true">
              <Skeleton height={140} />
            </div>
          ) : isError || !data ? (
            <ErrorState title={t("loadError")} onRetry={() => refetch()} />
          ) : data.length === 0 ? (
            <EmptyState icon="Workflow" title={t("emptyTitle")} body={t("emptyBody")} />
          ) : (
            <CiRunsTable runs={data} />
          )}
        </div>
      </div>
    </AppShell>
  );
}
