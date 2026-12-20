/* URL state of the Multi-Agent page: `run` (multi-run id), `view` (columns|tabs), `pr` (PR number). */
"use client";

import { useRouter, useSearchParams, usePathname } from "next/navigation";

export type ResultsView = "columns" | "tabs";

export function useMultiAgentParams() {
  const router = useRouter();
  const pathname = usePathname();
  const search = useSearchParams();
  const prRaw = Number(search.get("pr"));
  const view: ResultsView = search.get("view") === "tabs" ? "tabs" : "columns";

  const setView = (next: ResultsView) => {
    const params = new URLSearchParams(search.toString());
    params.set("view", next);
    router.replace(`${pathname}?${params.toString()}`);
  };

  return {
    run: search.get("run"),
    view,
    pr: Number.isInteger(prRaw) && prRaw > 0 ? prRaw : null,
    setView,
  };
}
