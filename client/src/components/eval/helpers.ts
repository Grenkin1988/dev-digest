/* Pure display rules of the Evals tab: which runs count, deltas, number
   formatting, case result lines, poll and finish transitions. No React. */
import type { EvalCaseListItem, EvalExpectationItem, EvalRunScope, EvalSuiteRun } from "@devdigest/shared";
import { evalPollInterval, finishedEvalRuns, isActiveEvalRun } from "@/lib/hooks/eval";

// The poll and finish rules sit with the hooks (they drive the refetch); the tab reuses them.
export { evalPollInterval as pollInterval, finishedEvalRuns as finishedRuns, isActiveEvalRun };

/** A counted run is a full run that ended `done` or `partial` (only these feed tiles and deltas). */
export function isCountedRun(run: EvalSuiteRun): boolean {
  return run.scope === "full" && (run.status === "done" || run.status === "partial");
}

/** The latest counted run and the counted run before it. `runs` is newest first. */
export function latestCountedRuns(runs: readonly EvalSuiteRun[]): {
  latest: EvalSuiteRun | null;
  previous: EvalSuiteRun | null;
} {
  const counted = runs.filter(isCountedRun);
  return { latest: counted[0] ?? null, previous: counted[1] ?? null };
}

/** Pass rate of a run in 0..1, `null` when nothing was scored. */
export function passRate(run: Pick<EvalSuiteRun, "passed" | "scored">): number | null {
  return run.scored > 0 ? run.passed / run.scored : null;
}

/** Signed change in whole percentage points, `null` when either side has no value. */
function pointsDelta(next: number | null, prev: number | null): number | null {
  return next === null || prev === null ? null : Math.round(next * 100) - Math.round(prev * 100);
}

export interface MetricDeltas {
  /** Percentage points. */
  recall: number | null;
  precision: number | null;
  citation: number | null;
  /** Pass rate, percentage points. */
  pass: number | null;
  /** Count difference. */
  invalid: number;
}

export function metricDeltas(latest: EvalSuiteRun, previous: EvalSuiteRun | null): MetricDeltas | null {
  if (!previous) return null;
  return {
    recall: pointsDelta(latest.recall, previous.recall),
    precision: pointsDelta(latest.precision, previous.precision),
    citation: pointsDelta(latest.citation_accuracy, previous.citation_accuracy),
    pass: pointsDelta(passRate(latest), passRate(previous)),
    invalid: latest.invalid_citations - previous.invalid_citations,
  };
}

export type DeltaDirection = "up" | "down" | "same";

export function deltaDirection(delta: number): DeltaDirection {
  return delta > 0 ? "up" : delta < 0 ? "down" : "same";
}

/** `0.75` -> "75%"; a missing metric is shown as the given "n/a" text, never as 0%. */
export function formatMetric(value: number | null, na: string): string {
  return value === null ? na : `${Math.round(value * 100)}%`;
}

/** What the case row's result line needs, or `null` when the case never ran. */
export function resultLine(item: Pick<EvalCaseListItem, "last_result">): { expected: number; got: number } | null {
  const r = item.last_result;
  return r ? { expected: r.expected_count, got: r.got_count } : null;
}

export type LastStatus = "passed" | "failed" | "error" | "never_run";

export function lastStatusLabel(item: Pick<EvalCaseListItem, "last_result">): LastStatus {
  return item.last_result?.status ?? "never_run";
}

/** "CRITICAL·security" for the first expectation item, `null` for an empty list. */
export function firstItemBadge(items: readonly EvalExpectationItem[]): string | null {
  const first = items[0];
  if (!first) return null;
  const parts = [first.severity, first.category].filter((p): p is string => !!p);
  return parts.length > 0 ? parts.join("·") : first.kind;
}

/** The run in flight, if any (history is newest first). */
export function activeRun(runs: readonly EvalSuiteRun[]): EvalSuiteRun | null {
  return runs.find(isActiveEvalRun) ?? null;
}

/** Add or remove a run id from the compare selection. */
export function toggleSelected(selected: readonly string[], id: string): string[] {
  return selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id];
}

/** Compare needs exactly two runs. */
export function canCompare(selected: readonly string[]): boolean {
  return selected.length === 2;
}

/** The two runs ordered older first, by ran-at. */
export function orderPair(a: EvalSuiteRun, b: EvalSuiteRun): [EvalSuiteRun, EvalSuiteRun] {
  return a.ran_at <= b.ran_at ? [a, b] : [b, a];
}

/** Different dataset versions mean different case sets (AC-31). */
export function datasetsDiffer(a: Pick<EvalSuiteRun, "dataset_version">, b: Pick<EvalSuiteRun, "dataset_version">): boolean {
  return a.dataset_version !== b.dataset_version;
}

/** Cost difference `b - a`, `null` when either cost is unknown. */
export function costDelta(a: number | null, b: number | null): number | null {
  return a === null || b === null ? null : b - a;
}

/** `file:start` or `file:start-end` for an expectation item or a finding. */
export function formatSpan(file: string, start: number, end?: number): string {
  return end === undefined || end === start ? `${file}:${start}` : `${file}:${start}-${end}`;
}

/** "Pass x/N" of the latest counted run, `null` while there is none (single-case runs are skipped). */
export function passCount(runs: readonly EvalSuiteRun[]): { passed: number; scored: number } | null {
  const { latest } = latestCountedRuns(runs);
  return latest ? { passed: latest.passed, scored: latest.scored } : null;
}

/** Why Promote is (not) available for a run: its version is current, has no snapshot, or is promotable. */
export type PromoteState = "enabled" | "current" | "missing_snapshot" | "unknown";

/**
 * `versions` is the agent's stored snapshots (`undefined` while loading). A run's own frozen
 * snapshot is never a Promote source, so a version without a stored snapshot cannot be promoted.
 */
export function promoteState(
  run: Pick<EvalSuiteRun, "agent_version">,
  agent: { version: number },
  versions: readonly { version: number }[] | undefined,
): PromoteState {
  if (run.agent_version === agent.version) return "current";
  if (!versions) return "unknown";
  return versions.some((v) => v.version === run.agent_version) ? "enabled" : "missing_snapshot";
}

/** Message key (under `eval.evalsTab`) of a run's scope label. */
export function scopeLabelKey(scope: EvalRunScope): "scopeFull" | "scopeSingleCase" {
  return scope === "single_case" ? "scopeSingleCase" : "scopeFull";
}
