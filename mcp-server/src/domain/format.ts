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
  ConventionList,
  ConventionOut,
  ConventionsResult,
  FindingOut,
  ReviewFinding,
  ReviewRecord,
  ReviewResult,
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

export function formatLines(start: number, end: number): string | null {
  if (!Number.isFinite(start) || start <= 0) return null;
  return end > start ? `${start}-${end}` : String(start);
}

export function toFindingOut(f: ReviewFinding, format: ResponseFormat): FindingOut {
  const concise: FindingOut = {
    severity: f.severity,
    file: f.file,
    lines: formatLines(f.start_line, f.end_line),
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
