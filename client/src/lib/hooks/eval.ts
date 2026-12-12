/* hooks/eval.ts — React Query hooks for the eval pipeline (SPEC-03, SPEC-04).
   An eval suite is owned by an agent or by a skill (`EvalOwner`); the same hooks serve both.
     GET    /findings/:id/eval-case-draft  → draft case built from a finding (saves nothing)
     GET    /{agents|skills}/:id/eval-cases → cases with their last result
     POST   /{agents|skills}/:id/eval-cases → create a case (201)
     PUT    /eval-cases/:id                → edit a case
     DELETE /eval-cases/:id                → delete a case (past results stay)
     POST   /agents/:id/eval-runs          → start a run (202), body `{}` (full) or `{case_id}` (single case)
     POST   /skills/:id/eval-runs          → start a skill run (202), body `{host_agent_id, case_id?}`
     GET    /{agents|skills}/:id/eval-runs → run history, newest first
     GET    /eval-runs/:id                 → one run with case results
     GET    /eval/overview                 → cards + recent runs of every agent
     GET    /agents/:id/eval-dashboard     → tiles, trend, dataset changes and drop alerts
     POST   /eval/run-all                  → one full run per eligible agent (202)
   Case saves and run starts are handled inline by their callers (the modal shows field
   errors, the panel turns a 409 into a toast), so they use `meta.silentError`. */
"use client";

import { useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import type {
  EvalAgentDashboard,
  EvalCaseDeleteResponse,
  EvalCaseDraft,
  EvalCaseDto,
  EvalCaseListItem,
  EvalCaseSave,
  EvalOverview,
  EvalRunAllResponse,
  EvalRunStartResponse,
  EvalSuiteRun,
  EvalSuiteRunDetail,
} from "@devdigest/shared";
import { api, ApiError } from "../api";
import { evalKeys, type EvalOwner } from "./keys";

export type { EvalOwner };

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

/** A run start answered 409: the owner already has an active run. */
export function isActiveRunConflict(err: unknown): boolean {
  return err instanceof ApiError && err.status === 409;
}

/** `/agents/:id` or `/skills/:id`: the route prefix of an owner's cases and runs. */
export function evalOwnerPath(owner: EvalOwner): string {
  return owner.kind === "agent" ? `/agents/${owner.id}` : `/skills/${owner.id}`;
}

/** What a change to an owner's suite makes stale: its lists, the overview and the agent's dashboards. */
function invalidateOwner(qc: QueryClient, owner: EvalOwner, opts: { cases: boolean }) {
  if (opts.cases) qc.invalidateQueries({ queryKey: evalKeys.cases(owner) });
  qc.invalidateQueries({ queryKey: evalKeys.runs(owner) });
  qc.invalidateQueries({ queryKey: evalKeys.overview });
  if (owner.kind === "agent") qc.invalidateQueries({ queryKey: evalKeys.dashboardAll(owner.id) });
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

export function useEvalCases(owner: EvalOwner) {
  return useQuery({
    queryKey: evalKeys.cases(owner),
    queryFn: () => api.get<EvalCaseListItem[]>(`${evalOwnerPath(owner)}/eval-cases`),
    enabled: !!owner.id,
  });
}

export interface CreateEvalCaseInput {
  owner: EvalOwner;
  body: EvalCaseSave;
}

export interface UpdateEvalCaseInput {
  id: string;
  /** Owner of the case, to refresh its caches. */
  owner: EvalOwner;
  body: EvalCaseSave;
}

export interface DeleteEvalCaseInput {
  id: string;
  owner: EvalOwner;
}

export function useCreateEvalCase() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ owner, body }: CreateEvalCaseInput) =>
      api.post<EvalCaseDto>(`${evalOwnerPath(owner)}/eval-cases`, body),
    onSuccess: (_d, { owner }) => invalidateOwner(qc, owner, { cases: true }),
    meta: { silentError: true },
  });
}

export function useUpdateEvalCase() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: UpdateEvalCaseInput) => api.put<EvalCaseDto>(`/eval-cases/${id}`, body),
    onSuccess: (_d, { owner }) => invalidateOwner(qc, owner, { cases: true }),
    meta: { silentError: true },
  });
}

/** Deletes toast on failure (the confirm dialog closes first), so no `silentError`. */
export function useDeleteEvalCase() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id }: DeleteEvalCaseInput) => api.del<EvalCaseDeleteResponse>(`/eval-cases/${id}`),
    onSuccess: (_d, { owner }) => invalidateOwner(qc, owner, { cases: true }),
  });
}

export interface StartEvalRunInput {
  owner: EvalOwner;
  /** Run just this case (a single-case run); omitted means a full run. */
  caseId?: string;
  /** Required for a skill run: the agent that hosts the skill. */
  hostAgentId?: string;
}

/** The request body of a run start. An agent's full run still needs `{}` (an empty JSON body is a 400). */
export function evalRunBody(input: StartEvalRunInput): Record<string, string> {
  const body: Record<string, string> = {};
  if (input.owner.kind === "skill") body.host_agent_id = input.hostAgentId ?? "";
  if (input.caseId) body.case_id = input.caseId;
  return body;
}

/**
 * POST /{agents|skills}/:id/eval-runs. Errors are not toasted here (`silentError`): the caller
 * shows a 409 "a run is already in progress" as its own toast.
 */
export function useStartEvalRun() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: StartEvalRunInput) =>
      api.post<EvalRunStartResponse>(`${evalOwnerPath(input.owner)}/eval-runs`, evalRunBody(input)),
    onSuccess: (_d, { owner }) => invalidateOwner(qc, owner, { cases: false }),
    meta: { silentError: true },
  });
}

export function useEvalRuns(owner: EvalOwner) {
  const qc = useQueryClient();
  return useQuery({
    queryKey: evalKeys.runs(owner),
    queryFn: async () => {
      const runs = await api.get<EvalSuiteRun[]>(`${evalOwnerPath(owner)}/eval-runs`);
      // A run that just finished changed every case's last result, the overview cards and the dashboard.
      if (finishedEvalRuns(qc.getQueryData<EvalSuiteRun[]>(evalKeys.runs(owner)), runs).length > 0) {
        qc.invalidateQueries({ queryKey: evalKeys.cases(owner) });
        qc.invalidateQueries({ queryKey: evalKeys.overview });
        qc.invalidateQueries({ queryKey: evalKeys.dashboardAll(owner.id) });
      }
      return runs;
    },
    enabled: !!owner.id,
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

/** GET /eval/overview. Polls every 2 s while any recent run is queued or running. */
export function useEvalOverview() {
  return useQuery({
    queryKey: evalKeys.overview,
    queryFn: () => api.get<EvalOverview>("/eval/overview"),
    refetchInterval: (query) => evalPollInterval(query.state.data?.recent_runs),
  });
}

/** GET /agents/:id/eval-dashboard?days=N. A bad agent id is a 404, which the screen shows as an error. */
export function useEvalDashboard(agentId: string | null | undefined, days: number) {
  return useQuery({
    queryKey: evalKeys.dashboard(agentId, days),
    queryFn: () => api.get<EvalAgentDashboard>(`/agents/${agentId}/eval-dashboard?days=${days}`),
    enabled: !!agentId,
  });
}

/** POST /eval/run-all. The summary (started and skipped) is shown by the caller, so errors toast globally. */
export function useRunAllAgents() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api.post<EvalRunAllResponse>("/eval/run-all", {}),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: evalKeys.overview });
      qc.invalidateQueries({ queryKey: [...evalKeys.all, "runs"] });
    },
  });
}
