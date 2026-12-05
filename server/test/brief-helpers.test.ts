import { describe, it, expect } from 'vitest';
import type { BriefInput, PrFile } from '@devdigest/shared';
import {
  blastFileSet,
  briefLogFields,
  capBlastCallers,
  formatRanges,
  issueMissing,
  newSideRanges,
  prepareBriefFiles,
  type BriefBlastFacts,
} from '../src/modules/brief/helpers.js';
import { HUNKS_BLOCK_MAX_CHARS, MAX_FILES, MAX_HUNKS_PER_FILE } from '../src/modules/_shared/constants.js';

const hunkPatch = (...headers: string[]) => headers.map((h) => `${h}\n+x`).join('\n');

describe('newSideRanges (AC-9)', () => {
  it('reads every hunk, with an omitted count meaning one line', () => {
    expect(newSideRanges(hunkPatch('@@ -1,2 +10,4 @@ fn()', '@@ -20 +30 @@', '@@ -40,3 +50,2 @@'))).toEqual([
      [10, 13],
      [30, 30],
      [50, 51],
    ]);
  });

  it('skips a count of 0 (pure deletion)', () => {
    expect(newSideRanges(hunkPatch('@@ -5,3 +4,0 @@', '@@ -9,1 +8,2 @@'))).toEqual([[8, 9]]);
  });

  it('a file without a patch (binary, deleted, too large) has no valid lines', () => {
    expect(newSideRanges(null)).toEqual([]);
    expect(newSideRanges(undefined)).toEqual([]);
    expect(newSideRanges('')).toEqual([]);
  });

  it('keeps all hunks past the prompt cap of 5', () => {
    const headers = Array.from({ length: 8 }, (_, i) => `@@ -${i * 10 + 1},1 +${i * 10 + 1},2 @@`);
    expect(newSideRanges(hunkPatch(...headers))).toHaveLength(8);
  });
});

describe('formatRanges (AC-6)', () => {
  it('emits +start,count strings only, never body or function-context text', () => {
    const out = formatRanges([hunkPatch('@@ -1,2 +10,4 @@ secretFunctionName()', '@@ -20 +30 @@')]);
    expect(out).toEqual([['+10,4', '+30,1']]);
    expect(JSON.stringify(out)).not.toContain('secretFunctionName');
    expect(JSON.stringify(out)).not.toContain('+x');
  });

  it('stays aligned with the input and gives [] for a file without hunks', () => {
    expect(formatRanges([null, hunkPatch('@@ -1 +1 @@'), undefined])).toEqual([[], ['+1,1'], []]);
  });

  it('caps hunks per file', () => {
    const headers = Array.from({ length: MAX_HUNKS_PER_FILE + 3 }, (_, i) => `@@ -${i + 1} +${i * 10 + 1},2 @@`);
    expect(formatRanges([hunkPatch(...headers)])[0]).toHaveLength(MAX_HUNKS_PER_FILE);
  });

  it('caps the total characters across files', () => {
    const patch = hunkPatch(...Array.from({ length: MAX_HUNKS_PER_FILE }, (_, i) => `@@ -1 +${100000 + i},12 @@`));
    const out = formatRanges(Array.from({ length: 400 }, () => patch));
    const chars = out.flat().join('').length;
    expect(chars).toBeLessThanOrEqual(HUNKS_BLOCK_MAX_CHARS);
    expect(out.flat().length).toBeLessThan(400 * MAX_HUNKS_PER_FILE);
  });
});

describe('prepareBriefFiles', () => {
  const file = (path: string, additions: number, deletions = 0, patch: string | null = null): PrFile => ({
    path,
    additions,
    deletions,
    patch,
  });

  it('puts the biggest change first, merges role and finding lines, and caps at MAX_FILES', () => {
    const files = [file('b.ts', 1), file('a.ts', 1), file('big.ts', 50, 5, '@@ -1 +1,3 @@\n+x')];
    const out = prepareBriefFiles(files, {
      groups: [
        { role: 'core', files: [{ path: 'big.ts', additions: 50, deletions: 5, finding_lines: [2, 9] }] },
      ],
      split_suggestion: { too_big: false, total_lines: 57, proposed_splits: [] },
    });
    expect(out.files.map((f) => f.path)).toEqual(['big.ts', 'a.ts', 'b.ts']);
    expect(out.files[0]).toMatchObject({ role: 'core', findingLines: [2, 9], ranges: ['+1,3'] });
    expect(out.files[1]).not.toHaveProperty('role');
    expect(out.files[1]!.findingLines).toEqual([]);
    expect(out.moreFiles).toBe(0);

    const many = Array.from({ length: MAX_FILES + 4 }, (_, i) => file(`f${String(i).padStart(3, '0')}.ts`, 1));
    const capped = prepareBriefFiles(many);
    expect(capped.files).toHaveLength(MAX_FILES);
    expect(capped.moreFiles).toBe(4);
  });
});

describe('capBlastCallers and blastFileSet (Q24, SI4)', () => {
  const callers = (n: number, prefix: string) =>
    Array.from({ length: n }, (_, i) => ({ name: `c${i}`, file: `${prefix}${i}.ts`, line: i + 1 }));
  const blast: BriefBlastFacts = {
    degraded: false,
    reason: null,
    summary: 's',
    changed_symbols: [
      { name: 'a', file: 'src/a.ts' },
      { name: 'b', file: 'src/b.ts' },
    ],
    downstream: [
      { symbol: 'a', callers: callers(30, 'a') },
      { symbol: 'b', callers: callers(30, 'b') },
    ],
  };

  it('caps callers at 10 per symbol and 50 in total, keeping symbols whole', () => {
    const perSymbol = capBlastCallers(blast, 50, 10);
    expect(perSymbol.callers).toHaveLength(20);
    expect(perSymbol.callers.filter((c) => c.symbol === 'a')).toHaveLength(10);
    expect(perSymbol.symbols).toEqual([
      { name: 'a', file: 'src/a.ts' },
      { name: 'b', file: 'src/b.ts' },
    ]);
    expect(perSymbol.callers[0]).toEqual({ symbol: 'a', file: 'a0.ts', line: 1 });

    const total = capBlastCallers({ ...blast, downstream: [{ symbol: 'a', callers: callers(30, 'a') }, ...Array.from({ length: 6 }, (_, i) => ({ symbol: `s${i}`, callers: callers(10, `s${i}-`) }))] }, 50, 10);
    expect(total.callers).toHaveLength(50);
  });

  it('blastFileSet covers the full answer, not the capped one', () => {
    const files = blastFileSet(blast);
    expect(files.has('src/a.ts')).toBe(true);
    expect(files.has('a29.ts')).toBe(true);
    expect(files.has('b29.ts')).toBe(true);
    expect(files.size).toBe(2 + 60);
  });
});

describe('issueMissing (SI3)', () => {
  it('keeps only issue refs, in both forms', () => {
    expect(
      issueMissing([
        { ref: '#12', reason: 'not_found' },
        { ref: 'other/repo#7', reason: 'host_not_allowlisted' },
        { ref: 'https://linear.app/acme/ACM-1', reason: 'host_not_allowlisted' },
        { ref: 'docs/plans/old.md', reason: 'not_present_at_head' },
      ]),
    ).toEqual([
      { input: 'issue', ref: '#12', reason: 'not_found' },
      { input: 'issue', ref: 'other/repo#7', reason: 'host_not_allowlisted' },
    ]);
  });
});

describe('briefLogFields (AC-21)', () => {
  it('holds ids, numbers, kinds and refs only, never text', () => {
    const inputs: BriefInput[] = [{ kind: 'issue', ref: '#12', tokens: 7, truncated: false, dropped: false }];
    const fields = briefLogFields({
      prId: 'p1',
      headSha: 'abc',
      provider: 'openrouter',
      model: 'm',
      tokensIn: 10,
      tokensOut: 5,
      costUsd: 0.1,
      tokensEst: 99,
      inputs,
      missing: [{ input: 'docs', reason: 'no_clone' }],
      dropped: { risks: 1, review_focus: 2 },
      attempts: 1,
      durationMs: 42,
      // an accidental extra field must not leak into the log
      ...({ summary: 'SECRET MODEL TEXT', body: 'SECRET BODY' } as object),
    } as Parameters<typeof briefLogFields>[0]);
    expect(Object.keys(fields).sort()).toEqual(
      [
        'attempts', 'costUsd', 'dropped', 'durationMs', 'feature', 'headSha', 'inputs', 'missing',
        'model', 'prId', 'provider', 'tokensEst', 'tokensIn', 'tokensOut',
      ].sort(),
    );
    expect(fields.feature).toBe('risk_brief');
    expect(JSON.stringify(fields)).not.toContain('SECRET');
    expect(fields.inputs).toEqual(inputs);
  });
});
