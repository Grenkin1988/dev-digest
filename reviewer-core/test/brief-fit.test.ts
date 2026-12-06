/**
 * Budget fit for the brief prompt (`brief/fit.ts`): cut order (AC-7), the
 * truncated/dropped flags, and `fits=false` when nothing more can be cut (SI2).
 */
import { describe, it, expect } from 'vitest';
import { fitBriefPrompt, type BriefPromptInput } from '../src/index.js';

const estimate = (s: string): number => s.length;

const file = (path: string, ranges: string[] = ['+1,3'], findingLines: number[] = [2]) => ({
  path,
  additions: 1,
  deletions: 0,
  ranges,
  findingLines,
});

const input = (over: Partial<BriefPromptInput> = {}): BriefPromptInput => ({
  title: 'T',
  issues: [],
  docs: [],
  files: [],
  ...over,
});

const find = (r: ReturnType<typeof fitBriefPrompt>, kind: string, ref?: string) =>
  r.inputs.find((i) => i.kind === kind && (ref === undefined || i.ref === ref));

describe('fitBriefPrompt', () => {
  it('changes nothing when the prompt is already within budget (AC-5)', () => {
    const inp = input({ body: 'body', docs: [{ path: 'd.md', content: 'doc' }], files: [file('a.ts')] });
    const r = fitBriefPrompt(inp, 100_000, estimate);
    expect(r.fits).toBe(true);
    expect(r.tokensEst).toBeLessThanOrEqual(100_000);
    expect(r.inputs.every((i) => !i.truncated && !i.dropped)).toBe(true);
    expect(r.inputs.map((i) => i.kind)).toEqual(
      expect.arrayContaining(['title', 'body', 'doc', 'files', 'hunks', 'finding_lines']),
    );
  });

  it('cuts docs first, last doc first, and flags them dropped', () => {
    const inp = input({
      docs: [
        { path: 'first.md', content: 'a'.repeat(500) },
        { path: 'last.md', content: 'b'.repeat(500) },
      ],
      files: [file('a.ts')],
    });
    const full = fitBriefPrompt(inp, 1_000_000, estimate).tokensEst;
    const r = fitBriefPrompt(inp, full - 100, estimate);
    expect(r.fits).toBe(true);
    expect(find(r, 'doc', 'last.md')).toMatchObject({ truncated: true, dropped: true });
    expect(find(r, 'doc', 'first.md')).toMatchObject({ truncated: false, dropped: false });
    expect(r.messages[1]!.content).not.toContain('b'.repeat(500));
    expect(r.messages[1]!.content).toContain('a'.repeat(500));
  });

  it('then drops issue bodies but keeps the issue title', () => {
    const inp = input({
      issues: [{ ref: '#1', title: 'Keep me', body: 'x'.repeat(800) }],
      files: [file('a.ts')],
    });
    const full = fitBriefPrompt(inp, 1_000_000, estimate).tokensEst;
    const r = fitBriefPrompt(inp, full - 400, estimate);
    expect(r.fits).toBe(true);
    expect(find(r, 'issue', '#1')).toMatchObject({ truncated: true, dropped: false });
    expect(r.messages[1]!.content).toContain('Keep me');
    expect(r.messages[1]!.content).not.toContain('x'.repeat(800));
  });

  it('then cuts the PR body to a prefix', () => {
    const inp = input({ body: 'y'.repeat(2000), files: [file('a.ts')] });
    const full = fitBriefPrompt(inp, 1_000_000, estimate).tokensEst;
    const r = fitBriefPrompt(inp, full - 1000, estimate);
    expect(r.fits).toBe(true);
    expect(find(r, 'body')).toMatchObject({ truncated: true, dropped: false });
    const body = r.messages[1]!.content.match(/y+/)![0];
    expect(body.length).toBeGreaterThan(0);
    expect(body.length).toBeLessThan(2000);
  });

  it('then trims blast callers from the tail, and drops the section when empty', () => {
    const inp = input({
      files: [file('a.ts')],
      blast: {
        summary: '',
        symbols: [],
        callers: Array.from({ length: 20 }, (_, i) => ({ symbol: 's', file: `c${i}.ts`, line: i + 1 })),
      },
    });
    const full = fitBriefPrompt(inp, 1_000_000, estimate).tokensEst;
    const partial = fitBriefPrompt(inp, full - 100, estimate);
    expect(partial.fits).toBe(true);
    expect(find(partial, 'blast')).toMatchObject({ truncated: true, dropped: false });
    expect(partial.messages[1]!.content).toContain('c0.ts');
    expect(partial.messages[1]!.content).not.toContain('c19.ts');

    const none = fitBriefPrompt(inp, partial.tokensEst - 1_000, estimate);
    expect(find(none, 'blast')).toMatchObject({ truncated: true, dropped: true });
    expect(none.messages[1]!.content).not.toContain('Blast radius');
  });

  it('then cuts files from the tail together with their ranges and finding lines', () => {
    const inp = input({
      files: [file('keep.ts', ['+1,3'], [2]), file('drop-me.ts', ['+90,9'], [95])],
    });
    const full = fitBriefPrompt(inp, 1_000_000, estimate).tokensEst;
    const r = fitBriefPrompt(inp, full - 20, estimate);
    expect(r.fits).toBe(true);
    const user = r.messages[1]!.content;
    expect(user).toContain('keep.ts');
    expect(user).not.toContain('drop-me.ts');
    expect(user).not.toContain('+90,9');
    expect(user).not.toContain('95');
    for (const kind of ['files', 'hunks', 'finding_lines']) {
      expect(find(r, kind)).toMatchObject({ truncated: true, dropped: false });
    }
  });

  it('keeps the earlier cuts minimal: files stay intact while a doc cut is enough', () => {
    const inp = input({ docs: [{ path: 'd.md', content: 'z'.repeat(1000) }], files: [file('a.ts')] });
    const full = fitBriefPrompt(inp, 1_000_000, estimate).tokensEst;
    const r = fitBriefPrompt(inp, full - 500, estimate);
    expect(find(r, 'doc')).toMatchObject({ dropped: true });
    expect(find(r, 'files')).toMatchObject({ truncated: false, dropped: false });
    expect(find(r, 'hunks')).toMatchObject({ truncated: false, dropped: false });
  });

  it('reports fits=false and drops every file when even the minimum is over budget (SI2)', () => {
    const inp = input({ title: 'T'.repeat(5000), files: [file('a.ts'), file('b.ts')] });
    const r = fitBriefPrompt(inp, 100, estimate);
    expect(r.fits).toBe(false);
    expect(r.tokensEst).toBeGreaterThan(100);
    expect(find(r, 'files')).toMatchObject({ truncated: true, dropped: true });
    expect(find(r, 'hunks')).toMatchObject({ dropped: true });
    expect(find(r, 'finding_lines')).toMatchObject({ dropped: true });
  });

  it('does not mutate the caller input', () => {
    const inp = input({ docs: [{ path: 'd.md', content: 'q'.repeat(1000) }], files: [file('a.ts')] });
    fitBriefPrompt(inp, 50, estimate);
    expect(inp.docs).toHaveLength(1);
    expect(inp.files).toHaveLength(1);
  });
});
