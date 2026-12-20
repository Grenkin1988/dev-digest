/**
 * Pure helpers of the multi-agent module: estimates, totals, column order and
 * DTO mappers. No I/O, no clock.
 */
import type {
  AgentEstimate,
  MultiRunColumn,
  MultiRunFinding,
} from '@devdigest/shared';
import type { RunUsageRow } from '../reviews/cost.js';
import type { FindingRow } from '../../db/rows.js';

/** How many of an agent's newest qualifying runs feed its estimate. */
export const ESTIMATE_SAMPLE = 5;

/** A finished local run, as the estimate needs it. */
export interface EstimateRun extends RunUsageRow {
  ranAt: Date;
  durationMs: number | null;
}

function average(values: number[]): number | null {
  return values.length === 0 ? null : values.reduce((a, b) => a + b, 0) / values.length;
}

/**
 * Estimate for one agent from its qualifying runs (done, local). Only the newest
 * five count. `sample_size` counts every one of them; the averages skip runs whose
 * duration or cost is unknown, and are null (never 0) when none is known.
 */
export function estimateFromRuns(
  agentId: string,
  runs: EstimateRun[],
  runCost: (run: EstimateRun) => number | null,
): AgentEstimate {
  const newest = [...runs]
    .sort((a, b) => b.ranAt.getTime() - a.ranAt.getTime())
    .slice(0, ESTIMATE_SAMPLE);
  const durations = newest.flatMap((r) => (r.durationMs == null ? [] : [r.durationMs]));
  const costs = newest.flatMap((r) => {
    const c = runCost(r);
    return c == null ? [] : [c];
  });
  return {
    agent_id: agentId,
    avg_duration_ms: average(durations),
    avg_cost_usd: average(costs),
    sample_size: newest.length,
  };
}

/**
 * Totals of a multi-run. Duration is null while any column still runs, else the
 * longest column (agents run in parallel). Cost is the sum of the known costs, or
 * null when none is known.
 */
export function multiRunTotals(
  columns: Pick<MultiRunColumn, 'status' | 'duration_ms' | 'cost_usd'>[],
): { total_duration_ms: number | null; total_cost_usd: number | null } {
  const running = columns.some((c) => c.status === 'running');
  const durations = columns.flatMap((c) => (c.duration_ms == null ? [] : [c.duration_ms]));
  const costs = columns.flatMap((c) => (c.cost_usd == null ? [] : [c.cost_usd]));
  return {
    total_duration_ms: running || durations.length === 0 ? null : Math.max(...durations),
    total_cost_usd: costs.length === 0 ? null : costs.reduce((a, b) => a + b, 0),
  };
}

/** Agent name (case-insensitive), deleted agents (null name) last, ties by run id. */
export function sortColumns<T extends { agent_name: string | null; run_id: string }>(columns: T[]): T[] {
  return [...columns].sort((a, b) => {
    if ((a.agent_name === null) !== (b.agent_name === null)) return a.agent_name === null ? 1 : -1;
    const an = a.agent_name?.toLowerCase() ?? '';
    const bn = b.agent_name?.toLowerCase() ?? '';
    if (an !== bn) return an < bn ? -1 : 1;
    return a.run_id < b.run_id ? -1 : a.run_id > b.run_id ? 1 : 0;
  });
}

const STATUSES = ['running', 'done', 'failed', 'cancelled'] as const;

/** A stored status outside the known set is shown as failed (never silently "running"). */
export function columnStatus(status: string | null): MultiRunColumn['status'] {
  return (STATUSES as readonly (string | null)[]).includes(status) ? (status as MultiRunColumn['status']) : 'failed';
}

/** A persisted finding as a multi-run column finding (severity/category stay free text). */
export function toMultiRunFinding(
  row: FindingRow,
  runId: string,
  agentId: string | null,
): MultiRunFinding {
  return {
    id: row.id,
    severity: row.severity,
    category: row.category,
    title: row.title,
    file: row.file,
    start_line: row.startLine,
    end_line: row.endLine,
    rationale: row.rationale,
    suggestion: row.suggestion ?? null,
    confidence: row.confidence,
    kind: (row.kind as MultiRunFinding['kind']) ?? 'finding',
    trifecta_components: (row.trifectaComponents as MultiRunFinding['trifecta_components']) ?? null,
    evidence: null,
    review_id: row.reviewId,
    accepted_at: row.acceptedAt?.toISOString() ?? null,
    dismissed_at: row.dismissedAt?.toISOString() ?? null,
    run_id: runId,
    agent_id: agentId,
  };
}
