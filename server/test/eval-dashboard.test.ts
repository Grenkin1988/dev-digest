import { describe, expect, it } from 'vitest';
import type { EvalSuiteRun } from '@devdigest/shared';
import {
  datasetChanges,
  dropAlerts,
  isCounted,
  latestAndPrevious,
  overviewCard,
  parseRange,
  trendPoints,
} from '../src/modules/eval/dashboard.js';

/**
 * Pure dashboard rules (SPEC-04): counted runs, range, trend, dataset changes, drop alerts
 * and the overview card. No store, no clock: the instant `since` is passed in.
 */
const AGENT = '22222222-2222-4222-8222-222222222222';
let seq = 0;

function run(over: Partial<EvalSuiteRun> = {}): EvalSuiteRun {
  seq += 1;
  return {
    id: `00000000-0000-4000-8000-${String(seq).padStart(12, '0')}`,
    owner_kind: 'agent',
    owner_id: AGENT,
    scope: 'full',
    status: 'done',
    progress: { done: 1, total: 1 },
    dataset_version: 1,
    agent_version: 1,
    skill_versions: [],
    provider: 'openai',
    model: 'gpt-4o',
    strategy: 'single-pass',
    recall: 0.8,
    precision: 0.7,
    citation_accuracy: 0.9,
    invalid_citations: 0,
    passed: 1,
    scored: 1,
    cost_usd: null,
    duration_ms: 10,
    ran_at: '2026-01-10T10:00:00.000Z',
    error: null,
    host_agent_id: null,
    ...over,
  };
}
const at = (day: number) => `2026-01-${String(day).padStart(2, '0')}T10:00:00.000Z`;

describe('isCounted (AC-56)', () => {
  it('counts only full runs that are done or partial', () => {
    // Single-case runs and unfinished or failed runs never feed cards, trends or alerts.
    expect(isCounted(run({ scope: 'full', status: 'done' }))).toBe(true);
    expect(isCounted(run({ scope: 'full', status: 'partial' }))).toBe(true);
    expect(isCounted(run({ scope: 'single_case', status: 'done' }))).toBe(false);
    expect(isCounted(run({ status: 'failed' }))).toBe(false);
    expect(isCounted(run({ status: 'running' }))).toBe(false);
    expect(isCounted(run({ status: 'queued' }))).toBe(false);
  });
});

describe('parseRange (AC-66)', () => {
  it('defaults to 30 days and accepts whole days from 1 to 365', () => {
    // No value means the default range; the query string arrives as text.
    expect(parseRange({})).toEqual({ ok: true, days: 30 });
    expect(parseRange({ days: '7' })).toEqual({ ok: true, days: 7 });
    expect(parseRange({ days: '1' })).toEqual({ ok: true, days: 1 });
    expect(parseRange({ days: '365' })).toEqual({ ok: true, days: 365 });
  });

  it.each(['0', '366', '7.5', 'abc', '-3'])('rejects days=%s', (days) => {
    // Out-of-range, fractional and non-numeric values are a 400, never silently clamped.
    const res = parseRange({ days });
    expect(res.ok).toBe(false);
  });
});

describe('trendPoints and datasetChanges (AC-45, AC-47)', () => {
  it('keeps counted runs inside the range, oldest first', () => {
    const runs = [
      run({ ran_at: at(9), recall: 0.9 }),
      run({ ran_at: at(5), recall: 0.5 }),
      run({ ran_at: at(7), scope: 'single_case', recall: 1 }),
      run({ ran_at: at(8), status: 'failed', recall: null }),
      run({ ran_at: at(1), recall: 0.1 }),
    ];
    const since = new Date(at(3));
    // The single-case run, the failed run and the run before `since` are left out.
    expect(trendPoints(runs, since).map((p) => p.recall)).toEqual([0.5, 0.9]);
  });

  it('flags each place where the dataset version changes between neighbours', () => {
    const points = trendPoints(
      [
        run({ ran_at: at(1), dataset_version: 2 }),
        run({ ran_at: at(2), dataset_version: 2 }),
        run({ ran_at: at(3), dataset_version: 3 }),
        run({ ran_at: at(4), dataset_version: 3 }),
        run({ ran_at: at(5), dataset_version: 5 }),
      ],
      new Date(at(1)),
    );
    // A change is reported at the index of the first point on the new version.
    expect(datasetChanges(points)).toEqual([
      { index: 2, from: 2, to: 3 },
      { index: 4, from: 3, to: 5 },
    ]);
  });

  it('reports no change for one dataset version', () => {
    const points = trendPoints([run({ ran_at: at(1) }), run({ ran_at: at(2) })], new Date(at(1)));
    // One version everywhere: no dashed line and no warning.
    expect(datasetChanges(points)).toEqual([]);
  });
});

describe('dropAlerts (AC-48)', () => {
  it('raises an alert for a drop of 2 pp or more, and none for 1.9 pp', () => {
    const drop = dropAlerts([
      run({ ran_at: at(1), agent_version: 4, recall: 0.7, precision: 0.5, citation_accuracy: 0.9 }),
      run({ ran_at: at(2), agent_version: 5, recall: 0.68, precision: 0.481, citation_accuracy: 0.9 }),
    ]);
    // 0.70 -> 0.68 is exactly 2 pp (alert); 0.50 -> 0.481 is 1.9 pp (no alert); equal is no alert.
    expect(drop).toEqual([
      { metric: 'recall', drop_points: 2, agent_version: 5, previous_agent_version: 4, dataset_version: 1 },
    ]);
  });

  it('compares against the newest earlier run of the SAME dataset version', () => {
    const drop = dropAlerts([
      run({ ran_at: at(1), dataset_version: 3, agent_version: 2, recall: 0.9 }),
      run({ ran_at: at(2), dataset_version: 4, agent_version: 3, recall: 0.5 }),
      run({ ran_at: at(3), dataset_version: 3, agent_version: 4, recall: 0.6 }),
    ]);
    // The run on dataset v4 is skipped; the latest (v3, 0.60) is compared with the v3 run (0.90).
    expect(drop).toMatchObject([
      { metric: 'recall', drop_points: 30, agent_version: 4, previous_agent_version: 2, dataset_version: 3 },
    ]);
  });

  it('raises nothing when the only other run is on a different dataset version', () => {
    const drop = dropAlerts([
      run({ ran_at: at(1), dataset_version: 1, recall: 0.9 }),
      run({ ran_at: at(2), dataset_version: 2, recall: 0.1 }),
    ]);
    // Scores across dataset versions are not comparable.
    expect(drop).toEqual([]);
  });

  it('ignores single-case and failed runs as either side of the comparison', () => {
    const drop = dropAlerts([
      run({ ran_at: at(1), recall: 0.9 }),
      run({ ran_at: at(2), scope: 'single_case', recall: 0.1 }),
      run({ ran_at: at(3), status: 'failed', recall: 0.1 }),
    ]);
    // Only one counted run exists, so there is nothing to compare.
    expect(drop).toEqual([]);
  });

  it('skips a metric that is null on either side', () => {
    const drop = dropAlerts([
      run({ ran_at: at(1), recall: null, precision: 0.9 }),
      run({ ran_at: at(2), recall: 0.1, precision: null }),
    ]);
    // A missing value cannot show a drop.
    expect(drop).toEqual([]);
  });
});

describe('latestAndPrevious (AC-45)', () => {
  it('returns the two newest counted runs and null for the missing ones', () => {
    const newest = run({ ran_at: at(9) });
    const older = run({ ran_at: at(5) });
    const pair = latestAndPrevious([older, run({ ran_at: at(7), scope: 'single_case' }), newest]);
    // Single-case runs are not tiles; order of the input does not matter.
    expect(pair.latest?.id).toBe(newest.id);
    expect(pair.previous?.id).toBe(older.id);
    expect(latestAndPrevious([])).toEqual({ latest: null, previous: null });
  });
});

describe('overviewCard (AC-43, AC-70)', () => {
  const agent = { id: AGENT, name: 'Security Reviewer', provider: 'openai', model: 'gpt-4o' };

  it('shows the latest counted metrics and at most 10 sparkline points, oldest first', () => {
    const runs = Array.from({ length: 12 }, (_, i) => run({ ran_at: at(i + 1), recall: i / 100 }));
    const card = overviewCard(agent, [...runs].reverse());
    // 12 counted runs: the card shows the newest metrics and the last 10 points, oldest first.
    expect(card.recall).toBe(0.11);
    expect(card.last_counted_at).toBe(at(12));
    expect(card.sparkline).toHaveLength(10);
    expect(card.sparkline[0]?.ran_at).toBe(at(3));
    expect(card.sparkline[9]?.ran_at).toBe(at(12));
  });

  it('takes the version and pass count from the latest counted run, not a newer single-case run', () => {
    const counted = run({ ran_at: at(1), agent_version: 7, passed: 17, scored: 20 });
    const single = run({ ran_at: at(2), scope: 'single_case', agent_version: 8, passed: 1, scored: 1 });
    const card = overviewCard(agent, [single, counted]);
    // The subtitle "Last run v7 · 17/20 pass" describes the counted run; a newer single-case run does not count.
    expect(card.last_agent_version).toBe(7);
    expect(card.last_passed).toBe(17);
    expect(card.last_scored).toBe(20);
  });

  it('has n/a metrics and no last-run time when there is no counted run', () => {
    const card = overviewCard(agent, [run({ scope: 'single_case' }), run({ status: 'failed' })]);
    // AC-70: an agent with cases but no counted run still gets a card, with every metric null.
    expect(card).toEqual({
      agent_id: AGENT,
      agent_name: 'Security Reviewer',
      provider: 'openai',
      model: 'gpt-4o',
      last_counted_at: null,
      last_agent_version: null,
      last_passed: null,
      last_scored: null,
      recall: null,
      precision: null,
      citation_accuracy: null,
      sparkline: [],
    });
  });
});
