/* hooks/reviews.ts — React Query + SSE hooks for the A2 reviewer.
   Run a review, stream RunEvents live, act on findings. */
"use client";

import React from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api, API_BASE } from "../api";
import { notify } from "../toast";
import { intentKeys, multiAgentKeys, pullKeys, reviewKeys, smartDiffKeys } from "./keys";
import type {
  FindingActionKind,
  PrReviewComment,
  ReviewRecord,
  ReviewRunResponse,
  RunEvent,
  RunSummary,
} from "@devdigest/shared";

// ---- Active (in-flight) runs — server-side source of truth ----
export interface ActiveRun {
  run_id: string;
  agent_id: string | null;
  agent_name: string | null;
  ran_at: string | null;
}

/** In-flight runs for a PR, from the server (agent_runs where status='running').
   Survives reloads/devices; polls while anything is running so it self-clears. */
export function usePrActiveRuns(prId: string | null | undefined) {
  return useQuery({
    queryKey: reviewKeys.activeRuns(prId),
    queryFn: () => api.get<ActiveRun[]>(`/pulls/${prId}/runs/active`),
    enabled: !!prId,
    refetchInterval: (query) => ((query.state.data?.length ?? 0) > 0 ? 4000 : false),
  });
}

// ---- Full run history for a PR (every agent_runs row, any status) ----
/** All runs for a PR — done, failed (with error), cancelled, running. Survives
   reload (DB-backed). Polls while anything is running so it self-updates. */
export function usePrRuns(prId: string | null | undefined) {
  return useQuery({
    queryKey: reviewKeys.runs(prId),
    queryFn: () => api.get<RunSummary[]>(`/pulls/${prId}/runs`),
    enabled: !!prId,
    refetchInterval: (query) =>
      (query.state.data ?? []).some((r) => r.status === "running") ? 4000 : false,
  });
}

// ---- Persisted reviews + findings for a PR ----
export function usePrReviews(
  prId: string | null | undefined,
  options: { enabled?: boolean } = {},
) {
  return useQuery({
    queryKey: reviewKeys.forPr(prId),
    queryFn: () => api.get<ReviewRecord[]>(`/pulls/${prId}/reviews`),
    enabled: !!prId && (options.enabled ?? true),
  });
}

/**
 * Everything a settled run (done, failed or cancelled) makes stale for a PR:
 * in-flight runs, run history, reviews/findings, the PR-level cost on the
 * Overview, and the severity counters on the PR list.
 */
export function useInvalidateAfterRun(prId: string | null | undefined) {
  const qc = useQueryClient();
  return React.useMemo(
    () => ({
      activeRuns: () => prId && qc.invalidateQueries({ queryKey: reviewKeys.activeRuns(prId) }),
      all: () => {
        if (!prId) return;
        for (const queryKey of [
          reviewKeys.activeRuns(prId),
          reviewKeys.runs(prId),
          reviewKeys.forPr(prId),
          // A run auto-derives the intent when it is absent.
          intentKeys.forPr(prId),
          // finding_lines of the smart diff follow the latest reviews.
          smartDiffKeys.forPr(prId),
          pullKeys.detail(prId),
          // The detail screen reads the PR by number; its cache must refresh too
          // or the Overview cost stays stale after a run.
          pullKeys.byNumberAll,
          pullKeys.lists,
        ]) {
          qc.invalidateQueries({ queryKey });
        }
      },
    }),
    [qc, prId],
  );
}

/** Delete one run from the PR's run history (+ its trace). */
export function useDeleteRun(prId: string | null | undefined) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (runId: string) => api.del<{ ok: boolean }>(`/runs/${runId}`),
    // Deleting a run also deletes the review it produced (server-side), so drop
    // both the timeline and the Review Runs list from cache.
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: reviewKeys.runs(prId) });
      qc.invalidateQueries({ queryKey: reviewKeys.forPr(prId) });
    },
  });
}

/** Request cancellation of an in-flight run (takes effect at the next step). */
export function useCancelRun() {
  return useMutation({
    mutationFn: (runId: string) => api.post<{ ok: boolean }>(`/runs/${runId}/cancel`),
  });
}

/** Delete a whole review run (one agent's pass) + its findings. */
export function useDeleteReview(prId: string | null | undefined) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (reviewId: string) => api.del<{ ok: boolean }>(`/reviews/${reviewId}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: reviewKeys.forPr(prId) }),
  });
}

// ---- Inline review comments on the "Files changed" tab (proxied to GitHub) --
/** Existing GitHub PR review comments, fetched live. */
export function usePrComments(prId: string | null | undefined) {
  return useQuery({
    queryKey: pullKeys.comments(prId),
    queryFn: () => api.get<PrReviewComment[]>(`/pulls/${prId}/comments`),
    enabled: !!prId,
  });
}

export interface CreateCommentInput {
  path: string;
  line: number;
  side?: "LEFT" | "RIGHT";
  body: string;
  in_reply_to?: number;
}

/** Post one inline comment (or reply) to GitHub; refreshes the thread list. */
export function useCreatePrComment(prId: string | null | undefined) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateCommentInput) =>
      api.post<PrReviewComment>(`/pulls/${prId}/comments`, input),
    onSuccess: () => qc.invalidateQueries({ queryKey: pullKeys.comments(prId) }),
  });
}

// ---- Run a review (all enabled agents or a specific agent) ----
export interface RunReviewInput {
  prId: string;
  agentId?: string;
  all?: boolean;
  /** Multi-agent launch: one run per distinct agent id; the response carries `multi_agent_run_id`. */
  agentIds?: string[];
}

export function useRunReview() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ prId, agentId, all, agentIds }: RunReviewInput) =>
      api.post<ReviewRunResponse>(`/pulls/${prId}/review`, {
        ...(agentId ? { agentId } : {}),
        ...(all ? { all } : {}),
        ...(agentIds ? { agentIds } : {}),
      }),
    onSuccess: (_d, { prId, agentIds }) => {
      qc.invalidateQueries({ queryKey: reviewKeys.forPr(prId) });
      // A multi-agent launch adds a multi-run: refresh PR Detail's "Latest multi-agent run" link.
      if (agentIds) qc.invalidateQueries({ queryKey: multiAgentKeys.forPr(prId) });
    },
  });
}

// ---- Finding actions (accept/dismiss) ----
export function useFindingAction() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      findingId,
      action,
      reply,
      prId: _prId,
    }: {
      findingId: string;
      action: FindingActionKind;
      reply?: string;
      prId?: string;
    }) =>
      api.post<{ finding: ReviewRecord["findings"][number]; memoryId?: string }>(
        `/findings/${findingId}/${action}`,
        reply ? { reply } : undefined,
      ),
    onSuccess: (_d, { prId }) => {
      if (prId) {
        qc.invalidateQueries({ queryKey: reviewKeys.forPr(prId) });
        // Dismissing changes the smart diff's finding_lines.
        qc.invalidateQueries({ queryKey: smartDiffKeys.forPr(prId) });
      }
      // Multi-agent columns and disagreement groups follow the finding's status.
      qc.invalidateQueries({ queryKey: multiAgentKeys.all });
      // The PR list's severity counters come from the server now (they skip
      // dismissed findings), so refresh the list rows too.
      qc.invalidateQueries({ queryKey: pullKeys.lists });
    },
  });
}

/**
 * Subscribe to a run's SSE event stream. Returns the accumulated RunEvents and a
 * `running` flag (true until the stream closes). Live status for the
 * RunReviewDropdown / Live Log. Multiple runIds are subscribed in parallel.
 *
 * `toastErrors` (default true) raises an error toast for each SSE `error` event; the
 * Multi-Agent page turns it off because it shows each failure in its column.
 * `onRunEnd(runId)` is called once when that run's stream closes.
 */
export interface RunEventsOptions {
  toastErrors?: boolean;
  onRunEnd?: (runId: string) => void;
}

export function useRunEvents(runIds: string[], opts: RunEventsOptions = {}) {
  const [events, setEvents] = React.useState<RunEvent[]>([]);
  const [running, setRunning] = React.useState(false);
  const key = runIds.join(",");
  // Latest options without re-subscribing the streams when the caller re-renders.
  const optsRef = React.useRef(opts);
  optsRef.current = opts;

  React.useEffect(() => {
    if (runIds.length === 0) return;
    setEvents([]);
    setRunning(true);
    const sources: EventSource[] = [];
    let open = runIds.length;

    for (const runId of runIds) {
      const es = new EventSource(`${API_BASE}/runs/${runId}/events`);
      const onMsg = (ev: MessageEvent) => {
        try {
          const parsed = JSON.parse(ev.data) as RunEvent;
          setEvents((prev) => [...prev, parsed]);
          // Runtime agent failures arrive as SSE `error` events (not as a
          // mutation/query error), so the global error toast never sees them —
          // surface them here so the user gets a notification without a reload.
          if (parsed.kind === "error" && parsed.msg && (optsRef.current.toastErrors ?? true)) {
            notify.error(parsed.msg);
          }
        } catch {
          /* ignore non-JSON keepalive frames (and dataless native error events) */
        }
      };
      // The server tags events with kind as the SSE `event:` name AND emits them
      // as default messages too in some clients — listen broadly.
      es.onmessage = onMsg;
      for (const kind of ["info", "tool", "result", "error"]) {
        es.addEventListener(kind, onMsg as EventListener);
      }
      es.onerror = () => {
        es.close();
        optsRef.current.onRunEnd?.(runId);
        open -= 1;
        if (open <= 0) setRunning(false);
      };
      sources.push(es);
    }

    return () => {
      for (const es of sources) es.close();
      setRunning(false);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  return { events, running };
}
