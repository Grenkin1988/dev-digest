import { describe, expect, it } from 'vitest';
import {
  activeFindings,
  buildBlastResult,
  buildConventionsResult,
  buildReviewResult,
  filterMinSeverity,
  pickReview,
  sortFindings,
  truncate,
} from '../src/domain/format.js';
import { LIMITS } from '../src/constants.js';
import type { BlastRecord, ReviewFinding } from '../src/domain/types.js';
import { finding, review } from './helpers.js';

const ctx = { repo: 'acme/payments-api', pr: 482 };
const concise = { limit: 20, format: 'concise' as const };
const size = (v: unknown): number => JSON.stringify(v).length;

describe('sorting and severity filter', () => {
  it('sorts by severity, then confidence descending', () => {
    const sorted = sortFindings([
      finding({ title: 's-hi', severity: 'SUGGESTION', confidence: 0.9 }),
      finding({ title: 'w-lo', severity: 'WARNING', confidence: 0.2 }),
      finding({ title: 'c', severity: 'CRITICAL', confidence: 0.1 }),
      finding({ title: 'w-hi', severity: 'WARNING', confidence: 0.8 }),
    ]);
    expect(sorted.map((f) => f.title)).toEqual(['c', 'w-hi', 'w-lo', 's-hi']);
  });

  it('severity means "this level and above" (D2)', () => {
    const all = [
      finding({ severity: 'CRITICAL' }),
      finding({ severity: 'WARNING' }),
      finding({ severity: 'SUGGESTION' }),
    ];
    expect(filterMinSeverity(all, 'WARNING').map((f) => f.severity)).toEqual(['CRITICAL', 'WARNING']);
    expect(filterMinSeverity(all, 'CRITICAL')).toHaveLength(1);
    expect(filterMinSeverity(all, 'SUGGESTION')).toHaveLength(3);
    expect(filterMinSeverity(all)).toHaveLength(3);
  });
});

describe('dismissed findings (D7: mirrors smart-diff latestActiveFindings)', () => {
  it('activeFindings excludes dismissed, keeps accepted', () => {
    const r = review({
      findings: [
        finding({ title: 'keep' }),
        finding({ title: 'acc', accepted_at: '2026-01-01T00:00:00Z' }),
        finding({ title: 'gone', dismissed_at: '2026-01-01T00:00:00Z' }),
      ],
    });
    expect(activeFindings(r).map((f) => f.title)).toEqual(['keep', 'acc']);
  });

  it('a review whose findings are all dismissed yields total 0', () => {
    const r = review({
      findings: [finding({ dismissed_at: 'x' }), finding({ severity: 'CRITICAL', dismissed_at: 'x' })],
    });
    const out = buildReviewResult(r, ctx, concise);
    expect(out.total).toBe(0);
    expect(out.returned).toBe(0);
    expect(out.counts).toEqual({ CRITICAL: 0, WARNING: 0, SUGGESTION: 0 });
    expect(out.findings).toEqual([]);
    expect(out.truncated).toBe(false);
  });
});

describe('pickReview', () => {
  const a = review({ id: 'a', created_at: '2026-01-01T00:00:00Z', agent_id: 'ag1', run_id: 'r1' });
  const b = review({ id: 'b', created_at: '2026-02-01T00:00:00Z', agent_id: 'ag2', run_id: 'r2' });
  const summary = review({ id: 's', kind: 'summary', created_at: '2026-03-01T00:00:00Z' });

  it('takes the newest kind=review, ignoring other kinds', () => {
    expect(pickReview([a, summary, b])?.id).toBe('b');
  });
  it('filters by agent and by run', () => {
    expect(pickReview([a, b], { agentId: 'ag1' })?.id).toBe('a');
    expect(pickReview([a, b], { runId: 'r2' })?.id).toBe('b');
    expect(pickReview([a, b], { agentId: 'zz' })).toBeUndefined();
  });
});

describe('buildReviewResult', () => {
  it('counts and total are taken before severity/limit filters', () => {
    const r = review({
      findings: [
        finding({ severity: 'CRITICAL' }),
        finding({ severity: 'WARNING' }),
        finding({ severity: 'SUGGESTION' }),
        finding({ severity: 'SUGGESTION' }),
      ],
    });
    const out = buildReviewResult(r, ctx, { severity: 'WARNING', limit: 1, format: 'concise' });
    expect(out.counts).toEqual({ CRITICAL: 1, WARNING: 1, SUGGESTION: 2 });
    expect(out.total).toBe(4);
    expect(out.returned).toBe(1);
    expect(out.truncated).toBe(true);
    expect(out.findings[0]?.severity).toBe('CRITICAL');
  });

  it('truncation hint says how many more and how to narrow', () => {
    const r = review({ findings: Array.from({ length: 5 }, () => finding({ severity: 'SUGGESTION' })) });
    const out = buildReviewResult(r, ctx, { limit: 2, format: 'concise' });
    expect(out.truncated).toBe(true);
    expect(out.hint).toBe('3 more. Narrow with severity="WARNING" or raise limit (max 30).');
  });

  it('hints about hidden lower severities when not truncated', () => {
    const r = review({ findings: [finding({ severity: 'CRITICAL' }), finding({ severity: 'SUGGESTION' })] });
    const out = buildReviewResult(r, ctx, { severity: 'CRITICAL', limit: 20, format: 'concise' });
    expect(out.truncated).toBe(false);
    expect(out.hint).toBe('1 lower-severity findings hidden by severity="CRITICAL".');
  });

  it('concise findings carry only {severity,file,lines,title}', () => {
    const r = review({ findings: [finding({ start_line: 45, end_line: 52, suggestion: 's' })] });
    const f = buildReviewResult(r, ctx, concise).findings[0];
    expect(Object.keys(f ?? {}).sort()).toEqual(['file', 'lines', 'severity', 'title']);
    expect(f?.lines).toBe('45-52');
  });

  it('formats single-line and missing line ranges', () => {
    const r = review({
      findings: [
        finding({ title: 'one', start_line: 12, end_line: 12, confidence: 0.9 }),
        finding({ title: 'none', start_line: 0, end_line: 0, confidence: 0.1 }),
      ],
    });
    const out = buildReviewResult(r, ctx, concise).findings;
    expect(out.map((f) => f.lines)).toEqual(['12', null]);
  });

  it('detailed truncates rationale to 400 and suggestion to 200 and adds fields', () => {
    const r = review({
      findings: [finding({ rationale: 'r'.repeat(900), suggestion: 's'.repeat(900), accepted_at: 'x', kind: null })],
    });
    const f = buildReviewResult(r, ctx, { limit: 20, format: 'detailed' }).findings[0];
    expect(f?.rationale?.length).toBe(400);
    expect(f?.rationale?.endsWith('…')).toBe(true);
    expect(f?.suggestion?.length).toBe(200);
    expect(f?.accepted).toBe(true);
    expect(f?.kind).toBe('finding');
    expect(f).toHaveProperty('id');
    expect(f).toHaveProperty('category');
    expect(f).toHaveProperty('confidence');
  });

  it('truncates the summary to 400 and falls back on a missing verdict', () => {
    const out = buildReviewResult(review({ summary: 'x'.repeat(1000), verdict: null }), ctx, concise);
    expect(out.summary.length).toBe(400);
    expect(out.verdict).toBe('unknown');
  });

  it('clamps limit to the max of 30', () => {
    const r = review({ findings: Array.from({ length: 40 }, () => finding()) });
    expect(buildReviewResult(r, ctx, { limit: 99, format: 'concise' }).returned).toBe(30);
  });

  describe('size budgets', () => {
    const seed = review({
      verdict: 'request_changes',
      score: 61,
      summary: 'Solid middleware approach, but a Stripe secret key is committed in the repository history.',
      findings: [
        finding({ severity: 'CRITICAL', file: 'src/config.ts', start_line: 12, end_line: 12, title: 'Hardcoded Stripe secret key in commit' }),
        finding({ severity: 'WARNING', file: 'src/api/users.ts', start_line: 45, end_line: 52, title: 'N+1 query in user list endpoint' }),
      ],
    });

    it('seed-like concise result is <= 2000 chars', () => {
      expect(size(buildReviewResult(seed, ctx, concise))).toBeLessThanOrEqual(2000);
    });

    const many = (): ReviewFinding[] =>
      Array.from({ length: 200 }, (_, i) =>
        finding({
          severity: (['CRITICAL', 'WARNING', 'SUGGESTION'] as const)[i % 3] ?? 'WARNING',
          file: `src/modules/some/deep/path/file-${i}.ts`,
          title: `A reasonably long finding title number ${i} describing the issue`,
          rationale: 'r'.repeat(2000),
          suggestion: 's'.repeat(2000),
        }),
      );

    it('200 findings at default concise settings are <= 4000 chars', () => {
      const out = buildReviewResult(review({ summary: 'x'.repeat(2000), findings: many() }), ctx, concise);
      expect(out.total).toBe(200);
      expect(out.returned).toBe(20);
      expect(size(out)).toBeLessThanOrEqual(4000);
    });

    it('detailed limit=30 is clamped to 20 and stays <= 24000 chars even with max-length text', () => {
      const long = many().map((f, i) => ({
        ...f,
        id: `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`, // real UUID length
        title: 't'.repeat(500),
      }));
      const out = buildReviewResult(review({ summary: 'x'.repeat(2000), findings: long }), ctx, {
        limit: 30,
        format: 'detailed',
      });
      expect(out.returned).toBe(20);
      expect(out.truncated).toBe(true);
      expect(out.hint).toContain('response_format="concise" (up to 30)');
      expect(size(out)).toBeLessThanOrEqual(24000);
    });

    it('caps titles at 120 chars in both formats', () => {
      const r = review({ findings: [finding({ title: 't'.repeat(500) })] });
      expect(buildReviewResult(r, ctx, concise).findings[0]?.title.length).toBe(120);
      expect(buildReviewResult(r, ctx, { limit: 20, format: 'detailed' }).findings[0]?.title.length).toBe(120);
    });
  });
});

describe('truncate', () => {
  it('leaves short text and cuts long text with an ellipsis', () => {
    expect(truncate('abc', 5)).toBe('abc');
    expect(truncate('abcdefgh', 5)).toBe('abcd…');
  });
});

describe('buildConventionsResult', () => {
  const list = {
    last_scan_at: '2026-11-25T00:00:00Z',
    conventions: [
      { rule: 'A', status: 'accepted', category: 'imports', evidence_path: 'src/a.ts', confidence: 0.5 },
      { rule: 'B', status: 'accepted', category: null, evidence_path: '', confidence: 0.9 },
      { rule: 'C', status: 'pending', category: 'x', evidence_path: 'c.ts', confidence: 0.7 },
    ],
  };

  it('filters by status and sorts by confidence', () => {
    const out = buildConventionsResult('a/b', list, 'accepted', 30);
    expect(out.conventions.map((c) => c.rule)).toEqual(['B', 'A']);
    expect(out.conventions[0]).toEqual({ rule: 'B', category: 'general', evidence_path: null, confidence: 0.9 });
    expect(out.total).toBe(2);
    expect(out.hint).toBeUndefined();
  });

  it('all returns every status', () => {
    expect(buildConventionsResult('a/b', list, 'all', 30).total).toBe(3);
  });

  it('empty accepted result has total 0 and the UI hint', () => {
    const out = buildConventionsResult('a/b', { conventions: [], last_scan_at: null }, 'accepted', 30);
    expect(out.total).toBe(0);
    expect(out.hint).toBe(
      'No accepted conventions yet. Extract them in the web UI (Conventions tab) or pass status="pending".',
    );
  });

  it('limit truncates with a hint', () => {
    const out = buildConventionsResult('a/b', list, 'all', 1);
    expect(out.returned).toBe(1);
    expect(out.truncated).toBe(true);
    expect(out.hint).toBe('2 more. Raise limit (max 50).');
  });
});

describe('buildBlastResult', () => {
  const record = (over: Partial<BlastRecord> = {}): BlastRecord => ({
    changed_symbols: [{ name: 'getContext', file: 'src/ctx.ts', kind: 'function' }],
    downstream: [
      {
        symbol: 'getContext',
        callers: [{ name: 'routes', file: 'src/routes.ts', line: 12 }],
        endpoints_affected: ['GET /agents'],
        crons_affected: ['job:x'],
      },
    ],
    summary: '1 changed symbol reaches 1 caller, 1 endpoint and 1 cron.',
    degraded: false,
    reason: null,
    indexed_sha: 'abc',
    stats: { symbols: 1, callers: 1, endpoints: 1, crons: 1 },
    other_endpoints: [],
    ...over,
  });

  it('compacts callers to "path:line (name)" and keeps server stats and order', () => {
    const out = buildBlastResult(record(), ctx);
    expect(out).toMatchObject({
      repo: ctx.repo,
      pr: ctx.pr,
      degraded: false,
      stats: { symbols: 1, callers: 1, endpoints: 1, crons: 1 },
      truncated: false,
    });
    expect(out.symbols).toEqual([
      {
        name: 'getContext',
        file: 'src/ctx.ts',
        kind: 'function',
        callers_total: 1,
        callers: ['src/routes.ts:12 (routes)'],
        endpoints: ['GET /agents'],
        crons: ['job:x'],
      },
    ]);
    expect(out.hint).toBeUndefined();
  });

  it('file and kind are null for a symbol that is not in changed_symbols', () => {
    const out = buildBlastResult(record({ changed_symbols: [] }), ctx);
    expect(out.symbols[0]).toMatchObject({ name: 'getContext', file: null, kind: null });
  });

  it('clamps symbols, callers, endpoints, crons and other_endpoints, sets truncated and a hint', () => {
    const many = (n: number, f: (i: number) => string) => Array.from({ length: n }, (_, i) => f(i));
    const out = buildBlastResult(
      record({
        downstream: many(LIMITS.blastSymbolsMax + 3, (i) => `sym${i}`).map((symbol) => ({
          symbol,
          callers: many(LIMITS.blastCallersPerSymbolMax + 4, (i) => `c${i}`).map((name, i) => ({
            name,
            file: `src/${name}.ts`,
            line: i + 1,
          })),
          endpoints_affected: many(LIMITS.blastEndpointsMax + 2, (i) => `GET /e${i}`),
          crons_affected: many(LIMITS.blastEndpointsMax + 2, (i) => `job:${i}`),
        })),
        other_endpoints: many(LIMITS.blastEndpointsMax + 2, (i) => `GET /o${i}`),
      }),
      ctx,
    );
    expect(out.truncated).toBe(true);
    expect(out.symbols).toHaveLength(LIMITS.blastSymbolsMax);
    const first = out.symbols[0]!;
    expect(first.callers).toHaveLength(LIMITS.blastCallersPerSymbolMax);
    expect(first.callers_total).toBe(LIMITS.blastCallersPerSymbolMax + 4);
    expect(first.endpoints).toHaveLength(LIMITS.blastEndpointsMax);
    expect(first.crons).toHaveLength(LIMITS.blastEndpointsMax);
    expect(out.other_endpoints).toHaveLength(LIMITS.blastEndpointsMax);
    // server order kept
    expect(out.symbols.map((s) => s.name)).toEqual(
      many(LIMITS.blastSymbolsMax, (i) => `sym${i}`),
    );
    expect(out.hint).toContain('trimmed');
  });

  it('degraded results carry a resync hint naming the reason', () => {
    const out = buildBlastResult(record({ degraded: true, reason: 'index_partial' }), ctx);
    expect(out).toMatchObject({ degraded: true, reason: 'index_partial', truncated: false });
    expect(out.hint).toContain('index_partial');
    expect(out.hint).toContain('resync');
  });

  it('50 symbols x 20 long-path callers stays within 8,000 chars', () => {
    const longPath = (s: number, c: number) =>
      `packages/very/deep/nested/module/structure/feature-${s}/components/internal/handlers/caller-file-number-${c}.ts`;
    const out = buildBlastResult(
      record({
        changed_symbols: [],
        downstream: Array.from({ length: 50 }, (_, s) => ({
          symbol: `changedSymbolWithALongName${s}`,
          callers: Array.from({ length: 20 }, (_, c) => ({
            name: `callerFunctionName${c}`,
            file: longPath(s, c),
            line: c + 1,
          })),
          endpoints_affected: [],
          crons_affected: [],
        })),
        stats: { symbols: 50, callers: 1000, endpoints: 600, crons: 0 },
      }),
      ctx,
    );
    expect(out.truncated).toBe(true);
    expect(size(out)).toBeLessThanOrEqual(8000);
  });

  it('worst case with full endpoint/cron lists and oversized entries stays within blastCharsMax', () => {
    const longPath = (s: number, c: number) =>
      `packages/very/deep/nested/module/structure/feature-${s}/components/internal/handlers/caller-file-number-${c}.ts`;
    const out = buildBlastResult(
      record({
        changed_symbols: [],
        downstream: Array.from({ length: 50 }, (_, s) => ({
          symbol: `changedSymbolWithALongName${s}`,
          callers: Array.from({ length: 20 }, (_, c) => ({
            name: `callerFunctionName${c}`.repeat(c === 0 ? 20 : 1), // one oversized entry
            file: longPath(s, c),
            line: c + 1,
          })),
          endpoints_affected: Array.from({ length: 12 }, (_, e) => `GET /api/v1/some/long/resource/path/${s}/${e}`),
          crons_affected: Array.from({ length: 12 }, (_, e) => `job:${'x'.repeat(200)}-${e}`),
        })),
        other_endpoints: Array.from({ length: 12 }, (_, e) => `POST /api/v1/unattributed/endpoint/${e}`),
        stats: { symbols: 50, callers: 1000, endpoints: 600, crons: 600 },
      }),
      ctx,
    );
    expect(size(out)).toBeLessThanOrEqual(LIMITS.blastCharsMax);
    expect(out.truncated).toBe(true);
    expect(out.symbols.length).toBeGreaterThanOrEqual(1);
    expect(out.stats).toEqual({ symbols: 50, callers: 1000, endpoints: 600, crons: 600 });
    for (const sym of out.symbols) {
      for (const c of sym.callers) expect(c.length).toBeLessThanOrEqual(LIMITS.blastCallerEntryMax);
      for (const t of [...sym.endpoints, ...sym.crons]) expect(t.length).toBeLessThanOrEqual(LIMITS.blastTagMax);
    }
    expect(out.symbols[0]!.crons[0]!.endsWith('…')).toBe(true);
  });
});
