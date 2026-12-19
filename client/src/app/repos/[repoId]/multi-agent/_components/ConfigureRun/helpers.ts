/* Pure helpers for ConfigureRun: the per-agent and total estimate. */
import type { AgentEstimate } from "@devdigest/shared";
import { formatDurationMs } from "@/lib/format-duration";
import { formatUsd } from "@/lib/format-cost";

export interface EstimateTotal {
  /** Longest known estimate in seconds (parallel fan-out); null when none is known. */
  seconds: number | null;
  /** Sum of the known estimated costs; null when none is known. */
  cost: number | null;
  /** True when at least one selected agent lacks a time or a cost estimate. */
  unknown: boolean;
}

/** Total for the selected agents: max time, summed cost, over the known parts only. */
export function estimateTotal(selected: readonly string[], estimates: readonly AgentEstimate[] | undefined): EstimateTotal {
  const byId = new Map((estimates ?? []).map((e) => [e.agent_id, e]));
  let seconds: number | null = null;
  let cost: number | null = null;
  let unknown = false;
  for (const id of selected) {
    const e = byId.get(id);
    if (!e || e.avg_duration_ms == null || e.avg_cost_usd == null) unknown = true;
    if (e?.avg_duration_ms != null) seconds = Math.max(seconds ?? 0, e.avg_duration_ms / 1000);
    if (e?.avg_cost_usd != null) cost = (cost ?? 0) + e.avg_cost_usd;
  }
  return { seconds, cost, unknown };
}

/** "6.2s · $0.012"; each missing part is "—" (never 0). */
export function formatEstimate(durationMs: number | null | undefined, costUsd: number | null | undefined): string {
  return `${formatDurationMs(durationMs)} · ${formatUsd(costUsd)}`;
}
