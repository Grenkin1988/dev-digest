import { describe, it, expect } from 'vitest';
import {
  estimateFromRuns,
  multiRunTotals,
  sortColumns,
  type EstimateRun,
} from '../src/modules/multi-agent/helpers.js';
import { runCost, type CostEstimator } from '../src/modules/reviews/cost.js';

/** Pure estimate / totals / ordering helpers (SPEC-05 SI1, SI2, AC-22, AC-29, AC-31). */
const noPrice: CostEstimator = () => null;
const cost = (r: EstimateRun) => runCost(r, noPrice);

function run(n: number, over: Partial<EstimateRun> = {}): EstimateRun {
  return {
    ranAt: new Date(Date.UTC(2026, 0, n)),
    durationMs: n * 1000,
    model: 'm',
    tokensIn: null,
    tokensOut: null,
    costUsd: n,
    ...over,
  };
}

describe('estimateFromRuns', () => {
  it('averages only the newest 5 of 6 runs', () => {
    // Runs 1..6 by date; the oldest (1) is dropped: avg of 2..6 = 4 (cost) and 4000 ms.
    const est = estimateFromRuns('a1', [run(3), run(1), run(6), run(2), run(5), run(4)], cost);
    expect(est).toEqual({ agent_id: 'a1', avg_duration_ms: 4000, avg_cost_usd: 4, sample_size: 5 });
  });

  it('skips unknown costs in the average but counts the run in sample_size', () => {
    const est = estimateFromRuns('a1', [run(2), run(4, { costUsd: null })], cost);
    // Cost average uses only run 2 (cost 2); sample_size counts both runs.
    expect(est).toEqual({ agent_id: 'a1', avg_duration_ms: 3000, avg_cost_usd: 2, sample_size: 2 });
  });

  it('uses the injected runCost fallback (tokens x price) when no cost is stored', () => {
    const priced: CostEstimator = (_m, tin, tout) => (tin + tout) / 1000;
    const est = estimateFromRuns(
      'a1',
      [run(1, { costUsd: null, tokensIn: 1000, tokensOut: 1000 })],
      (r) => runCost(r, priced),
    );
    // 2000 tokens at the fake price = 2.
    expect(est.avg_cost_usd).toBe(2);
  });

  it('returns null (never 0) when no run has a cost or duration, and for no runs at all', () => {
    const unknown = estimateFromRuns('a1', [run(1, { costUsd: null, durationMs: null })], cost);
    // One qualifying run, but nothing known to average.
    expect(unknown).toEqual({ agent_id: 'a1', avg_duration_ms: null, avg_cost_usd: null, sample_size: 1 });
    // No qualifying run: all null, sample 0.
    expect(estimateFromRuns('a2', [], cost)).toEqual({
      agent_id: 'a2',
      avg_duration_ms: null,
      avg_cost_usd: null,
      sample_size: 0,
    });
  });
});

type Col = Parameters<typeof multiRunTotals>[0][number];
const c = (status: Col['status'], duration_ms: number | null, cost_usd: number | null): Col => ({
  status,
  duration_ms,
  cost_usd,
});

describe('multiRunTotals', () => {
  it('has a null duration while any column is running, and sums the known costs', () => {
    const t = multiRunTotals([c('running', null, null), c('done', 3000, 0.5), c('failed', 100, 0.25)]);
    // X stays null until nothing is running; Y is the sum of known costs.
    expect(t).toEqual({ total_duration_ms: null, total_cost_usd: 0.75 });
  });

  it('uses the longest duration once no column is running', () => {
    const t = multiRunTotals([c('done', 3000, 0.5), c('done', 5000, null), c('cancelled', 100, null)]);
    // Parallel agents: wall time is the max (5000); cost sums the only known cost.
    expect(t).toEqual({ total_duration_ms: 5000, total_cost_usd: 0.5 });
  });

  it('gives null cost when no column has a known cost', () => {
    // "No data" is null, not 0.
    expect(multiRunTotals([c('done', 10, null)]).total_cost_usd).toBeNull();
  });
});

describe('sortColumns', () => {
  const k = (run_id: string, agent_name: string | null) => ({ run_id, agent_name });

  it('sorts by name case-insensitively, deleted agents last, ties by run id', () => {
    const sorted = sortColumns([
      k('r5', null),
      k('r4', 'beta'),
      k('r3', 'Alpha'),
      k('r2', 'alpha'),
      k('r1', 'Zed'),
    ]);
    // alpha/Alpha tie on name and fall back to run_id; Zed after beta; null last.
    expect(sorted.map((x) => x.run_id)).toEqual(['r2', 'r3', 'r4', 'r1', 'r5']);
  });

  it('does not mutate its input', () => {
    const input = [k('r2', 'b'), k('r1', 'a')];
    sortColumns(input);
    // The caller's array keeps its order.
    expect(input.map((x) => x.run_id)).toEqual(['r2', 'r1']);
  });
});
