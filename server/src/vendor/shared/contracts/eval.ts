import { z } from 'zod';

/**
 * Eval pipeline contracts (SPEC-03): cases, case drafts, suite runs and per-case
 * results for the regression set of a review agent.
 *
 * Self-contained on purpose: this file imports only `zod` and is byte-identical in
 * `server/src/vendor/shared/` and `client/src/vendor/shared/`. Every exported name is
 * new (none of the starter `EvalCase`, `EvalRun`, `EvalCaseInput`, `EvalRunRecord`,
 * `EvalRunResult`, `EvalTrendPoint`, `EvalDashboard`, `EvalPerTrace`, `EvalOwnerKind`).
 * Enums equal the text values stored in Postgres.
 */

// ---- limits (the contract is the single source) ----------------------------

const NAME_MAX = 120;
const DIFF_MAX_BYTES = 200 * 1024;
const BODY_MAX = 20 * 1024;
const NOTES_MAX = 2 * 1024;
const ITEMS_MAX = 20;

const diffByteLength = (s: string): number => new TextEncoder().encode(s).length;

// ---- expectation items -------------------------------------------------------

export const EvalExpectationKind = z.enum(['must_find', 'must_not_flag']);
export type EvalExpectationKind = z.infer<typeof EvalExpectationKind>;

/** One thing the agent must find, or must not flag, in a case's frozen diff. */
export const EvalExpectationItem = z
  .object({
    kind: EvalExpectationKind,
    file: z.string().min(1).max(1024),
    start_line: z.number().int().min(1),
    /** Missing means `end_line = start_line`; a reversed range is swapped when matching. */
    end_line: z.number().int().min(1).optional(),
    severity: z.string().max(40).optional(),
    category: z.string().max(60).optional(),
    title: z.string().max(300).optional(),
  })
  .strict();
export type EvalExpectationItem = z.infer<typeof EvalExpectationItem>;

export const EvalCaseMeta = z
  .object({
    title: z.string().max(500).optional(),
    body: z.string().max(BODY_MAX).optional(),
  })
  .strict();
export type EvalCaseMeta = z.infer<typeof EvalCaseMeta>;

// ---- cases -------------------------------------------------------------------

export const EvalSuiteOwnerKind = z.enum(['agent', 'skill']);
export type EvalSuiteOwnerKind = z.infer<typeof EvalSuiteOwnerKind>;

/** Request body of create (POST) and edit (PUT) of a case. Unknown fields are rejected. */
export const EvalCaseSave = z
  .object({
    name: z.string().trim().min(1).max(NAME_MAX),
    input_diff: z
      .string()
      .min(1)
      .refine((s) => diffByteLength(s) <= DIFF_MAX_BYTES, { message: 'Diff is larger than 200 KB' }),
    input_meta: EvalCaseMeta.optional(),
    expected_output: z.array(EvalExpectationItem).max(ITEMS_MAX),
    notes: z.string().max(NOTES_MAX).nullish(),
    source_finding_id: z.string().uuid().nullish(),
  })
  .strict();
export type EvalCaseSave = z.infer<typeof EvalCaseSave>;

export const EvalCaseDto = z.object({
  id: z.string().uuid(),
  owner_kind: EvalSuiteOwnerKind,
  owner_id: z.string().uuid(),
  name: z.string(),
  input_diff: z.string(),
  input_meta: EvalCaseMeta,
  expected_output: z.array(EvalExpectationItem),
  notes: z.string().nullable(),
  source_finding_id: z.string().uuid().nullable(),
  created_at: z.string(),
  updated_at: z.string(),
});
export type EvalCaseDto = z.infer<typeof EvalCaseDto>;

export const EvalCaseStatus = z.enum(['passed', 'failed', 'error']);
export type EvalCaseStatus = z.infer<typeof EvalCaseStatus>;

/**
 * The case's result in the newest run that has one. `expected_count` is the number of
 * `must_find` items of that result's expectation copy, `got_count` the findings kept.
 */
export const EvalCaseLastResult = z.object({
  status: EvalCaseStatus,
  expected_count: z.number().int().min(0),
  got_count: z.number().int().min(0),
  /** How long that case took, and what it cost (`null` = no price known). */
  duration_ms: z.number().int().min(0),
  cost_usd: z.number().nullable(),
});
export type EvalCaseLastResult = z.infer<typeof EvalCaseLastResult>;

export const EvalCaseListItem = EvalCaseDto.extend({
  last_result: EvalCaseLastResult.nullable(),
});
export type EvalCaseListItem = z.infer<typeof EvalCaseListItem>;

export const EvalCaseListResponse = z.array(EvalCaseListItem);
export type EvalCaseListResponse = z.infer<typeof EvalCaseListResponse>;

export const EvalCaseDeleteResponse = z.object({ ok: z.literal(true) });
export type EvalCaseDeleteResponse = z.infer<typeof EvalCaseDeleteResponse>;

/** A case pre-filled from a finding. Nothing is persisted by the draft endpoint. */
export const EvalCaseDraft = z.object({
  name: z.string(),
  /** `null` when the PR file has no stored patch (the user pastes a diff). */
  input_diff: z.string().nullable(),
  diff_notice: z.enum(['no_patch', 'lines_not_covered']).nullable(),
  input_meta: EvalCaseMeta,
  expected_output: z.array(EvalExpectationItem),
  /** The review's agent when it exists in the workspace, else `null` (the user picks). */
  owner_agent_id: z.string().uuid().nullable(),
  /** A case already made from this finding (AC-11), else `null`. */
  existing_case_id: z.string().uuid().nullable(),
  source_finding_id: z.string().uuid(),
});
export type EvalCaseDraft = z.infer<typeof EvalCaseDraft>;

// ---- runs --------------------------------------------------------------------

export const EvalRunScope = z.enum(['full', 'single_case']);
export type EvalRunScope = z.infer<typeof EvalRunScope>;

export const EvalRunStatus = z.enum(['queued', 'running', 'done', 'partial', 'failed']);
export type EvalRunStatus = z.infer<typeof EvalRunStatus>;

/**
 * Body of `POST /agents/:id/eval-runs`: empty = a full run; `case_id` = a single-case run
 * (SPEC-04). Any other field is rejected.
 */
export const EvalRunStart = z.object({ case_id: z.string().uuid().optional() }).strict();
export type EvalRunStart = z.infer<typeof EvalRunStart>;

/** Body of `POST /skills/:id/eval-runs`: the host agent is required (SPEC-04). */
export const EvalSkillRunStart = z
  .object({ host_agent_id: z.string().uuid(), case_id: z.string().uuid().optional() })
  .strict();
export type EvalSkillRunStart = z.infer<typeof EvalSkillRunStart>;

/** Query of `GET /agents/:id/eval-dashboard`: whole days, 1 to 365, default 30. */
export const EvalDashboardQuery = z.object({
  days: z.coerce.number().int().min(1).max(365).default(30),
});
export type EvalDashboardQuery = z.infer<typeof EvalDashboardQuery>;

export const EvalRunStartResponse = z.object({
  run_id: z.string().uuid(),
  status: z.literal('queued'),
});
export type EvalRunStartResponse = z.infer<typeof EvalRunStartResponse>;

export const EvalSkillVersion = z.object({
  skill_id: z.string().uuid(),
  version: z.number().int(),
});
export type EvalSkillVersion = z.infer<typeof EvalSkillVersion>;

export const EvalSuiteRun = z.object({
  id: z.string().uuid(),
  owner_kind: EvalSuiteOwnerKind,
  owner_id: z.string().uuid(),
  scope: EvalRunScope,
  status: EvalRunStatus,
  progress: z.object({ done: z.number().int().min(0), total: z.number().int().min(0) }),
  dataset_version: z.number().int(),
  agent_version: z.number().int(),
  skill_versions: z.array(EvalSkillVersion),
  provider: z.string(),
  model: z.string(),
  strategy: z.string(),
  recall: z.number().nullable(),
  precision: z.number().nullable(),
  citation_accuracy: z.number().nullable(),
  invalid_citations: z.number().int().min(0),
  passed: z.number().int().min(0),
  scored: z.number().int().min(0),
  cost_usd: z.number().nullable(),
  duration_ms: z.number().int().min(0),
  ran_at: z.string(),
  error: z.string().nullable(),
  /** The host agent of a skill run (SPEC-04); `null` for agent-owned runs. */
  host_agent_id: z.string().uuid().nullable(),
});
export type EvalSuiteRun = z.infer<typeof EvalSuiteRun>;

export const EvalSuiteRunListResponse = z.array(EvalSuiteRun);
export type EvalSuiteRunListResponse = z.infer<typeof EvalSuiteRunListResponse>;

/** A finding as stored on a case result (what the engine returned, trimmed for display). */
export const EvalResultFinding = z.object({
  file: z.string(),
  start_line: z.number().int(),
  end_line: z.number().int(),
  severity: z.string(),
  category: z.string(),
  title: z.string(),
  rationale: z.string(),
});
export type EvalResultFinding = z.infer<typeof EvalResultFinding>;

export const EvalDroppedFinding = z.object({
  finding: EvalResultFinding,
  reason: z.string(),
});
export type EvalDroppedFinding = z.infer<typeof EvalDroppedFinding>;

export const EvalMatchPair = z.object({
  item_index: z.number().int().min(0),
  finding_index: z.number().int().min(0),
});
export type EvalMatchPair = z.infer<typeof EvalMatchPair>;

export const EvalCaseResultDto = z.object({
  /** `null` is never stored on write; the case row may be deleted later, the result stays. */
  case_id: z.string().uuid().nullable(),
  position: z.number().int().min(0),
  case_name: z.string(),
  expectation: z.array(EvalExpectationItem),
  status: EvalCaseStatus,
  kept: z.array(EvalResultFinding),
  dropped: z.array(EvalDroppedFinding),
  matches: z.array(EvalMatchPair),
  tokens_in: z.number().int().min(0),
  tokens_out: z.number().int().min(0),
  cost_usd: z.number().nullable(),
  duration_ms: z.number().int().min(0),
  error: z.string().nullable(),
});
export type EvalCaseResultDto = z.infer<typeof EvalCaseResultDto>;

export const EvalSuiteRunDetail = EvalSuiteRun.extend({
  /** The agent's system prompt as snapshotted at run start. */
  system_prompt: z.string(),
  case_results: z.array(EvalCaseResultDto),
});
export type EvalSuiteRunDetail = z.infer<typeof EvalSuiteRunDetail>;

// ---- dashboard and run-all (SPEC-04) ----------------------------------------

/** One point of a card's sparkline (a counted run), oldest first. */
export const EvalSparkPoint = z.object({
  ran_at: z.string(),
  recall: z.number().nullable(),
  precision: z.number().nullable(),
  citation_accuracy: z.number().nullable(),
});
export type EvalSparkPoint = z.infer<typeof EvalSparkPoint>;

/** One card per agent that has cases; metrics are `null` ("n/a") with no counted run. */
export const EvalOverviewCard = z.object({
  agent_id: z.string().uuid(),
  agent_name: z.string(),
  provider: z.string(),
  model: z.string(),
  last_counted_at: z.string().nullable(),
  /** The latest counted run's agent version and passed / scored cases; `null` with no counted run. */
  last_agent_version: z.number().int().nullable(),
  last_passed: z.number().int().min(0).nullable(),
  last_scored: z.number().int().min(0).nullable(),
  recall: z.number().nullable(),
  precision: z.number().nullable(),
  citation_accuracy: z.number().nullable(),
  /** At most the last 10 counted runs, oldest first. */
  sparkline: z.array(EvalSparkPoint).max(10),
});
export type EvalOverviewCard = z.infer<typeof EvalOverviewCard>;

export const EvalOverviewRun = EvalSuiteRun.extend({ agent_name: z.string() });
export type EvalOverviewRun = z.infer<typeof EvalOverviewRun>;

export const EvalOverview = z.object({
  cards: z.array(EvalOverviewCard),
  /** The 20 newest agent-owned runs of both scopes. */
  recent_runs: z.array(EvalOverviewRun).max(20),
});
export type EvalOverview = z.infer<typeof EvalOverview>;

export const EvalTrendPointDto = z.object({
  run_id: z.string().uuid(),
  ran_at: z.string(),
  agent_version: z.number().int(),
  dataset_version: z.number().int(),
  recall: z.number().nullable(),
  precision: z.number().nullable(),
  citation_accuracy: z.number().nullable(),
});
export type EvalTrendPointDto = z.infer<typeof EvalTrendPointDto>;

/** Where the dataset version changes: between trend points `index - 1` and `index`. */
export const EvalDatasetChange = z.object({
  index: z.number().int().min(1),
  from: z.number().int(),
  to: z.number().int(),
});
export type EvalDatasetChange = z.infer<typeof EvalDatasetChange>;

export const EvalDropAlert = z.object({
  metric: z.enum(['recall', 'precision', 'citation_accuracy']),
  /** Percentage points lost against the previous counted run of the same dataset version. */
  drop_points: z.number(),
  agent_version: z.number().int(),
  previous_agent_version: z.number().int(),
  dataset_version: z.number().int(),
});
export type EvalDropAlert = z.infer<typeof EvalDropAlert>;

export const EvalAgentDashboard = z.object({
  agent_id: z.string().uuid(),
  days: z.number().int(),
  latest: EvalSuiteRun.nullable(),
  previous: EvalSuiteRun.nullable(),
  trend: z.array(EvalTrendPointDto),
  dataset_changes: z.array(EvalDatasetChange),
  alerts: z.array(EvalDropAlert),
});
export type EvalAgentDashboard = z.infer<typeof EvalAgentDashboard>;

export const EvalRunAllSkipReason = z.enum(['disabled', 'no_cases', 'too_many_cases', 'active_run']);
export type EvalRunAllSkipReason = z.infer<typeof EvalRunAllSkipReason>;

export const EvalRunAllResponse = z.object({
  started: z.array(z.object({ agent_id: z.string().uuid(), run_id: z.string().uuid() })),
  skipped: z.array(
    z.object({ agent_id: z.string().uuid(), agent_name: z.string(), reason: EvalRunAllSkipReason }),
  ),
});
export type EvalRunAllResponse = z.infer<typeof EvalRunAllResponse>;
