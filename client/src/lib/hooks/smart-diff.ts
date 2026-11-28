/* hooks/smart-diff.ts — React Query hook for the role-grouped Files changed tab.
   LLM-free on the server; works before any review has run. */
"use client";

import { useQuery } from "@tanstack/react-query";
import type { SmartDiffResponse } from "@devdigest/shared";
import { api } from "../api";
import { smartDiffKeys } from "./keys";

/** Changed files of a PR grouped by role (core/tests/wiring/docs/boilerplate). */
export function useSmartDiff(prId: string | null | undefined) {
  return useQuery({
    queryKey: smartDiffKeys.forPr(prId),
    queryFn: () => api.get<SmartDiffResponse>(`/pulls/${prId}/smart-diff`),
    enabled: !!prId,
  });
}
