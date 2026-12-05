"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { SectionLabel, Button } from "@devdigest/ui";
import type { FindingRecord, PrFile, FindingActionKind } from "@devdigest/shared";
import {
  DiffViewer,
  diffTotals,
  type DiffCommentApi,
  type DiffFindingApi,
  type DiffNavTarget,
} from "@/components/diff-viewer";
import { activeLatestFindings, latestReviewPerAgent } from "@/components/severity-counters";
import { usePrComments, useCreatePrComment, usePrReviews, useFindingAction } from "@/lib/hooks/reviews";
import { useSmartDiff } from "@/lib/hooks/smart-diff";
import { notify } from "@/lib/toast";
import { OrderToggle, type DiffOrder } from "./_components/OrderToggle";
import { s } from "./styles";

interface DiffTabProps {
  prId: string | null;
  files: PrFile[];
  /** Inline commenting is offered only on open PRs (GitHub rejects otherwise). */
  canComment?: boolean;
  /** For the "view on GitHub" links of finding cards. */
  repoFullName?: string | null;
  headSha?: string | null;
  /** Deep-link target from `?file` / `?line` (a PR Brief link): open, scroll to, highlight. */
  target?: DiffNavTarget | null;
}

/** Own component so the `brief` messages are read only when the notice shows. */
function FileNotInDiffNotice() {
  const t = useTranslations("brief.diffNav");
  return (
    <div role="status" style={s.targetNotice}>
      {t("fileNotInDiff")}
    </div>
  );
}

export function DiffTab({ prId, files, canComment, repoFullName, headSha, target }: DiffTabProps) {
  const t = useTranslations("prReview.smartDiff");
  const { data: comments } = usePrComments(prId);
  const { data: reviews } = usePrReviews(prId);
  const smartDiff = useSmartDiff(prId);
  const findingAction = useFindingAction();
  const create = useCreatePrComment(prId);
  // Comments and findings are visible on open; the toggle hides them.
  const [showComments, setShowComments] = React.useState(true);
  const [order, setOrder] = React.useState<DiffOrder>("smart");

  const findings = React.useMemo(() => activeLatestFindings(reviews ?? []), [reviews]);
  // Only claim "not run yet" once reviews have loaded, or it flashes on PRs that have reviews.
  const reviewNotRun = reviews !== undefined && latestReviewPerAgent(reviews).length === 0;
  const toggleCount = (comments?.length ?? 0) + findings.length;
  const totals = diffTotals(files);
  const targetMissing = !!target && !files.some((f) => f.path === target.file);

  const commenting: DiffCommentApi = {
    comments: comments ?? [],
    canComment: !!canComment && !!prId,
    showComments,
    posting: create.isPending,
    onSubmit: async (input) => {
      try {
        const res = await create.mutateAsync(input);
        setShowComments(true); // a just-posted comment shouldn't stay hidden
        return res;
      } catch (err) {
        notify.error(err instanceof Error ? err.message : t("commentPostFailed"));
        throw err;
      }
    },
  };

  const findingApi: DiffFindingApi = {
    findings,
    show: showComments,
    pendingId: findingAction.isPending ? findingAction.variables?.findingId : null,
    onAction: (f: FindingRecord, action: FindingActionKind) =>
      findingAction.mutate({ findingId: f.id, action, prId: prId ?? undefined }),
    repoFullName,
    headSha,
  };

  // While loading, or if the grouping failed, fall back to the flat list.
  // The title follows what is rendered (`groups`, below). The toggle keeps the user's choice
  // while the grouping is still loading (it is about to apply), but falls back to "original"
  // once the grouping has failed, because the flat list is then all there is.
  const effectiveOrder: DiffOrder = smartDiff.isError ? "original" : order;
  const groups = effectiveOrder === "smart" ? smartDiff.data?.groups : undefined;

  return (
    <section>
      <SectionLabel
        icon="Code"
        right={
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            {reviewNotRun && <span>{t("reviewNotRun")}</span>}
            <OrderToggle value={effectiveOrder} onChange={setOrder} disabled={smartDiff.isError} />
            {toggleCount > 0 && (
              <Button
                kind="ghost"
                size="sm"
                icon={showComments ? "EyeOff" : "Eye"}
                onClick={() => setShowComments((v) => !v)}
              >
                {t(showComments ? "hideComments" : "showComments", { count: toggleCount })}
              </Button>
            )}
          </div>
        }
      >
        {t(groups ? "reviewerOrdered" : "filesChanged")} · {t("summary", totals)}
      </SectionLabel>
      {targetMissing && <FileNotInDiffNotice />}
      <DiffViewer
        files={files}
        commenting={commenting}
        groups={groups}
        findings={findingApi}
        target={target}
      />
    </section>
  );
}
