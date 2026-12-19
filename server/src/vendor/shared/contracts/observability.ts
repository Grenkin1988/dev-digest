import { z } from 'zod';
import { FindingRecord } from './review-api.js';

/**
 * A5 — Observability / Multi-agent contracts (L07).
 *
 *   - AgentEstimate   per-agent time/cost estimate (GET /agents/estimates)
 *   - MultiAgentRun   one multi-agent launch (GET /multi-agent-runs/:id)
 *   - AgentStats      per-agent quality aggregates (GET /agents/:id/stats)
 *   - CuratorResult   the cross-session memory curator outcome
 *
 * The single-document run trace itself stays in `contracts/trace.ts` (RunTrace).
 */

// ---------------------------------------------------------------------------
// Multi-Agent Review
// ---------------------------------------------------------------------------

/** Average of an agent's last 5 done local runs; null when unknown (never 0). */
export const AgentEstimate = z.object({
  agent_id: z.string(),
  avg_duration_ms: z.number().nullable(),
  avg_cost_usd: z.number().nullable(),
  sample_size: z.number().int().min(0).max(5),
});
export type AgentEstimate = z.infer<typeof AgentEstimate>;

/**
 * A finding in a multi-run column. `severity`/`category` are free text in the DB,
 * so the response types them as strings (a stored odd value must not 500).
 */
export const MultiRunFinding = FindingRecord.extend({
  severity: z.string(),
  category: z.string(),
  run_id: z.string(),
  agent_id: z.string().nullable(),
});
export type MultiRunFinding = z.infer<typeof MultiRunFinding>;

export const MultiRunColumn = z.object({
  run_id: z.string(),
  agent_id: z.string().nullable(),
  agent_name: z.string().nullable(),
  status: z.enum(['running', 'done', 'failed', 'cancelled']),
  error: z.string().nullable(),
  duration_ms: z.number().nullable(),
  cost_usd: z.number().nullable(),
  findings: z.array(MultiRunFinding),
});
export type MultiRunColumn = z.infer<typeof MultiRunColumn>;

export const MultiRunVerdict = z.object({
  run_id: z.string(),
  agent_id: z.string().nullable(),
  verdict: z.enum([
    'CRITICAL',
    'WARNING',
    'SUGGESTION',
    'did_not_flag',
    'did_not_run',
    'pending',
  ]),
  count: z.number().int(),
  finding_ids: z.array(z.string()),
});
export type MultiRunVerdict = z.infer<typeof MultiRunVerdict>;

/** Findings of one file whose line ranges intersect (transitively). */
export const MultiRunGroup = z.object({
  file: z.string(),
  start_line: z.number().int(),
  end_line: z.number().int(),
  is_conflict: z.boolean(),
  verdicts: z.array(MultiRunVerdict),
});
export type MultiRunGroup = z.infer<typeof MultiRunGroup>;

/** Response of GET /multi-agent-runs/:id. Computed on every read; not stored. */
export const MultiAgentRun = z.object({
  id: z.string(),
  pr_id: z.string(),
  pr_number: z.number().int(),
  ran_at: z.string(),
  agent_count: z.number().int(),
  total_duration_ms: z.number().nullable(),
  total_cost_usd: z.number().nullable(),
  columns: z.array(MultiRunColumn),
  groups: z.array(MultiRunGroup),
});
export type MultiAgentRun = z.infer<typeof MultiAgentRun>;

/** One entry of GET /pulls/:id/multi-agent-runs (newest first): enough to link to a multi-run. */
export const MultiRunSummary = z.object({
  id: z.string(),
  ran_at: z.string(),
  agent_count: z.number().int(),
});
export type MultiRunSummary = z.infer<typeof MultiRunSummary>;

// ---------------------------------------------------------------------------
// Per-agent Stats (GET /agents/:id/stats)
// ---------------------------------------------------------------------------

/** A single (date, value) point for a sparkline/trend. */
export const StatPoint = z.object({ label: z.string(), value: z.number() });
export type StatPoint = z.infer<typeof StatPoint>;

export const AgentStats = z.object({
  agent_id: z.string(),
  agent_name: z.string(),
  runs: z.number().int(),
  findings_total: z.number().int(),
  /** accept-rate is the headline quality signal. 0..1 over acted findings. */
  accepted: z.number().int(),
  dismissed: z.number().int(),
  pending: z.number().int(),
  accept_rate: z.number().nullable(),
  dismiss_rate: z.number().nullable(),
  avg_findings_per_run: z.number().nullable(),
  total_cost_usd: z.number().nullable(),
  avg_cost_usd: z.number().nullable(),
  avg_latency_ms: z.number().nullable(),
  findings_by_severity: z.object({
    CRITICAL: z.number().int(),
    WARNING: z.number().int(),
    SUGGESTION: z.number().int(),
  }),
  /** recent runs for a small trend chart (oldest→newest). */
  trend: z.array(StatPoint),
});
export type AgentStats = z.infer<typeof AgentStats>;

// ---------------------------------------------------------------------------
// Cross-session memory curator
// ---------------------------------------------------------------------------

/** A merge the curator performed (or would perform in dry-run). */
export const CuratorMerge = z.object({
  kept_id: z.string(),
  merged_ids: z.array(z.string()),
  content: z.string(),
  similarity: z.number(),
});
export type CuratorMerge = z.infer<typeof CuratorMerge>;

export const CuratorResult = z.object({
  scanned: z.number().int(),
  merges: z.array(CuratorMerge),
  removed: z.number().int(),
  dry_run: z.boolean(),
});
export type CuratorResult = z.infer<typeof CuratorResult>;
