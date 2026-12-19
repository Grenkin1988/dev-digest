/* hooks/ci.ts — React Query hooks for CI export (agent CI tab, Export wizard) and CI runs. */
"use client";

import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "../api";
import { ciKeys } from "./keys";
import type { CiExport, CiExportInputBody, CiInstallation, CiRefreshResult, CiRun } from "@devdigest/shared";

/** GET /ci/runs — newest first (50), or the agent's 20 when `agentId` is given. */
export function useCiRuns(agentId?: string) {
  return useQuery({
    queryKey: ciKeys.runs(agentId),
    queryFn: () => api.get<CiRun[]>(agentId ? `/ci/runs?agent_id=${encodeURIComponent(agentId)}` : "/ci/runs"),
  });
}

/** POST /ci/runs/refresh — reads new workflow runs from GitHub; then every runs list refetches. */
export function useRefreshCiRuns() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api.post<CiRefreshResult>("/ci/runs/refresh"),
    onSuccess: () => qc.invalidateQueries({ queryKey: ciKeys.runsAll }),
  });
}

/** GET /agents/:id/ci-installations. */
export function useCiInstallations(agentId: string | null | undefined) {
  return useQuery({
    queryKey: ciKeys.installations(agentId),
    queryFn: () => api.get<CiInstallation[]>(`/agents/${agentId}/ci-installations`),
    enabled: !!agentId,
  });
}

export interface ExportCiInput {
  agentId: string;
  body: CiExportInputBody;
}

/** POST /agents/:id/export-ci with `action: 'files'` — builds the file set, no side effects. */
export function useExportCiFiles() {
  return useMutation({
    mutationFn: ({ agentId, body }: ExportCiInput) =>
      api.post<CiExport>(`/agents/${agentId}/export-ci`, { ...body, action: "files" }),
    // The wizard shows named failures inline.
    meta: { silentError: true },
  });
}

/** POST /agents/:id/export-ci with `action: 'open_pr'` — commits the files and opens/reuses the PR. */
export function useInstallCi() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ agentId, body }: ExportCiInput) =>
      api.post<CiExport>(`/agents/${agentId}/export-ci`, { ...body, action: "open_pr" }),
    onSuccess: (_d, { agentId }) => qc.invalidateQueries({ queryKey: ciKeys.installations(agentId) }),
    meta: { silentError: true },
  });
}
