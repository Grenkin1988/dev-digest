/**
 * Pure formatting: picks the review, filters, sorts and trims it into the
 * concise `{verdict, findings[]}` shape the model sees. No I/O.
 */
import {
  LIMITS,
  SEVERITIES,
  SEVERITY_ORDER,
  type ConventionStatusFilter,
  type ResponseFormat,
  type Severity,
} from '../constants.js';
import type {
  BlastRecord,
  BlastResult,
  BlastSymbolOut,
  ConventionList,
  ConventionOut,
  ConventionsResult,
  FindingOut,
  ReviewFinding,
  ReviewRecord,
  ReviewResult,
  RunReviewOut,
  SeverityCounts,
} from './types.js';

export function truncate(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, max - 1).trimEnd()}…`;
}

/**
 * Non-dismissed findings of one review.
 * Mirrors ONLY the dismissed filter of server/src/modules/smart-diff/helpers.ts:27
 * (latestActiveFindings, `!f.dismissed_at`) — keep in sync (plan D7).
 */
export function activeFindings(review: ReviewRecord): ReviewFinding[] {
  return review.findings.filter((f) => !f.dismissed_at);
}

/**
 * The newest `kind === 'review'` review, optionally narrowed to one run or agent.
 * The `kind` filter mirrors latestActiveFindings (summary rows are never a verdict).
 * The selection itself is MCP-only: ONE newest review (across agents unless `agentId`
 * is given), whereas the server merges the newest review PER agent. Not a full mirror.
 */
export function pickReview(
  reviews: readonly ReviewRecord[],
  filter: { runId?: string; agentId?: string } = {},
): ReviewRecord | undefined {
  return reviews
    .filter((r) => r.kind === 'review')
    .filter((r) => (filter.runId ? r.run_id === filter.runId : true))
    .filter((r) => (filter.agentId ? r.agent_id === filter.agentId : true))
    .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))[0];
}

/** Every `kind === 'review'` row, newest first, optionally narrowed to one agent. Same rules as pickReview. */
export function reviewsByRun(reviews: readonly ReviewRecord[], filter: { agentId?: string } = {}): ReviewRecord[] {
  return reviews
    .filter((r) => r.kind === 'review')
    .filter((r) => (filter.agentId ? r.agent_id === filter.agentId : true))
    .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
}

export function sortFindings(findings: readonly ReviewFinding[]): ReviewFinding[] {
  return [...findings].sort(
    (a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity] || b.confidence - a.confidence,
  );
}

/** `severity` means "this level and above" (plan D2). */
export function filterMinSeverity(findings: readonly ReviewFinding[], min?: Severity): ReviewFinding[] {
  if (!min) return [...findings];
  return findings.filter((f) => SEVERITY_ORDER[f.severity] <= SEVERITY_ORDER[min]);
}

export function countBySeverity(findings: readonly ReviewFinding[]): SeverityCounts {
  const counts: SeverityCounts = { CRITICAL: 0, WARNING: 0, SUGGESTION: 0 };
  for (const f of findings) counts[f.severity] += 1;
  return counts;
}

/** A usable 1-based line number, else null (zero, negative and non-finite values are "no line"). */
const lineOrNull = (n: number): number | null => (Number.isFinite(n) && n > 0 ? n : null);

export function toFindingOut(f: ReviewFinding, format: ResponseFormat): FindingOut {
  const start = lineOrNull(f.start_line);
  const concise: FindingOut = {
    severity: f.severity,
    file: f.file,
    start_line: start,
    // an end line without a start line is meaningless
    end_line: start === null ? null : lineOrNull(f.end_line),
    title: truncate(f.title, LIMITS.titleMax),
  };
  if (format === 'concise') return concise;
  return {
    ...concise,
    id: f.id,
    category: f.category,
    kind: f.kind ?? 'finding',
    confidence: f.confidence,
    rationale: truncate(f.rationale, LIMITS.rationaleMax),
    suggestion: f.suggestion ? truncate(f.suggestion, LIMITS.suggestionMax) : null,
    accepted: f.accepted_at !== null,
  };
}

/** The next stricter severity to suggest when a result is truncated. */
const stricter = (current?: Severity): Severity | undefined => {
  const idx = current ? SEVERITIES.indexOf(current) - 1 : SEVERITIES.length - 2;
  return idx >= 0 ? SEVERITIES[idx] : undefined;
};

/** Max findings per response: detailed is capped lower to stay within the size budget. */
export const maxFindings = (format: ResponseFormat): number =>
  format === 'detailed' ? LIMITS.findingsDetailedMax : LIMITS.findingsMax;

export interface ReviewFormatOptions {
  severity?: Severity;
  limit: number;
  format: ResponseFormat;
}

export interface ReviewContext {
  repo: string;
  pr: number;
  /** Agent name to report when the review row has none. */
  agentName?: string | null;
}

/** `counts` / `total` always describe the whole review, before the severity/limit filters. */
export function buildReviewResult(
  review: ReviewRecord,
  ctx: ReviewContext,
  opts: ReviewFormatOptions,
): ReviewResult {
  const all = sortFindings(activeFindings(review));
  const matching = filterMinSeverity(all, opts.severity);
  const maxLimit = maxFindings(opts.format);
  const limit = Math.min(Math.max(1, opts.limit), maxLimit);
  const shown = matching.slice(0, limit);
  const truncated = shown.length < matching.length;

  let hint: string | undefined;
  if (truncated) {
    const more = matching.length - shown.length;
    const narrower = stricter(opts.severity);
    const ways = [
      narrower ? `narrow with severity="${narrower}"` : undefined,
      limit < maxLimit ? `raise limit (max ${maxLimit})` : undefined,
      opts.format === 'detailed' && LIMITS.findingsMax > maxLimit
        ? `use response_format="concise" (up to ${LIMITS.findingsMax})`
        : undefined,
    ].filter(Boolean);
    hint = `${more} more.` + (ways.length ? ` ${capitalize(ways.join(' or '))}.` : '');
  } else if (matching.length < all.length && opts.severity) {
    hint = `${all.length - matching.length} lower-severity findings hidden by severity="${opts.severity}".`;
  }

  return {
    repo: ctx.repo,
    pr: ctx.pr,
    agent: review.agent_name ?? ctx.agentName ?? null,
    run_id: review.run_id,
    reviewed_at: review.created_at,
    verdict: review.verdict ?? 'unknown',
    score: review.score,
    summary: truncate(review.summary ?? '', LIMITS.summaryMax),
    counts: countBySeverity(all),
    total: all.length,
    returned: shown.length,
    truncated,
    findings: shown.map((f) => toFindingOut(f, opts.format)),
    ...(hint ? { hint } : {}),
  };
}

/**
 * Adds `runs[]` (concise findings of every finished run, newest first) to an already
 * built result. Per-run and run-count caps first, then a hard character cap that drops
 * the oldest runs until `JSON.stringify` fits `LIMITS.findingsCharsMax` (same pattern
 * as buildBlastResult). `reviews` must come from reviewsByRun.
 */
export function withAllRuns(
  base: ReviewResult,
  reviews: readonly ReviewRecord[],
  ctx: ReviewContext,
  opts: { severity?: Severity },
): ReviewResult {
  const toRun = (review: ReviewRecord): RunReviewOut => {
    const all = sortFindings(activeFindings(review));
    const matching = filterMinSeverity(all, opts.severity);
    const shown = matching.slice(0, LIMITS.findingsPerRunMax);
    return {
      run_id: review.run_id,
      agent: review.agent_name ?? ctx.agentName ?? null,
      reviewed_at: review.created_at,
      verdict: review.verdict ?? 'unknown',
      score: review.score,
      counts: countBySeverity(all),
      total: all.length,
      returned: shown.length,
      truncated: shown.length < matching.length,
      findings: shown.map((f) => toFindingOut(f, 'concise')),
    };
  };

  const runs = reviews.slice(0, LIMITS.allRunsMax).map(toRun);
  const findings = [...base.findings];
  let dropped = reviews.length - runs.length;
  const build = (): ReviewResult => {
    const trimmed = dropped > 0;
    const topTrimmed = findings.length < base.findings.length;
    return {
      ...base,
      returned: findings.length,
      findings,
      runs,
      truncated: base.truncated || trimmed || topTrimmed,
      ...(trimmed || topTrimmed
        ? {
            hint: [
              base.hint,
              trimmed ? `${dropped} older run(s) not listed.` : undefined,
              topTrimmed ? `Top-level findings cut to ${findings.length} to fit; use response_format="concise".` : undefined,
              'Pass run_id for the full findings of one run.',
            ]
              .filter(Boolean)
              .join(' '),
          }
        : {}),
    };
  };

  // Hard cap: drop the oldest runs first; if the top level alone (e.g. detailed) is
  // still too big, drop its lowest-ranked findings too, so the result always fits.
  let result = build();
  while (JSON.stringify(result).length > LIMITS.findingsCharsMax && (runs.length > 0 || findings.length > 0)) {
    if (runs.length > 0) {
      runs.pop();
      dropped += 1;
    } else {
      findings.pop();
    }
    result = build();
  }
  return result;
}

const capitalize = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

export function buildConventionsResult(
  repo: string,
  list: ConventionList,
  status: ConventionStatusFilter,
  limit: number,
): ConventionsResult {
  const matching = list.conventions
    .filter((c) => status === 'all' || c.status === status)
    .sort((a, b) => b.confidence - a.confidence);
  const max = Math.min(Math.max(1, limit), LIMITS.conventionsMax);
  const shown = matching.slice(0, max);
  const truncated = shown.length < matching.length;

  let hint: string | undefined;
  if (matching.length === 0) {
    hint =
      status === 'accepted'
        ? 'No accepted conventions yet. Extract them in the web UI (Conventions tab) or pass status="pending".'
        : `No ${status === 'all' ? '' : `${status} `}conventions. Extract them in the web UI (Conventions tab).`;
  } else if (truncated) {
    hint = `${matching.length - shown.length} more.` + (max < LIMITS.conventionsMax ? ` Raise limit (max ${LIMITS.conventionsMax}).` : '');
  }

  const conventions: ConventionOut[] = shown.map((c) => ({
    rule: c.rule,
    category: c.category ?? 'general',
    evidence_path: c.evidence_path || null,
    confidence: c.confidence,
  }));

  return {
    repo,
    status,
    last_scan_at: list.last_scan_at,
    total: matching.length,
    returned: shown.length,
    truncated,
    conventions,
    ...(hint ? { hint } : {}),
  };
}

const BLAST_RESYNC_HINT = (reason: string): string =>
  `Index is ${reason}; resync the repo in the web UI (Repo → Context) or run POST /repos/:id/resync, then retry.`;

/**
 * Compact blast radius for the model: keeps the server order (rank desc), clamps
 * symbols / callers / endpoints, and keeps `stats` from the server so the totals
 * match the web card. `truncated` says a list was trimmed.
 */
export function buildBlastResult(record: BlastRecord, ctx: { repo: string; pr: number }): BlastResult {
  const meta = new Map(record.changed_symbols.map((s) => [s.name, s]));
  let truncated = false;
  const clamp = <T>(items: readonly T[], max: number): T[] => {
    if (items.length > max) truncated = true;
    return items.slice(0, max);
  };

  const cut = (s: string, max: number): string => {
    if (s.length <= max) return s;
    truncated = true;
    return `${s.slice(0, max - 1)}…`;
  };
  const tags = (items: readonly string[]): string[] =>
    clamp(items, LIMITS.blastEndpointsMax).map((t) => cut(t, LIMITS.blastTagMax));

  const symbols: BlastSymbolOut[] = clamp(record.downstream, LIMITS.blastSymbolsMax).map((d) => ({
    name: d.symbol,
    file: meta.get(d.symbol)?.file ?? null,
    kind: meta.get(d.symbol)?.kind ?? null,
    callers_total: d.callers.length,
    callers: clamp(d.callers, LIMITS.blastCallersPerSymbolMax).map((c) =>
      cut(`${c.file}:${c.line} (${c.name})`, LIMITS.blastCallerEntryMax),
    ),
    endpoints: tags(d.endpoints_affected),
    crons: tags(d.crons_affected),
  }));
  const otherEndpoints = tags(record.other_endpoints);

  const build = (): BlastResult => {
    const hints: string[] = [];
    if (record.degraded) hints.push(BLAST_RESYNC_HINT(record.reason ?? 'unavailable'));
    if (truncated) hints.push('Lists were trimmed; stats cover the whole PR. Open the PR Overview in the web UI for the full map.');
    return {
      repo: ctx.repo,
      pr: ctx.pr,
      degraded: record.degraded,
      reason: record.reason,
      indexed_sha: record.indexed_sha,
      summary: record.summary,
      stats: record.stats,
      symbols,
      other_endpoints: otherEndpoints,
      truncated,
      ...(hints.length ? { hint: hints.join(' ') } : {}),
    };
  };

  // Hard size cap: the counts above don't bound long entries, so drop trailing
  // (lowest-ranked) symbols until the whole result fits. One symbol always stays.
  let result = build();
  while (JSON.stringify(result).length > LIMITS.blastCharsMax && symbols.length > 1) {
    symbols.pop();
    truncated = true;
    result = build();
  }
  return result;
}
