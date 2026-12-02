/* hooks/blast.ts — React Query hook for the Overview "Blast radius" card.
   GET /pulls/:id/blast reads the prebuilt repo-intel index (no LLM call). */
"use client";

import { useQuery } from "@tanstack/react-query";
import type { BlastRadius } from "@devdigest/shared";
import { api } from "../api";
import { blastKeys } from "./keys";

/** Why the answer is degraded (mirrors the server's `BLAST_DEGRADED_REASONS`). */
export type BlastDegradedReason =
  | "flag_off"
  | "index_failed"
  | "index_partial"
  | "repo_too_large"
  | "no_data";

/** Blast radius plus degraded metadata. Kept local, not in @devdigest/shared
    (the server schema `BlastRadiusResponse` lives in modules/blast/schemas.ts). */
export type BlastView = BlastRadius & {
  degraded: boolean;
  reason: BlastDegradedReason | null;
  /** Commit the index was built at; caller `file:line` refer to it. */
  indexed_sha: string | null;
  stats: { symbols: number; callers: number; endpoints: number; crons: number };
  /** Endpoints not attributable to any symbol group. */
  other_endpoints: string[];
};

/** Changed symbols of a PR with their callers, endpoints and crons (read-only). */
export function useBlastRadius(prId: string | null | undefined) {
  return useQuery({
    queryKey: blastKeys.forPr(prId),
    queryFn: () => api.get<BlastView>(`/pulls/${prId}/blast`),
    enabled: !!prId,
  });
}
