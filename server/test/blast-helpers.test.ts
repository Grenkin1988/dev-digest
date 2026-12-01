import { describe, it, expect } from 'vitest';
import { buildSummary, groupBlast, resolveDegradation } from '../src/modules/blast/helpers.js';
import type { BlastIndexState, BlastInput } from '../src/modules/blast/types.js';

const sym = (file: string, name: string) => ({ file, name, kind: 'function' });
const caller = (file: string, symbol: string, viaSymbol: string, line: number, rank: number) => ({
  file,
  symbol,
  viaSymbol,
  line,
  rank,
});

function input(over: Partial<BlastInput> = {}): BlastInput {
  return {
    changedSymbols: [],
    callers: [],
    impactedEndpoints: [],
    ...over,
  };
}

describe('groupBlast', () => {
  it('groups callers by viaSymbol and attributes endpoints/crons per group from factsByFile', () => {
    const out = groupBlast(
      input({
        changedSymbols: [sym('src/a.ts', 'alpha'), sym('src/b.ts', 'beta')],
        callers: [
          caller('src/r1.ts', 'routes1', 'alpha', 10, 0.9),
          caller('src/r2.ts', 'routes2', 'alpha', 20, 0.5),
          caller('src/j.ts', 'job', 'beta', 5, 0.7),
        ],
        impactedEndpoints: ['GET /one', 'GET /two', 'GET /orphan'],
        factsByFile: {
          'src/r1.ts': { endpoints: ['GET /one'], crons: [] },
          'src/r2.ts': { endpoints: ['GET /one', 'GET /two'], crons: ['job:x'] },
          'src/j.ts': { endpoints: [], crons: ['job:y'] },
        },
      }),
    );
    const alpha = out.downstream.find((g) => g.symbol === 'alpha')!;
    expect(alpha.callers).toEqual([
      { name: 'routes1', file: 'src/r1.ts', line: 10 },
      { name: 'routes2', file: 'src/r2.ts', line: 20 },
    ]);
    expect(alpha.endpoints_affected).toEqual(['GET /one', 'GET /two']); // de-duplicated
    expect(alpha.crons_affected).toEqual(['job:x']);
    const beta = out.downstream.find((g) => g.symbol === 'beta')!;
    expect(beta.endpoints_affected).toEqual([]);
    expect(beta.crons_affected).toEqual(['job:y']);
    expect(out.other_endpoints).toEqual(['GET /orphan']);
    expect(out.stats).toEqual({ symbols: 2, callers: 3, endpoints: 3, crons: 2 });
    // maxRank is internal, never leaked
    expect(alpha).not.toHaveProperty('maxRank');
  });

  it('drops a caller that sits in the declaring file of the symbol it reaches (self-exclusion)', () => {
    const out = groupBlast(
      input({
        changedSymbols: [sym('src/a.ts', 'alpha')],
        callers: [
          caller('src/a.ts', 'inner', 'alpha', 3, 1),
          caller('src/other.ts', 'user', 'alpha', 8, 0.5),
        ],
      }),
    );
    expect(out.downstream).toHaveLength(1);
    expect(out.downstream[0]!.callers).toEqual([{ name: 'user', file: 'src/other.ts', line: 8 }]);
    expect(out.stats.callers).toBe(1);
  });

  it('drops a group entirely when its only caller is the declaring file', () => {
    const out = groupBlast(
      input({
        changedSymbols: [sym('src/a.ts', 'alpha')],
        callers: [caller('src/a.ts', 'inner', 'alpha', 3, 1)],
      }),
    );
    expect(out.downstream).toEqual([]);
    expect(out.stats).toMatchObject({ symbols: 1, callers: 0 });
  });

  it('sorts groups by max caller rank desc, then caller count desc, then name', () => {
    const out = groupBlast(
      input({
        changedSymbols: [sym('a.ts', 'low'), sym('b.ts', 'high'), sym('c.ts', 'tieB'), sym('d.ts', 'tieA'), sym('e.ts', 'many')],
        callers: [
          caller('x1.ts', 'f', 'low', 1, 0.1),
          caller('x2.ts', 'f', 'high', 1, 0.9),
          caller('x3.ts', 'f', 'tieB', 1, 0.5),
          caller('x4.ts', 'f', 'tieA', 1, 0.5),
          caller('x5.ts', 'f', 'many', 1, 0.5),
          caller('x6.ts', 'g', 'many', 2, 0.4),
        ],
      }),
    );
    expect(out.downstream.map((g) => g.symbol)).toEqual(['high', 'many', 'tieA', 'tieB', 'low']);
  });

  it('works without factsByFile and with no callers', () => {
    const out = groupBlast(input({ changedSymbols: [sym('a.ts', 'alpha')], impactedEndpoints: ['GET /x'] }));
    expect(out.downstream).toEqual([]);
    expect(out.other_endpoints).toEqual(['GET /x']);
    expect(out.stats).toEqual({ symbols: 1, callers: 0, endpoints: 1, crons: 0 });
  });
});

describe('buildSummary', () => {
  it('describes reach with plurals', () => {
    expect(buildSummary({ symbols: 2, callers: 14, endpoints: 3, crons: 1 }, 2)).toBe(
      '2 changed symbols reach 14 callers, 3 endpoints and 1 cron.',
    );
  });
  it('uses singular forms', () => {
    expect(buildSummary({ symbols: 1, callers: 1, endpoints: 1, crons: 0 }, 1)).toBe(
      '1 changed symbol reaches 1 caller, 1 endpoint and 0 crons.',
    );
  });
  it('reports no downstream callers', () => {
    expect(buildSummary({ symbols: 1, callers: 0, endpoints: 0, crons: 0 }, 1)).toBe(
      '1 changed symbol, no downstream callers found.',
    );
    expect(buildSummary({ symbols: 0, callers: 0, endpoints: 0, crons: 0 }, 3)).toBe(
      '3 changed symbols, no downstream callers found.',
    );
  });
});

describe('resolveDegradation', () => {
  const clean = input();
  const full: BlastIndexState = { status: 'full', lastIndexedSha: 'abc' };

  it('flag off wins over everything', () => {
    expect(resolveDegradation(clean, { status: 'failed' }, false)).toEqual({ degraded: true, reason: 'flag_off' });
  });
  it('failed index -> index_failed', () => {
    expect(resolveDegradation(clean, { status: 'failed', degradedReason: 'no_data' }, true)).toEqual({
      degraded: true,
      reason: 'index_failed',
    });
  });
  it('passes state.degradedReason through (incl. repo_too_large)', () => {
    expect(resolveDegradation(clean, { status: 'degraded', degradedReason: 'repo_too_large' }, true)).toEqual({
      degraded: true,
      reason: 'repo_too_large',
    });
  });
  it('blast degraded -> its reason, defaulting to no_data', () => {
    expect(resolveDegradation(input({ degraded: true, reason: 'no_data' }), { status: 'degraded' }, true)).toEqual({
      degraded: true,
      reason: 'no_data',
    });
    expect(resolveDegradation(input({ degraded: true }), { status: 'degraded' }, true)).toEqual({
      degraded: true,
      reason: 'no_data',
    });
  });
  it('partial index -> index_partial', () => {
    expect(resolveDegradation(clean, { status: 'partial' }, true)).toEqual({ degraded: true, reason: 'index_partial' });
  });
  it('clean full index -> not degraded', () => {
    expect(resolveDegradation(clean, full, true)).toEqual({ degraded: false, reason: null });
  });
});
