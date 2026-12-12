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
