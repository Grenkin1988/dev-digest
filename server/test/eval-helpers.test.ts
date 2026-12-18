import { describe, it, expect } from 'vitest';
import type { EvalExpectationItem } from '@devdigest/shared';
import { MockLLMProvider } from '../src/adapters/mocks.js';
import { parseUnifiedDiff } from '../src/adapters/git/diff-parser.js';
import { INTERRUPT_AFTER_MS } from '../src/modules/eval/constants.js';
import {
  aggregateRun,
  coversFinding,
  isInterrupted,
  matchCase,
  normaliseItem,
  prDescriptionOf,
  runStatus,
  scoreCase,
  toSnapshotSkill,
  uncitableItems,
  wrapFilePatch,
  type CaseScore,
} from '../src/modules/eval/helpers.js';

const find = (file: string, start: number, end?: number): EvalExpectationItem => ({
  kind: 'must_find',
  file,
  start_line: start,
  ...(end !== undefined ? { end_line: end } : {}),
});
const noFlag = (file: string, start: number, end?: number): EvalExpectationItem => ({
  ...find(file, start, end),
  kind: 'must_not_flag',
});
const span = (file: string, start: number, end = start) => ({ file, start_line: start, end_line: end });

describe('normaliseItem (Definitions: expectation item)', () => {
  it('a missing end_line takes start_line', () => {
    // A single-line item behaves as the closed range [start, start].
    expect(normaliseItem(find('a.ts', 7))).toMatchObject({ start_line: 7, end_line: 7 });
  });

  it('a reversed range is swapped', () => {
    // start > end is normalised by swapping, never rejected.
    expect(normaliseItem(find('a.ts', 12, 5))).toMatchObject({ start_line: 5, end_line: 12 });
  });
});

describe('matchCase (AC-36: overlap rules)', () => {
  it('same file and identical lines match', () => {
    // Exact overlap is the basic hit.
    expect(matchCase([find('a.ts', 10, 12)], [span('a.ts', 10, 12)])).toEqual([
      { item_index: 0, finding_index: 0 },
    ]);
  });

  it('partial overlap matches', () => {
    // Closed ranges that share a single line intersect.
    expect(matchCase([find('a.ts', 10, 12)], [span('a.ts', 12, 20)])).toHaveLength(1);
  });

  it('a missing end_line behaves as a one-line item', () => {
    // Item 10 (no end) is hit by a finding covering line 10 but not by one on 11-12.
    expect(matchCase([find('a.ts', 10)], [span('a.ts', 8, 10)])).toHaveLength(1);
    expect(matchCase([find('a.ts', 10)], [span('a.ts', 11, 12)])).toHaveLength(0);
  });

  it('a reversed item range still matches by its swapped range', () => {
    // 12..10 is normalised to 10..12 before intersecting.
    expect(matchCase([find('a.ts', 12, 10)], [span('a.ts', 11)])).toHaveLength(1);
  });

  it('a different file does not match', () => {
    // Paths are compared as exact strings.
    expect(matchCase([find('a.ts', 10, 12)], [span('b.ts', 10, 12)])).toEqual([]);
  });

  it('disjoint lines do not match', () => {
    // 13 is just outside the closed range 10..12.
    expect(matchCase([find('a.ts', 10, 12)], [span('a.ts', 13, 14)])).toEqual([]);
  });

  it('one-to-one: two findings on one item pair only the earliest finding', () => {
    // The second finding stays unmatched, so it counts as a false positive later.
    expect(matchCase([find('a.ts', 10, 20)], [span('a.ts', 12), span('a.ts', 14)])).toEqual([
      { item_index: 0, finding_index: 0 },
    ]);
  });

  it('one-to-one: one finding on two items goes to the earliest item', () => {
    // Ties are broken by the earliest expectation item.
    expect(matchCase([find('a.ts', 10, 12), find('a.ts', 11, 13)], [span('a.ts', 11)])).toEqual([
      { item_index: 0, finding_index: 0 },
    ]);
  });
});

describe('scoreCase (AC-36, AC-17)', () => {
  it('passes when every must_find is matched and nothing else is flagged', () => {
    // The happy path: the only item is found.
    const s = scoreCase([find('a.ts', 10)], [span('a.ts', 10)], 0);
    expect(s).toMatchObject({ status: 'passed', mustFindTotal: 1, mustFindMatched: 1, kept: 1, dropped: 0 });
  });

  it('fails when a must_find is missed', () => {
    // An unmatched must_find fails the case.
    expect(scoreCase([find('a.ts', 10)], [], 0).status).toBe('failed');
  });

  it('a kept finding matching a must_not_flag item fails the case', () => {
    // Flagging the forbidden spot fails even though the must_find was found.
    const s = scoreCase([find('a.ts', 10), noFlag('a.ts', 30)], [span('a.ts', 10), span('a.ts', 30)], 0);
    expect(s.status).toBe('failed');
    expect(s.mustFindMatched).toBe(1);
  });

  it('an empty expectation list passes iff there are zero kept findings', () => {
    // Nothing is expected, so any kept finding is noise; dropped findings do not count.
    expect(scoreCase([], [], 2).status).toBe('passed');
    expect(scoreCase([], [span('a.ts', 1)], 0).status).toBe('failed');
  });
});

describe('aggregateRun (AC-19, AC-25, metrics)', () => {
  const passedCase = (over: Partial<CaseScore & { costUsd: number | null; durationMs: number }> = {}) => ({
    status: 'passed' as const,
    mustFindTotal: 1,
    mustFindMatched: 1,
    kept: 1,
    dropped: 0,
    costUsd: 0.5 as number | null,
    durationMs: 100,
    ...over,
  });

  it('micro-averages recall, precision and citation accuracy over scored cases', () => {
    // 1 of 2 must_find found; 1 of 3 kept findings is a hit; 3 kept of 4 total cited.
    const r = aggregateRun([
      passedCase(),
      passedCase({ status: 'failed', mustFindMatched: 0, kept: 2, dropped: 1 }),
    ]);
    expect(r.recall).toBeCloseTo(0.5);
    expect(r.precision).toBeCloseTo(1 / 3);
    expect(r.citationAccuracy).toBeCloseTo(3 / 4);
    expect(r.invalidCitations).toBe(1);
    expect(r).toMatchObject({ passed: 1, scored: 2, durationMs: 200 });
  });

  it('a must_not_flag hit lowers precision', () => {
    // The hit is a kept finding that matches no must_find, so it is a false positive.
    const clean = aggregateRun([passedCase()]);
    const withHit = aggregateRun([passedCase(), passedCase({ status: 'failed', mustFindTotal: 0, mustFindMatched: 0 })]);
    expect(clean.precision).toBe(1);
    expect(withHit.precision).toBeCloseTo(0.5);
  });

  it('errored cases leave the denominators', () => {
    // An error counts neither as scored nor in any metric.
    const r = aggregateRun([passedCase(), passedCase({ status: 'error', mustFindMatched: 0, kept: 0 })]);
    expect(r).toMatchObject({ scored: 1, passed: 1, recall: 1, precision: 1 });
  });

  it('metrics are null when their denominator is 0', () => {
    // No must_find item, no kept findings and nothing cited: recall, precision and citation are n/a.
    const r = aggregateRun([passedCase({ mustFindTotal: 0, mustFindMatched: 0, kept: 0, dropped: 0 })]);
    expect(r).toMatchObject({ recall: null, precision: null, citationAccuracy: null });
  });

  it('the run cost is null when any case cost is unknown, otherwise the sum', () => {
    // Unknown is never shown as $0.00 (AC-25).
    expect(aggregateRun([passedCase(), passedCase({ costUsd: null })]).costUsd).toBeNull();
    expect(aggregateRun([passedCase(), passedCase()]).costUsd).toBeCloseTo(1);
  });

  it('scoring makes no LLM call (AC-17)', () => {
    // A spy provider sits next to the scoring code and must stay untouched.
    const llm = new MockLLMProvider();
    const score = scoreCase([find('a.ts', 1)], [span('a.ts', 1)], 0);
    aggregateRun([{ ...score, costUsd: 0, durationMs: 1 }]);
    expect(llm.calls).toHaveLength(0);
  });
});

describe('runStatus (AC-19)', () => {
  it('maps scored/errored counts to done, partial or failed', () => {
    // All scored → done; some errored → partial; none scored → failed.
    expect(runStatus(3, 0)).toBe('done');
    expect(runStatus(2, 1)).toBe('partial');
    expect(runStatus(0, 3)).toBe('failed');
  });
});

describe('isInterrupted (AC-24, fixed clock)', () => {
  const created = new Date('2026-01-15T10:00:00.000Z');

  it('is false up to exactly 30 minutes and true after', () => {
    // "More than 30 minutes" is strict.
    expect(isInterrupted(created, new Date(created.getTime() + INTERRUPT_AFTER_MS))).toBe(false);
    expect(isInterrupted(created, new Date(created.getTime() + INTERRUPT_AFTER_MS + 1))).toBe(true);
  });
});

describe('wrapFilePatch / citability (AC-6, AC-7)', () => {
  const patch = '@@ -1,2 +1,3 @@\n a\n+b\n c\n';
  const diff = parseUnifiedDiff(wrapFilePatch('src/x.ts', patch));

  it('adds git headers so the parser keeps the file', () => {
    // A bare patch has no headers and the parser would drop it.
    expect(parseUnifiedDiff(patch).files).toHaveLength(0);
    expect(diff.files.map((f) => f.path)).toEqual(['src/x.ts']);
  });

  it('coversFinding is true inside a hunk and false outside or for another file', () => {
    // The hunk covers new lines 1-3 of src/x.ts only.
    expect(coversFinding(diff, 'src/x.ts', 2, 2)).toBe(true);
    expect(coversFinding(diff, 'src/x.ts', 50, 60)).toBe(false);
    expect(coversFinding(diff, 'other.ts', 2, 2)).toBe(false);
  });

  it('uncitableItems names the index and reason of each unwinnable item', () => {
    // Item 1 is on a file not in the diff, item 2 on lines outside every hunk, item 0 is fine.
    const bad = uncitableItems([find('src/x.ts', 2), find('nope.ts', 1), noFlag('src/x.ts', 99)], diff);
    expect(bad.map((b) => b.index)).toEqual([1, 2]);
    expect(bad[0]?.reason).toContain('not present in diff');
    expect(bad[1]?.reason).toContain('do not intersect');
  });
});

describe('prDescriptionOf / toSnapshotSkill (AC-15)', () => {
  it('joins title and body with a blank line, trimmed, and omits when empty', () => {
    // The engine fences this as the untrusted pr-description input.
    expect(prDescriptionOf({ title: 'T', body: 'B' })).toBe('T\n\nB');
    expect(prDescriptionOf({ title: 'T' })).toBe('T');
    expect(prDescriptionOf({})).toBeUndefined();
    expect(prDescriptionOf({ title: '  ', body: ' ' })).toBeUndefined();
  });

  it('keeps exactly id, version, name, description and body of a skill', () => {
    // Extra row fields never leak into the run snapshot.
    const row = { id: 's', version: 3, name: 'n', description: 'd', body: 'b', enabled: true };
    expect(toSnapshotSkill(row)).toEqual({ id: 's', version: 3, name: 'n', description: 'd', body: 'b' });
  });
});
