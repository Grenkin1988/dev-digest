"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { parseDiffTarget, withParams } from "./helpers";

/** The PR detail screen's URL state: `?tab` (default "overview"), `?trace` (open run trace)
    and `?file` / `?line` (the Files changed deep-link target). Switching tab clears the target. */
export function usePrDetailParams(repoId: string, number: string) {
  const search = useSearchParams();
  const router = useRouter();
  const query = search.toString();
  const setParams = (updates: Record<string, string | null>) =>
    router.replace(withParams(`/repos/${repoId}/pulls/${number}`, query, updates));

  return {
    tab: search.get("tab") ?? "overview",
    traceRunId: search.get("trace"),
    diffTarget: parseDiffTarget(query),
    setTab: (tab: string) => setParams({ tab, file: null, line: null }),
    setTrace: (runId: string | null) => setParams({ trace: runId }),
  };
}
