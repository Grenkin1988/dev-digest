/* hooks/project-context.ts — React Query hooks for the Project Context folder:
   repo docs attached, in order, to an agent or a skill (SPEC-01).
     GET  /repos/:id/context?q=                  → doc list (or "not_available")
     GET  /repos/:id/context/doc?path=           → one doc's text (preview)
     GET  /repos/:id/context/index               → doc-index status
     POST /repos/:id/context/reindex             → manual re-index (202)
     GET|PUT /agents/:id/repos/:repoId/context   → agent's attached + inherited docs
     GET|PUT /skills/:id/repos/:repoId/context   → skill's attached docs
   A save replaces the whole ordered list and is optimistic: the cached list is
   rewritten at once and rolled back if the server refuses it. */
"use client";

import React from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient, type QueryKey } from "@tanstack/react-query";
import type {
  AgentProjectContext,
  AttachedDoc,
  IndexStatus,
  ProjectDocList,
  ProjectDocPreview,
  SkillProjectContext,
} from "@devdigest/shared";
import { api } from "../api";
import { projectContextKeys } from "./keys";

/** How often the index status is re-read while a re-index runs. */
export const INDEX_POLL_MS = 2000;

/** Statuses that mean "an index job is in flight" (the doc job reports `running`). */
const RUNNING_STATUSES: ReadonlySet<IndexStatus["status"]> = new Set(["running", "cloning", "parsing", "embedding"]);

export function isIndexRunning(status: IndexStatus | undefined): boolean {
  return !!status && RUNNING_STATUSES.has(status.status);
}

/** GET /repos/:id/context?q= — the repo's attachable docs. `q` is the server-side filter. */
export function useProjectDocs(repoId: string | null | undefined, q = "") {
  return useQuery({
    queryKey: projectContextKeys.docs(repoId, q),
    queryFn: () =>
      api.get<ProjectDocList>(`/repos/${repoId}/context${q ? `?q=${encodeURIComponent(q)}` : ""}`),
    enabled: !!repoId,
    // Keep the previous rows on screen while a new filter loads (no flicker per keystroke).
    placeholderData: keepPreviousData,
  });
}

/** GET /repos/:id/context/doc?path= — one doc's text. Only fetched once a path is chosen. */
export function useDocPreview(repoId: string | null | undefined, path: string | null | undefined) {
  return useQuery({
    queryKey: projectContextKeys.preview(repoId, path),
    queryFn: () => api.get<ProjectDocPreview>(`/repos/${repoId}/context/doc?path=${encodeURIComponent(path ?? "")}`),
    enabled: !!repoId && !!path,
    retry: false,
  });
}

/** Delay before a typed filter is sent to the server (only when the list is truncated). */
export const FILTER_DEBOUNCE_MS = 250;

/** True when the unfiltered list was cut at the cap, so a typed filter must go to the server. */
export function shouldFilterOnServer(list: ProjectDocList | undefined): boolean {
  return list?.state === "available" && list.truncated;
}

/** `value`, delayed by `ms` — a timer is the external system being synchronised. */
function useDebouncedValue<T>(value: T, ms: number): T {
  const [debounced, setDebounced] = React.useState(value);
  React.useEffect(() => {
    const id = setTimeout(() => setDebounced(value), ms);
    return () => clearTimeout(id);
  }, [value, ms]);
  return debounced;
}

/**
 * Data and UI state behind the doc picker (agent and skill Context tabs): the typed
 * filter, the doc list, and the doc being previewed. The unfiltered list tells whether
 * the server cut it at the cap; only then is the (debounced) filter sent to the server,
 * otherwise the picker filters in the browser.
 */
export function useDocPicker(repoId: string | null | undefined) {
  const [q, setQ] = React.useState("");
  const debouncedQ = useDebouncedValue(q, FILTER_DEBOUNCE_MS);
  const [previewPath, setPreviewPath] = React.useState<string | null>(null);
  const base = useProjectDocs(repoId, "");
  const serverFilter = shouldFilterOnServer(base.data);
  const query = serverFilter ? debouncedQ.trim() : "";
  const list = useProjectDocs(repoId, query);
  const preview = useDocPreview(repoId, previewPath);
  return { q, setQ, list, serverFiltered: serverFilter && query !== "", previewPath, setPreviewPath, preview };
}

/** Optimistic "replace the ordered list" mutation shared by the agent and skill saves. */
function useSaveAttached<T extends { attached: AttachedDoc[] }>(
  key: QueryKey,
  url: string,
) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (paths: string[]) => api.put<T>(url, { paths }),
    onMutate: async (paths) => {
      await qc.cancelQueries({ queryKey: key });
      const previous = qc.getQueryData<T>(key);
      if (previous) {
        const known = new Map(previous.attached.map((d) => [d.path, d]));
        qc.setQueryData<T>(key, {
          ...previous,
          attached: paths.map((p) => known.get(p) ?? { path: p, missing: false }),
        });
      }
      return { previous };
    },
    onError: (_err, _paths, ctx) => {
      if (ctx?.previous) qc.setQueryData(key, ctx.previous);
    },
    onSettled: () => {
      qc.invalidateQueries({ queryKey: key });
      // "Used by" counts ride on the doc list, so a save makes every cached list stale.
      qc.invalidateQueries({ queryKey: projectContextKeys.docsAll });
    },
  });
}

export function useAgentContext(agentId: string | null | undefined, repoId: string | null | undefined) {
  return useQuery({
    queryKey: projectContextKeys.agent(agentId, repoId),
    queryFn: () => api.get<AgentProjectContext>(`/agents/${agentId}/repos/${repoId}/context`),
    enabled: !!agentId && !!repoId,
  });
}

export function useSaveAgentContext(agentId: string, repoId: string | null | undefined) {
  return useSaveAttached<AgentProjectContext>(
    projectContextKeys.agent(agentId, repoId),
    `/agents/${agentId}/repos/${repoId}/context`,
  );
}

export function useSkillContext(skillId: string | null | undefined, repoId: string | null | undefined) {
  return useQuery({
    queryKey: projectContextKeys.skill(skillId, repoId),
    queryFn: () => api.get<SkillProjectContext>(`/skills/${skillId}/repos/${repoId}/context`),
    enabled: !!skillId && !!repoId,
  });
}

export function useSaveSkillContext(skillId: string, repoId: string | null | undefined) {
  return useSaveAttached<SkillProjectContext>(
    projectContextKeys.skill(skillId, repoId),
    `/skills/${skillId}/repos/${repoId}/context`,
  );
}

/** GET /repos/:id/context/index — polls every 2 s while a re-index is running. */
export function useDocIndexStatus(repoId: string | null | undefined) {
  return useQuery({
    queryKey: projectContextKeys.index(repoId),
    queryFn: () => api.get<IndexStatus>(`/repos/${repoId}/context/index`),
    enabled: !!repoId,
    refetchInterval: (query) => (isIndexRunning(query.state.data) ? INDEX_POLL_MS : false),
  });
}

/** POST /repos/:id/context/reindex — starts (or joins) the manual re-index. */
export function useReindexDocs(repoId: string | null | undefined) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api.post<IndexStatus>(`/repos/${repoId}/context/reindex`),
    onSuccess: (status) => qc.setQueryData(projectContextKeys.index(repoId), status),
  });
}
