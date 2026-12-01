import { describe, it, expect } from 'vitest';
import type { CodeIndex } from '@devdigest/shared';
import { BlastRadius } from '../src/modules/repo-intel/blast.js';
import type { RepoIntelRepository } from '../src/modules/repo-intel/repository.js';
import { MAX_CALLERS_PER_SYMBOL } from '../src/modules/repo-intel/constants.js';

/**
 * Persistent blast path: the caller cap applies per changed symbol, not over
 * all symbols together. The repository is a stub; no Postgres.
 */
function build(callerRows: { fromPath: string; toSymbol: string; line: number; rank: number }[]) {
  const repo = {
    tryGetIndexState: async () => ({ status: 'full' }),
    getSymbolRows: async (_repo: string, paths: string[]) =>
      paths.includes('src/decl.ts')
        ? [
            { path: 'src/decl.ts', name: 'A', kind: 'function', line: 1, endLine: 5, exported: true, signature: null },
            { path: 'src/decl.ts', name: 'B', kind: 'function', line: 6, endLine: 9, exported: true, signature: null },
          ]
        : [],
    getResolvedCallers: async () => callerRows,
    getFileFacts: async () => [],
  } as unknown as RepoIntelRepository;
  return new BlastRadius(repo, {} as CodeIndex, true);
}

describe('BlastRadius persistent path: per-symbol caller cap', () => {
  it('keeps MAX_CALLERS_PER_SYMBOL callers of a busy symbol and all of a small one', async () => {
    const total = MAX_CALLERS_PER_SYMBOL + 5;
    const rows = [
      // A's callers rank high, so a global slice would starve B entirely.
      ...Array.from({ length: total }, (_, i) => ({
        fromPath: `src/a${i}.ts`,
        toSymbol: 'A',
        line: 1,
        rank: 100 - i,
      })),
      ...Array.from({ length: 3 }, (_, i) => ({ fromPath: `src/b${i}.ts`, toSymbol: 'B', line: 1, rank: 1 - i / 10 })),
    ];
    const res = await build(rows).get('r1', ['src/decl.ts']);
    expect(res.degraded).toBe(false);
    expect(res.callers.filter((c) => c.viaSymbol === 'A')).toHaveLength(MAX_CALLERS_PER_SYMBOL);
    expect(res.callers.filter((c) => c.viaSymbol === 'B')).toHaveLength(3);
    // the highest-ranked callers of A survive
    const aFiles = res.callers.filter((c) => c.viaSymbol === 'A').map((c) => c.file);
    expect(aFiles).toContain('src/a0.ts');
    expect(aFiles).not.toContain(`src/a${total - 1}.ts`);
  });
});
