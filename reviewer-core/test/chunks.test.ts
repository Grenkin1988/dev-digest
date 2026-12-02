/**
 * Map-reduce chunk planner (`review/chunks.ts`): greedy diff-order packing under a
 * line budget and a file cap, with stable labels. Pure — no mocks needed.
 */
import { describe, it, expect } from 'vitest';
import type { UnifiedDiff } from '@devdigest/shared';
import {
  planMapChunks,
  sliceDiff,
  MAP_CHUNK_MAX_LINES,
  MAP_CHUNK_MAX_FILES,
  MAP_LABEL_MAX_PATHS,
} from '../src/index.js';

/** Synthetic diff: one `diff --git` block per file with `lines` added lines. */
function makeDiff(files: { path: string; lines: number }[]): UnifiedDiff {
  const raw = files
    .map((f) =>
      [
        `diff --git a/${f.path} b/${f.path}`,
        `--- a/${f.path}`,
        `+++ b/${f.path}`,
        ...(f.lines > 0 ? [`@@ -0,0 +1,${f.lines} @@`] : []),
        ...Array.from({ length: f.lines }, (_, i) => `+line ${i + 1}`),
      ].join('\n'),
    )
    .join('\n');
  return {
    raw,
    files: files.map((f) => ({ path: f.path, additions: f.lines, deletions: 0, hunks: [] })),
  };
}

describe('chunk constants', () => {
  it('are pinned', () => {
    expect(MAP_CHUNK_MAX_LINES).toBe(800);
    expect(MAP_CHUNK_MAX_FILES).toBe(20);
    expect(MAP_LABEL_MAX_PATHS).toBe(3);
  });
});

describe('planMapChunks', () => {
  it('packs files greedily in diff order under the line budget', () => {
    const diff = makeDiff([
      { path: 'a.ts', lines: 300 },
      { path: 'b.ts', lines: 400 },
      { path: 'c.ts', lines: 200 }, // 300+400+200 > 800 -> opens chunk 2
      { path: 'd.ts', lines: 100 },
    ]);
    const chunks = planMapChunks(diff);
    expect(chunks.map((c) => c.files)).toEqual([['a.ts', 'b.ts'], ['c.ts', 'd.ts']]);
    expect(chunks.map((c) => c.lines)).toEqual([700, 300]);
    expect(chunks.map((c) => c.index)).toEqual([0, 1]);
  });

  it('keeps a file that exactly fits the budget in the open chunk', () => {
    const diff = makeDiff([
      { path: 'a.ts', lines: MAP_CHUNK_MAX_LINES - 1 },
      { path: 'b.ts', lines: 1 },
    ]);
    expect(planMapChunks(diff)).toHaveLength(1);
  });

  it('gives a file over the budget its own chunk and flushes the open one', () => {
    const diff = makeDiff([
      { path: 'a.ts', lines: 10 },
      { path: 'big.ts', lines: MAP_CHUNK_MAX_LINES + 1 },
      { path: 'c.ts', lines: 10 },
    ]);
    const chunks = planMapChunks(diff);
    expect(chunks.map((c) => c.files)).toEqual([['a.ts'], ['big.ts'], ['c.ts']]);
  });

  it('splits 100 one-line files into chunks of MAP_CHUNK_MAX_FILES', () => {
    const diff = makeDiff(Array.from({ length: 100 }, (_, i) => ({ path: `src/f${i}.ts`, lines: 1 })));
    const chunks = planMapChunks(diff);
    expect(chunks).toHaveLength(100 / MAP_CHUNK_MAX_FILES);
    expect(chunks.every((c) => c.files.length === MAP_CHUNK_MAX_FILES)).toBe(true);
  });

  it('includes 0-line files (they count toward the file cap, not the line budget)', () => {
    const diff = makeDiff([
      { path: 'a.bin', lines: 0 },
      { path: 'b.ts', lines: 5 },
      { path: 'c.bin', lines: 0 },
    ]);
    const chunks = planMapChunks(diff);
    expect(chunks).toHaveLength(1);
    expect(chunks[0]!.files).toEqual(['a.bin', 'b.ts', 'c.bin']);
    expect(chunks[0]!.lines).toBe(5);

    const many = makeDiff(Array.from({ length: MAP_CHUNK_MAX_FILES + 1 }, (_, i) => ({ path: `z${i}.bin`, lines: 0 })));
    expect(planMapChunks(many).map((c) => c.files.length)).toEqual([MAP_CHUNK_MAX_FILES, 1]);
  });

  it('labels chunks with 1-based file positions and at most MAP_LABEL_MAX_PATHS paths', () => {
    const diff = makeDiff([
      { path: 'a.ts', lines: 100 },
      { path: 'b.ts', lines: 100 },
      { path: 'c.ts', lines: 100 },
      { path: 'd.ts', lines: 100 },
      { path: 'e.ts', lines: 100 },
      { path: 'f.ts', lines: 100 },
      { path: 'big.ts', lines: 900 },
    ]);
    // budget 600: a..f fill chunk 1 exactly; big.ts is oversize and alone.
    const chunks = planMapChunks(diff, { maxLines: 600 });
    expect(chunks.map((c) => c.label)).toEqual(['files 1-6: a.ts, b.ts, c.ts +3 more', 'file 7: big.ts']);
  });

  it('labels a chunk of exactly MAP_LABEL_MAX_PATHS files without "+N more"', () => {
    const diff = makeDiff([
      { path: 'a.ts', lines: 1 },
      { path: 'b.ts', lines: 1 },
      { path: 'c.ts', lines: 1 },
    ]);
    expect(planMapChunks(diff)[0]!.label).toBe('files 1-3: a.ts, b.ts, c.ts');
  });

  it('diffText is the per-file sliceDiff outputs joined with a newline', () => {
    const diff = makeDiff([
      { path: 'a.ts', lines: 2 },
      { path: 'b.ts', lines: 3 },
      { path: 'big.ts', lines: 900 },
    ]);
    const chunks = planMapChunks(diff);
    expect(chunks[0]!.diffText).toBe([sliceDiff(diff, 'a.ts'), sliceDiff(diff, 'b.ts')].join('\n'));
    expect(chunks[1]!.diffText).toBe(sliceDiff(diff, 'big.ts'));
    expect(chunks[0]!.diffText).toContain('diff --git a/a.ts b/a.ts');
    expect(chunks[0]!.diffText).not.toContain('big.ts');
  });

  it('is deterministic across calls', () => {
    const diff = makeDiff(Array.from({ length: 45 }, (_, i) => ({ path: `src/f${i}.ts`, lines: (i * 37) % 300 })));
    expect(planMapChunks(diff)).toEqual(planMapChunks(diff));
  });

  it('returns no chunks for an empty diff', () => {
    expect(planMapChunks({ raw: '', files: [] })).toEqual([]);
  });
});
