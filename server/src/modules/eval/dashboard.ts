import {
  EvalDashboardQuery,
  type EvalDatasetChange,
  type EvalDropAlert,
  type EvalOverviewCard,
  type EvalSuiteRun,
  type EvalTrendPointDto,
} from '@devdigest/shared';
import { DROP_ALERT_THRESHOLD, SPARKLINE_RUNS } from './constants.js';

/**
 * Pure dashboard rules (SPEC-04): which runs count, the range, trend points, dataset
 * changes, drop alerts and overview cards. No I/O and no clock: the cutoff is passed in.
 */

type Metric = EvalDropAlert['metric'];
const METRICS: readonly Metric[] = ['recall', 'precision', 'citation_accuracy'];

/** A run counts toward cards, tiles, trends and alerts when it is a finished full run (AC-56). */
export function isCounted(run: Pick<EvalSuiteRun, 'scope' | 'status'>): boolean {
  return run.scope === 'full' && (run.status === 'done' || run.status === 'partial');
}

export type RangeResult = { ok: true; days: number } | { ok: false; issues: { path: (string | number)[]; message: string }[] };

/** Validate the `days` query: a whole number from 1 to 365, default 30 (AC-66). */
export function parseRange(query: unknown): RangeResult {
  const parsed = EvalDashboardQuery.safeParse(query ?? {});
  if (parsed.success) return { ok: true, days: parsed.data.days };
  return { ok: false, issues: parsed.error.issues.map((i) => ({ path: i.path.map((p) => (typeof p === 'symbol' ? String(p) : p)), message: i.message })) };
}

/** The counted runs of the input, newest first (ties broken by id so the order is stable). */
function countedNewestFirst(runs: EvalSuiteRun[]): EvalSuiteRun[] {
  return runs
    .filter(isCounted)
    .sort((a, b) => (a.ran_at === b.ran_at ? b.id.localeCompare(a.id) : b.ran_at.localeCompare(a.ran_at)));
}

/** Counted runs at or after `since`, oldest first, as chart points. */
export function trendPoints(runs: EvalSuiteRun[], since: Date): EvalTrendPointDto[] {
  const cutoff = since.getTime();
  return countedNewestFirst(runs)
    .filter((r) => new Date(r.ran_at).getTime() >= cutoff)
    .reverse()
    .map((r) => ({
      run_id: r.id,
      ran_at: r.ran_at,
      agent_version: r.agent_version,
      dataset_version: r.dataset_version,
      recall: r.recall,
      precision: r.precision,
      citation_accuracy: r.citation_accuracy,
    }));
}

/** Where the dataset version differs from the previous point (AC-47). */
export function datasetChanges(points: EvalTrendPointDto[]): EvalDatasetChange[] {
  const changes: EvalDatasetChange[] = [];
  for (let i = 1; i < points.length; i++) {
    const prev = points[i - 1] as EvalTrendPointDto;
    const cur = points[i] as EvalTrendPointDto;
    if (prev.dataset_version !== cur.dataset_version) {
      changes.push({ index: i, from: prev.dataset_version, to: cur.dataset_version });
    }
  }
  return changes;
}

/**
 * Drop alerts (AC-48): the latest counted run L against the newest earlier counted run P on
 * the same dataset version, searched over ALL counted runs (not just the range). One alert per
 * metric that fell by at least 2 pp; a missing value on either side raises nothing.
 */
export function dropAlerts(runs: EvalSuiteRun[]): EvalDropAlert[] {
  const [latest, ...earlier] = countedNewestFirst(runs);
  if (!latest) return [];
  const prev = earlier.find((r) => r.dataset_version === latest.dataset_version);
  if (!prev) return [];
  const alerts: EvalDropAlert[] = [];
  for (const metric of METRICS) {
    const before = prev[metric];
    const now = latest[metric];
    if (before === null || now === null) continue;
    const drop = Math.round((before - now) * 1e9) / 1e9;
    if (drop >= DROP_ALERT_THRESHOLD) {
      alerts.push({
        metric,
        drop_points: Math.round(drop * 1e9) / 1e7,
        agent_version: latest.agent_version,
        previous_agent_version: prev.agent_version,
        dataset_version: latest.dataset_version,
      });
    }
  }
  return alerts;
}

/** The two newest counted runs (the tiles and their deltas). */
export function latestAndPrevious(runs: EvalSuiteRun[]): { latest: EvalSuiteRun | null; previous: EvalSuiteRun | null } {
  const [latest, previous] = countedNewestFirst(runs);
  return { latest: latest ?? null, previous: previous ?? null };
}

/** An overview card: latest counted metrics and up to 10 sparkline points, oldest first (AC-43, AC-70). */
export function overviewCard(
  agent: { id: string; name: string; provider: string; model: string },
  runs: EvalSuiteRun[],
): EvalOverviewCard {
  const counted = countedNewestFirst(runs);
  const latest = counted[0];
  return {
    agent_id: agent.id,
    agent_name: agent.name,
    provider: agent.provider,
    model: agent.model,
    last_counted_at: latest?.ran_at ?? null,
    last_agent_version: latest?.agent_version ?? null,
    last_passed: latest?.passed ?? null,
    last_scored: latest?.scored ?? null,
    recall: latest?.recall ?? null,
    precision: latest?.precision ?? null,
    citation_accuracy: latest?.citation_accuracy ?? null,
    sparkline: counted
      .slice(0, SPARKLINE_RUNS)
      .reverse()
      .map((r) => ({
        ran_at: r.ran_at,
        recall: r.recall,
        precision: r.precision,
        citation_accuracy: r.citation_accuracy,
      })),
  };
}
