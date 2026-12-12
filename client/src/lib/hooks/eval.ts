/* hooks/eval.ts — React Query hooks for the eval pipeline (SPEC-03).
     GET    /findings/:id/eval-case-draft  → draft case built from a finding (saves nothing)
     GET    /agents/:id/eval-cases         → cases with their last result
     POST   /agents/:id/eval-cases         → create a case (201)
     PUT    /eval-cases/:id                → edit a case
     DELETE /eval-cases/:id                → delete a case (past results stay)
     POST   /agents/:id/eval-runs          → start a full run (202), body must be `{}`
     GET    /agents/:id/eval-runs          → run history, newest first
     GET    /eval-runs/:id                 → one run with case results
   Case saves are shown inline by the modal, so they use `meta.silentError`. */
"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type {
  EvalCaseDeleteResponse,
  EvalCaseDraft,
  EvalCaseDto,
  EvalCaseListItem,
  EvalCaseSave,
  EvalRunStartResponse,
  EvalSuiteRun,
  EvalSuiteRunDetail,
} from "@devdigest/shared";
import { api } from "../api";
import { evalKeys } from "./keys";

/** How often the run history is re-read while a run is queued or running. */
export const EVAL_POLL_MS = 2000;

/** A run that has not finished yet. */
export function isActiveEvalRun(run: Pick<EvalSuiteRun, "status">): boolean {
  return run.status === "queued" || run.status === "running";
}

/** Poll every 2 s while any run is active, otherwise not at all. */
export function evalPollInterval(runs: readonly Pick<EvalSuiteRun, "status">[] | undefined): number | false {
  return runs?.some(isActiveEvalRun) ? EVAL_POLL_MS : false;
}

/** Runs that were active in `prev` and are no longer active in `next` (finish toast, cases refresh). */
export function finishedEvalRuns(
  prev: readonly EvalSuiteRun[] | undefined,
  next: readonly EvalSuiteRun[] | undefined,
): EvalSuiteRun[] {
  if (!prev || !next) return [];
  const wasActive = new Set(prev.filter(isActiveEvalRun).map((r) => r.id));
  return next.filter((r) => wasActive.has(r.id) && !isActiveEvalRun(r));
}

/** GET /findings/:id/eval-case-draft — only fetched once a finding is chosen. */
export function useEvalCaseDraft(findingId: string | null | undefined) {
  return useQuery({
    queryKey: evalKeys.draft(findingId),
    queryFn: () => api.get<EvalCaseDraft>(`/findings/${findingId}/eval-case-draft`),
    enabled: !!findingId,
    retry: false,
    // A draft reflects the finding and the existing cases right now: never reuse a stale one.
    staleTime: 0,
    gcTime: 0,
  });
}

export function useEvalCases(agentId: string | null | undefined) {
  return useQuery({
    queryKey: evalKeys.cases(agentId),
    queryFn: () => api.get<EvalCaseListItem[]>(`/agents/${agentId}/eval-cases`),
    enabled: !!agentId,
  });
}

export interface CreateEvalCaseInput {
  agentId: string;
  body: EvalCaseSave;
}

export interface UpdateEvalCaseInput {
  id: string;
  /** Owner agent, to refresh its caches. */
  agentId: string;
  body: EvalCaseSave;
}

export interface DeleteEvalCaseInput {
  id: string;
  agentId: string;
}

function useInvalidateEvalAgent() {
  const qc = useQueryClient();
  return (agentId: string) => {
    qc.invalidateQueries({ queryKey: evalKeys.cases(agentId) });
    qc.invalidateQueries({ queryKey: evalKeys.runs(agentId) });
  };
}

export function useCreateEvalCase() {
  const invalidate = useInvalidateEvalAgent();
  return useMutation({
    mutationFn: ({ agentId, body }: CreateEvalCaseInput) =>
      api.post<EvalCaseDto>(`/agents/${agentId}/eval-cases`, body),
    onSuccess: (_d, { agentId }) => invalidate(agentId),
    meta: { silentError: true },
  });
}

export function useUpdateEvalCase() {
  const invalidate = useInvalidateEvalAgent();
  return useMutation({
    mutationFn: ({ id, body }: UpdateEvalCaseInput) => api.put<EvalCaseDto>(`/eval-cases/${id}`, body),
    onSuccess: (_d, { agentId }) => invalidate(agentId),
    meta: { silentError: true },
  });
}

/** Deletes toast on failure (the confirm dialog closes first), so no `silentError`. */
export function useDeleteEvalCase() {
  const invalidate = useInvalidateEvalAgent();
  return useMutation({
    mutationFn: ({ id }: DeleteEvalCaseInput) => api.del<EvalCaseDeleteResponse>(`/eval-cases/${id}`),
    onSuccess: (_d, { agentId }) => invalidate(agentId),
  });
}

/** POST /agents/:id/eval-runs. The body is always `{}` (an empty JSON body is a 400). */
export function useStartEvalRun() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (agentId: string) => api.post<EvalRunStartResponse>(`/agents/${agentId}/eval-runs`, {}),
    onSuccess: (_d, agentId) => {
      qc.invalidateQueries({ queryKey: evalKeys.runs(agentId) });
    },
  });
}

export function useEvalRuns(agentId: string | null | undefined) {
  const qc = useQueryClient();
  return useQuery({
    queryKey: evalKeys.runs(agentId),
    queryFn: async () => {
      const runs = await api.get<EvalSuiteRun[]>(`/agents/${agentId}/eval-runs`);
      // A run that just finished changed every case's last result: refresh the case list too.
      if (finishedEvalRuns(qc.getQueryData<EvalSuiteRun[]>(evalKeys.runs(agentId)), runs).length > 0) {
        qc.invalidateQueries({ queryKey: evalKeys.cases(agentId) });
      }
      return runs;
    },
    enabled: !!agentId,
    refetchInterval: (query) => evalPollInterval(query.state.data),
  });
}

export function useEvalRun(runId: string | null | undefined) {
  return useQuery({
    queryKey: evalKeys.run(runId),
    queryFn: () => api.get<EvalSuiteRunDetail>(`/eval-runs/${runId}`),
    enabled: !!runId,
  });
}
