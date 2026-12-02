/**
 * Structural domain types. The HTTP adapter (api/schemas.ts) parses API JSON into
 * values assignable to these; inner code never sees raw JSON.
 * Source contracts are cited next to each wire schema in api/schemas.ts.
 */
import type { Severity } from '../constants.js';

export interface RepoRef {
  id: string;
  full_name: string;
}

export interface AgentInfo {
  id: string;
  name: string;
  model: string;
  enabled: boolean;
  /** Absent/null from the wire is normalised by the use-case. */
  description?: string | null | undefined;
}

/** One agent as list_agents returns it. */
export interface AgentOut {
  id: string;
  name: string;
  model: string;
  enabled: boolean;
  description: string | null;
}

export interface PullRef {
  id: string;
  number: number;
  title: string;
}

/** One row of a PR's run history. `status`: running | done | failed | cancelled (free text server-side). */
export interface RunInfo {
  run_id: string;
  agent_id: string | null;
  agent_name: string | null;
  status: string | null;
  error: string | null;
  duration_ms: number | null;
  cost_usd: number | null;
}

export interface ActiveRun {
  run_id: string;
  agent_id: string | null;
  agent_name: string | null;
}

export interface StartedRun {
  run_id: string;
  agent_id: string;
  agent_name: string;
}

export interface ReviewFinding {
  id: string;
  severity: Severity;
  category: string;
  title: string;
  file: string;
  start_line: number;
  end_line: number;
  rationale: string;
  suggestion?: string | null;
  confidence: number;
  kind?: string | null;
  accepted_at: string | null;
  dismissed_at: string | null;
}

export interface ReviewRecord {
  id: string;
  agent_id: string | null;
  run_id: string | null;
  agent_name?: string | null;
  kind: string;
  verdict: string | null;
  summary: string | null;
  score: number | null;
  created_at: string;
  findings: ReviewFinding[];
}

export interface ConventionRecord {
  rule: string;
  status: string;
  category: string | null;
  evidence_path: string;
  confidence: number;
}

export interface ConventionList {
  conventions: ConventionRecord[];
  last_scan_at: string | null;
}

// ---- Tool outputs (mirrored 1:1 by the outputSchemas in tools/shared.ts) ----

export interface FindingOut {
  severity: Severity;
  file: string;
  /** 1-based; null when the finding has no usable line. */
  start_line: number | null;
  end_line: number | null;
  title: string;
  id?: string;
  category?: string;
  kind?: string;
  confidence?: number;
  rationale?: string;
  suggestion?: string | null;
  accepted?: boolean;
}

export type SeverityCounts = Record<Severity, number>;

export interface ReviewResult {
  repo: string;
  pr: number;
  agent: string | null;
  run_id: string | null;
  reviewed_at: string;
  verdict: string;
  score: number | null;
  summary: string;
  counts: SeverityCounts;
  total: number;
  returned: number;
  truncated: boolean;
  findings: FindingOut[];
  /** Only with get_findings all_runs=true: every finished review run, newest first. */
  runs?: RunReviewOut[];
  hint?: string;
}

/** One review run inside `ReviewResult.runs` (concise findings, capped per run). */
export interface RunReviewOut {
  run_id: string | null;
  agent: string | null;
  reviewed_at: string;
  verdict: string;
  score: number | null;
  counts: SeverityCounts;
  total: number;
  returned: number;
  truncated: boolean;
  findings: FindingOut[];
}

export interface ConventionOut {
  rule: string;
  category: string;
  evidence_path: string | null;
  confidence: number;
}

export interface ConventionsResult {
  repo: string;
  status: string;
  last_scan_at: string | null;
  total: number;
  returned: number;
  truncated: boolean;
  conventions: ConventionOut[];
  hint?: string;
}

/** Blast radius as the API returns it (server `BlastRadiusResponse`), parsed by api/schemas.ts. */
export interface BlastRecord {
  changed_symbols: { name: string; file: string; kind: string }[];
  downstream: {
    symbol: string;
    callers: { name: string; file: string; line: number }[];
    endpoints_affected: string[];
    crons_affected: string[];
  }[];
  summary: string;
  degraded: boolean;
  reason: string | null;
  indexed_sha: string | null;
  stats: { symbols: number; callers: number; endpoints: number; crons: number };
  other_endpoints: string[];
}

export interface BlastSymbolOut {
  name: string;
  file: string | null;
  kind: string | null;
  /** Callers of this symbol before clamping. */
  callers_total: number;
  /** "path:line (callerName)", server order (rank desc). */
  callers: string[];
  endpoints: string[];
  crons: string[];
}

export interface BlastResult {
  repo: string;
  pr: number;
  degraded: boolean;
  reason: string | null;
  indexed_sha: string | null;
  summary: string;
  /** Totals for the whole PR, the same numbers the web card shows. */
  stats: { symbols: number; callers: number; endpoints: number; crons: number };
  symbols: BlastSymbolOut[];
  other_endpoints: string[];
  truncated: boolean;
  hint?: string;
}
