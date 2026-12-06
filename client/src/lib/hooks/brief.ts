/* hooks/brief.ts — React Query hooks for the Overview PR Brief card (stored
   brief + explicit generate). GET reads Postgres only; POST makes one LLM call. */
"use client";

import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import type { PrBriefResponse } from "@devdigest/shared";
import { api } from "../api";
import { briefKeys } from "./keys";

/** Stored brief of a PR, its current head SHA and staleness (no LLM call). */
export function usePrBrief(prId: string | null | undefined) {
  return useQuery({
    queryKey: briefKeys.forPr(prId),
    queryFn: () => api.get<PrBriefResponse>(`/pulls/${prId}/brief`),
    enabled: !!prId,
  });
}

/** Generate (or refresh) the brief now; the response replaces the cached one.
    `silentError`: the card shows the failure inline, so no global toast. */
export function useGenerateBrief(prId: string | null | undefined) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api.post<PrBriefResponse>(`/pulls/${prId}/brief`),
    meta: { silentError: true },
    onSuccess: (data) => {
      qc.setQueryData(briefKeys.forPr(prId), data);
    },
  });
}
