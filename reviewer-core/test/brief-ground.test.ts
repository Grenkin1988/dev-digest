/**
 * Grounding gate for the brief (`brief/ground.ts`): focus lines must sit inside
 * new-side ranges, risk refs inside changed or blast files, caps, `dropped`.
 */
import { describe, it, expect } from 'vitest';
import {
  groundBrief,
  BriefOutputError,
  MAX_FOCUS,
  MAX_RISKS,
  SUMMARY_MAX_CHARS,
  type BriefGroundFacts,
  type BriefModelOutput,
} from '../src/index.js';

const facts = (): BriefGroundFacts => ({
  changedFiles: new Map([
    ['src/a.ts', [[10, 20], [50, 55]]],
    ['src/b.ts', [[1, 3]]],
  ]),
  blastFiles: new Set(['src/caller.ts']),
});

const risk = (
  refs: BriefModelOutput['risks'][number]['refs'],
  title = 'r',
): BriefModelOutput['risks'][number] => ({
  kind: 'k',
  title,
  explanation: 'e',
  severity: 'high',
  refs,
});

const out = (over: Partial<BriefModelOutput> = {}): BriefModelOutput => ({
  summary: 'It does X.',
  risks: [],
  review_focus: [],
  ...over,
});

describe('groundBrief', () => {
  it('keeps focus items whose line is inside any hunk range and drops the rest (AC-9, AC-12)', () => {
    const g = groundBrief(
      out({
        review_focus: [
          { file: 'src/a.ts', line: 15, reason: 'in first hunk' },
          { file: 'src/a.ts', line: 52, reason: 'in second hunk' },
          { file: 'src/a.ts', line: 30, reason: 'between hunks' },
          { file: 'src/missing.ts', line: 1, reason: 'not changed' },
          { file: 'src/caller.ts', line: 1, reason: 'blast file is not a focus target' },
        ],
      }),
      facts(),
    );
    expect(g.review_focus.map((f) => f.line)).toEqual([15, 52]);
    expect(g.dropped).toEqual({ risks: 0, review_focus: 3 });
  });

  it('treats range ends as inclusive', () => {
    const g = groundBrief(
      out({
        review_focus: [
          { file: 'src/a.ts', line: 10, reason: 'start' },
          { file: 'src/a.ts', line: 20, reason: 'end' },
          { file: 'src/a.ts', line: 21, reason: 'past end' },
        ],
      }),
      facts(),
    );
    expect(g.review_focus.map((f) => f.line)).toEqual([10, 20]);
  });

  it('keeps a risk ref for a changed file or a blast-radius file (SI4) and drops a risk with no valid ref', () => {
    const g = groundBrief(
      out({
        risks: [
          risk([{ file: 'src/a.ts', line_start: 10, line_end: 12 }], 'changed'),
          risk([{ file: 'src/caller.ts', line_start: null, line_end: null }], 'blast'),
          risk([{ file: 'src/invented.ts', line_start: 1, line_end: 1 }], 'invented'),
          risk([], 'no refs'),
        ],
      }),
      facts(),
    );
    expect(g.risks.map((r) => r.title)).toEqual(['changed', 'blast']);
    expect(g.dropped.risks).toBe(2);
  });

  it('removes an invalid ref but keeps the risk when another ref is valid', () => {
    const g = groundBrief(
      out({
        risks: [
          risk([
            { file: 'src/invented.ts', line_start: 1, line_end: 1 },
            { file: 'src/b.ts', line_start: 1, line_end: 2 },
          ]),
        ],
      }),
      facts(),
    );
    expect(g.risks).toHaveLength(1);
    expect(g.risks[0]!.refs).toEqual([{ file: 'src/b.ts', line_start: 1, line_end: 2 }]);
  });

  it('keeps the file and omits an invalid range (Q25)', () => {
    const g = groundBrief(
      out({
        risks: [
          risk([
            { file: 'src/a.ts', line_start: 12, line_end: 5 },
            { file: 'src/a.ts', line_start: 0, line_end: 3 },
            { file: 'src/a.ts', line_start: null, line_end: 9 },
            { file: 'src/a.ts', line_start: 14, line_end: null },
            { file: 'src/a.ts', line_start: 14, line_end: 14 },
          ]),
        ],
      }),
      facts(),
    );
    expect(g.risks[0]!.refs).toEqual([
      { file: 'src/a.ts' },
      { file: 'src/a.ts' },
      { file: 'src/a.ts' },
      { file: 'src/a.ts', line_start: 14 },
      { file: 'src/a.ts', line_start: 14, line_end: 14 },
    ]);
  });

  it('does not check risk lines against hunks (Q25)', () => {
    const g = groundBrief(out({ risks: [risk([{ file: 'src/a.ts', line_start: 900, line_end: 901 }])] }), facts());
    expect(g.risks[0]!.refs).toEqual([{ file: 'src/a.ts', line_start: 900, line_end: 901 }]);
  });

  it('caps risks, focus and summary, and counts cap drops in `dropped` (AC-11, AC-12)', () => {
    const risks = Array.from({ length: MAX_RISKS + 3 }, (_, i) =>
      risk([{ file: 'src/a.ts', line_start: null, line_end: null }], `r${i}`),
    );
    const review_focus = Array.from({ length: MAX_FOCUS + 2 }, (_, i) => ({
      file: 'src/a.ts',
      line: 10 + (i % 10),
      reason: `f${i}`,
    }));
    const g = groundBrief(out({ summary: 's'.repeat(SUMMARY_MAX_CHARS + 100), risks, review_focus }), facts());
    expect(g.risks).toHaveLength(MAX_RISKS);
    expect(g.review_focus).toHaveLength(MAX_FOCUS);
    expect(g.summary).toHaveLength(SUMMARY_MAX_CHARS);
    expect(g.dropped).toEqual({ risks: 3, review_focus: 2 });
  });

  it('trims the summary', () => {
    expect(groundBrief(out({ summary: '  hello \n' }), facts()).summary).toBe('hello');
  });

  it('throws BriefOutputError for a summary that is empty after trimming (SI5)', () => {
    expect(() => groundBrief(out({ summary: '  \n ' }), facts())).toThrow(BriefOutputError);
    expect(() => groundBrief(out({ summary: '' }), facts())).toThrow(BriefOutputError);
  });
});
