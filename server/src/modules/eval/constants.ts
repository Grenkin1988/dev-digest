/** Eval pipeline constants (SPEC-03). Pure literals: no I/O. */

/** A full run over more cases than this is rejected with 400 (AC-23). */
export const MAX_CASES_PER_RUN = 50;

/** A run still queued/running after this long is persisted as failed "interrupted" (AC-24). */
export const INTERRUPT_AFTER_MS = 30 * 60_000;

/** The `error` text stored on an interrupted run. */
export const INTERRUPTED_ERROR = 'interrupted';

/**
 * The one task line every case of every run gets, so a score difference between two runs
 * comes from the agent config and not from per-case wording (AC-15). It carries no PR
 * number, title or author: the PR text only reaches the model as the fenced description.
 */
export const EVAL_TASK_LINE =
  'Review the diff of this pull request. Report only the distinct, high-value findings you can defend, ' +
  'each citing an exact file and line range that appears in the diff. Zero findings is a valid result. ' +
  'Review the ENTIRE diff.';

/** Longest case name built from a finding title (the contract limit is 120). */
export const CASE_NAME_MAX = 120;

/** Provider-agnostic placeholder the draft endpoint uses when a finding has no title. */
export const DRAFT_FALLBACK_NAME = 'Eval case';

/** Agent owner kind (skills arrive with SPEC-04). */
export const AGENT_OWNER = 'agent' as const;

/** Skill owner kind (SPEC-04): a skill's cases and runs live in the same tables as an agent's. */
export const SKILL_OWNER = 'skill' as const;

/** Points on an overview card's sparkline (the last N counted runs). */
export const SPARKLINE_RUNS = 10;

/** Rows of "recent runs" on the overview. */
export const RECENT_RUNS = 20;

/** A metric must fall by at least this much (2 percentage points) to raise a drop alert. */
export const DROP_ALERT_THRESHOLD = 0.02;

/** Dashboard range: default and upper bound, in whole days. */
export const RANGE_DEFAULT_DAYS = 30;
export const RANGE_MAX_DAYS = 365;

/** One day in milliseconds, for the dashboard range cutoff. */
export const DAY_MS = 86_400_000;
