/* hooks/multi-agent.ts — React Query hooks for the Multi-Agent Review screens:
   per-agent estimates (Configure run) and one multi-run (Results). */
"use client";

import { useQuery } from "@tanstack/react-query";
import { api } from "../api";
import { multiAgentKeys } from "./keys";
import type { AgentEstimate, MultiAgentRun, MultiRunSummary } from "@devdigest/shared";

/** A PR's newest multi-runs (at most 5, newest first); [] when it has none. */
export function useLatestMultiRuns(prId: string | null | undefined) {
  return useQuery({
    queryKey: multiAgentKeys.forPr(prId),
    queryFn: () => api.get<MultiRunSummary[]>(`/pulls/${prId}/multi-agent-runs`),
    enabled: !!prId,
  });
}

/** Average time and cost of each agent's last 5 finished local runs; null = no history. */
export function useAgentEstimates() {
  return useQuery({
    queryKey: multiAgentKeys.estimates,
    queryFn: () => api.get<AgentEstimate[]>("/agents/estimates"),
  });
}

/** One multi-run: columns, totals and disagreement groups. Polls while any agent is running. */
export function useMultiRun(id: string | null | undefined) {
  return useQuery({
    queryKey: multiAgentKeys.run(id),
    queryFn: () => api.get<MultiAgentRun>(`/multi-agent-runs/${id}`),
    enabled: !!id,
    refetchInterval: (query) =>
      (query.state.data?.columns ?? []).some((c) => c.status === "running") ? 4000 : false,
  });
}
