"use client";

import { useParams, useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { Button } from "@devdigest/ui";
import { useLatestMultiRuns } from "@/lib/hooks/multi-agent";

/**
 * PR Detail header link back to this PR's newest multi-agent run (results page).
 * Renders nothing while loading, on error, or when the PR has no multi-run.
 */
export function LatestMultiRunLink({ prId }: { prId: string }) {
  const t = useTranslations("prReview.agentPicker");
  const router = useRouter();
  const { repoId } = useParams<{ repoId: string }>();
  const { data } = useLatestMultiRuns(prId);
  const latest = data?.[0];
  if (!latest) return null;

  return (
    <Button
      kind="ghost"
      size="sm"
      icon="History"
      title={t("latestRunTitle", { count: latest.agent_count })}
      onClick={() => router.push(`/repos/${repoId}/multi-agent?run=${latest.id}`)}
    >
      {t("latestRun")}
    </Button>
  );
}
