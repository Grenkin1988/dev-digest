/* hooks/agents.ts — React Query hooks for the A2 Agents tab + Agent Editor. */
"use client";

import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "../api";
import { agentKeys, evalKeys } from "./keys";
import type { Agent, ModelInfo, Provider, ReviewStrategy } from "@devdigest/shared";

export function useAgents() {
  return useQuery({
    queryKey: agentKeys.all,
    queryFn: () => api.get<Agent[]>("/agents"),
  });
}

export function useAgent(id: string | null | undefined) {
  return useQuery({
    queryKey: agentKeys.detail(id),
    queryFn: () => api.get<Agent>(`/agents/${id}`),
    enabled: !!id,
  });
}

export interface CreateAgentInput {
  name: string;
  description?: string;
  provider: Provider;
  model: string;
  system_prompt: string;
  output_schema?: unknown;
  strategy?: ReviewStrategy;
  enabled?: boolean;
}

export function useCreateAgent() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateAgentInput) => api.post<Agent>("/agents", input),
    onSuccess: () => qc.invalidateQueries({ queryKey: agentKeys.all }),
  });
}

export interface UpdateAgentInput {
  id: string;
  patch: Partial<
    Pick<
      Agent,
      | "name"
      | "description"
      | "provider"
      | "model"
      | "system_prompt"
      | "output_schema"
      | "strategy"
      | "ci_fail_on"
      | "repo_intel"
      | "enabled"
    >
  >;
}

export function useUpdateAgent() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, patch }: UpdateAgentInput) => api.put<Agent>(`/agents/${id}`, patch),
    onSuccess: (data) => {
      qc.invalidateQueries({ queryKey: agentKeys.all });
      qc.setQueryData(agentKeys.detail(data.id), data);
    },
  });
}

export function useDeleteAgent() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.del<{ ok: boolean }>(`/agents/${id}`),
    onSuccess: (_d, id) => {
      qc.invalidateQueries({ queryKey: agentKeys.all });
      qc.removeQueries({ queryKey: agentKeys.detail(id) });
      // The agent's eval cases and run history go with it (server deletes them too).
      const owner = { kind: "agent", id } as const;
      qc.removeQueries({ queryKey: evalKeys.cases(owner) });
      qc.removeQueries({ queryKey: evalKeys.runs(owner) });
      qc.removeQueries({ queryKey: evalKeys.dashboardAll(id) });
      qc.removeQueries({ queryKey: agentKeys.versions(id) });
      qc.invalidateQueries({ queryKey: evalKeys.overview });
    },
  });
}

/** The part of an agent version the UI needs: which versions have a stored snapshot (AC-65). */
export interface AgentVersionSummary {
  agent_id: string;
  version: number;
  created_at: string;
}

/** GET /agents/:id/versions — config snapshots, newest first. */
export function useAgentVersions(agentId: string | null | undefined) {
  return useQuery({
    queryKey: agentKeys.versions(agentId),
    queryFn: () => api.get<AgentVersionSummary[]>(`/agents/${agentId}/versions`),
    enabled: !!agentId,
  });
}

export interface PromoteAgentVersionInput {
  agentId: string;
  version: number;
}

/**
 * POST /agents/:id/versions/:version/promote — copies that snapshot's config onto the agent as a
 * new version (name, description and skill links stay). Refreshes the agent, its versions and its runs.
 */
export function usePromoteAgentVersion() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ agentId, version }: PromoteAgentVersionInput) =>
      api.post<Agent>(`/agents/${agentId}/versions/${version}/promote`),
    onSuccess: (agent, { agentId }) => {
      qc.setQueryData(agentKeys.detail(agentId), agent);
      qc.invalidateQueries({ queryKey: agentKeys.all });
      qc.invalidateQueries({ queryKey: agentKeys.versions(agentId) });
      qc.invalidateQueries({ queryKey: evalKeys.runs({ kind: "agent", id: agentId }) });
    },
  });
}

/** Dynamic model list for a provider (editor model picker). */
export function useProviderModels(provider: Provider | null | undefined) {
  return useQuery({
    queryKey: agentKeys.providerModels(provider),
    queryFn: () => api.get<ModelInfo[]>(`/providers/${provider}/models`),
    enabled: !!provider,
    staleTime: 5 * 60_000,
  });
}
