import { z } from 'zod';

/**
 * PR Brief building blocks: Intent, Blast radius, Risks, PR History,
 * Smart Diff. Composed into PrBrief.
 */

// ---- Intent ----
export const Intent = z.object({
  intent: z.string(),
  in_scope: z.array(z.string()),
  out_of_scope: z.array(z.string()),
});
export type Intent = z.infer<typeof Intent>;

/** How sure the Intent Layer is; computed in code from available sources, never by the model. */
export const IntentConfidence = z.enum(['high', 'medium', 'low']);
export type IntentConfidence = z.infer<typeof IntentConfidence>;

/** Whether the intent came from the author's description or was inferred from the changes alone. */
export const IntentMode = z.enum(['author_description', 'inferred_from_changes']);
export type IntentMode = z.infer<typeof IntentMode>;

export const IntentSourceKind = z.enum([
  'title',
  'body',
  'issue',
  'doc',
  'files',
  'hunks',
  'commits',
  'added_lines',
]);
export type IntentSourceKind = z.infer<typeof IntentSourceKind>;

/** One input that fed the intent: kind + reference + size. Never the content. */
export const IntentSource = z.object({
  kind: IntentSourceKind,
  ref: z.string(),
  chars: z.number().int(),
  truncated: z.boolean(),
});
export type IntentSource = z.infer<typeof IntentSource>;

export const MissingContextReason = z.enum([
  'not_found',
  'unreachable',
  'no_token',
  'timeout',
  'not_present_at_head',
  'path_not_allowlisted',
  'too_large',
  'host_not_allowlisted',
]);
export type MissingContextReason = z.infer<typeof MissingContextReason>;

/** A referenced ticket/plan/spec/link that could not be used (never replaced by invention). */
export const MissingContext = z.object({
  ref: z.string(),
  reason: MissingContextReason,
});
export type MissingContext = z.infer<typeof MissingContext>;

// ---- Blast radius ----
export const ChangedSymbol = z.object({
  name: z.string(),
  file: z.string(),
  kind: z.string(),
});
export type ChangedSymbol = z.infer<typeof ChangedSymbol>;

export const BlastCaller = z.object({
  name: z.string(),
  file: z.string(),
  line: z.number().int(),
});
export type BlastCaller = z.infer<typeof BlastCaller>;

export const DownstreamImpact = z.object({
  symbol: z.string(),
  callers: z.array(BlastCaller),
  endpoints_affected: z.array(z.string()),
  crons_affected: z.array(z.string()),
});
export type DownstreamImpact = z.infer<typeof DownstreamImpact>;

export const BlastRadius = z.object({
  changed_symbols: z.array(ChangedSymbol),
  downstream: z.array(DownstreamImpact),
  summary: z.string(),
});
export type BlastRadius = z.infer<typeof BlastRadius>;

// ---- Risks ----
export const RiskSeverity = z.enum(['high', 'medium', 'low']);
export type RiskSeverity = z.infer<typeof RiskSeverity>;

export const Risk = z.object({
  kind: z.string(),
  title: z.string(),
  explanation: z.string(),
  severity: RiskSeverity,
  file_refs: z.array(z.string()),
});
export type Risk = z.infer<typeof Risk>;

export const Risks = z.object({
  risks: z.array(Risk),
});
export type Risks = z.infer<typeof Risks>;

// ---- PR History ----
export const PrHistoryItem = z.object({
  pr_number: z.number().int(),
  title: z.string(),
  merged_at: z.string(),
  author: z.string(),
  files_overlap: z.array(z.string()),
  notes: z.string(),
});
export type PrHistoryItem = z.infer<typeof PrHistoryItem>;

export const PrHistory = z.object({
  history: z.array(PrHistoryItem),
});
export type PrHistory = z.infer<typeof PrHistory>;

// ---- Smart Diff ----
export const SmartDiffRole = z.enum(['core', 'tests', 'wiring', 'docs', 'boilerplate']);
export type SmartDiffRole = z.infer<typeof SmartDiffRole>;

export const SmartDiffFile = z.object({
  path: z.string(),
  pseudocode_summary: z.string().nullish(),
  additions: z.number().int(),
  deletions: z.number().int(),
  finding_lines: z.array(z.number().int()),
});
export type SmartDiffFile = z.infer<typeof SmartDiffFile>;

export const SmartDiffGroup = z.object({
  role: SmartDiffRole,
  files: z.array(SmartDiffFile),
});
export type SmartDiffGroup = z.infer<typeof SmartDiffGroup>;

export const ProposedSplit = z.object({
  name: z.string(),
  files: z.array(z.string()),
});
export type ProposedSplit = z.infer<typeof ProposedSplit>;

export const SmartDiff = z.object({
  groups: z.array(SmartDiffGroup),
  split_suggestion: z.object({
    too_big: z.boolean(),
    total_lines: z.number().int(),
    proposed_splits: z.array(ProposedSplit),
  }),
});
export type SmartDiff = z.infer<typeof SmartDiff>;

// ---- Composed PR Brief (pr_brief.json) ----
export const PrBrief = z.object({
  intent: Intent,
  blast: BlastRadius,
  risks: Risks,
  history: PrHistory,
});
export type PrBrief = z.infer<typeof PrBrief>;

// ---- Stored PR Brief record (pr_brief row, GET/POST /pulls/:id/brief) ----
export const BriefRiskRef = z
  .object({
    file: z.string().min(1),
    line_start: z.number().int().min(1).optional(),
    line_end: z.number().int().min(1).optional(),
  })
  .refine(
    (r) => r.line_start === undefined || r.line_end === undefined || r.line_end >= r.line_start,
    { message: 'line_end must be >= line_start', path: ['line_end'] },
  );
export type BriefRiskRef = z.infer<typeof BriefRiskRef>;

export const BriefRisk = z.object({
  kind: z.string(),
  title: z.string(),
  explanation: z.string(),
  severity: RiskSeverity,
  refs: z.array(BriefRiskRef).min(1),
});
export type BriefRisk = z.infer<typeof BriefRisk>;

export const ReviewFocusItem = z.object({
  file: z.string().min(1),
  line: z.number().int().min(1),
  reason: z.string(),
});
export type ReviewFocusItem = z.infer<typeof ReviewFocusItem>;

export const BriefInputKind = z.enum([
  'intent',
  'blast',
  'files',
  'hunks',
  'finding_lines',
  'title',
  'body',
  'issue',
  'doc',
]);
export type BriefInputKind = z.infer<typeof BriefInputKind>;

/** One input that fed the brief: kind + reference + size. Never the content. */
export const BriefInput = z.object({
  kind: BriefInputKind,
  ref: z.string(),
  tokens: z.number().int().min(0),
  truncated: z.boolean(),
  dropped: z.boolean(),
});
export type BriefInput = z.infer<typeof BriefInput>;

export const BriefMissingInput = z.enum(['intent', 'blast', 'issue', 'docs']);
export type BriefMissingInput = z.infer<typeof BriefMissingInput>;

export const BriefMissingReason = z.enum([
  'not_derived',
  'no_clone',
  'flag_off',
  'index_failed',
  'index_partial',
  'repo_too_large',
  'no_data',
  'not_found',
  'unreachable',
  'no_token',
  'timeout',
  'not_present_at_head',
  'path_not_allowlisted',
  'too_large',
  'host_not_allowlisted',
]);
export type BriefMissingReason = z.infer<typeof BriefMissingReason>;

export const BriefMissing = z.object({
  input: BriefMissingInput,
  ref: z.string().optional(),
  reason: BriefMissingReason,
});
export type BriefMissing = z.infer<typeof BriefMissing>;

export const PrBriefRecord = z.object({
  summary: z.string().min(1).max(600),
  risks: z.array(BriefRisk).max(8),
  review_focus: z.array(ReviewFocusItem).max(10),
  head_sha: z.string(),
  generated_at: z.string(),
  provider: z.string(),
  model: z.string(),
  tokens_in: z.number().int().min(0).nullable(),
  tokens_out: z.number().int().min(0).nullable(),
  cost_usd: z.number().nullable(),
  inputs: z.array(BriefInput),
  missing: z.array(BriefMissing),
  dropped: z.object({
    risks: z.number().int().min(0),
    review_focus: z.number().int().min(0),
  }),
});
export type PrBriefRecord = z.infer<typeof PrBriefRecord>;

export const PrBriefResponse = z.object({
  brief: PrBriefRecord.nullable(),
  current_head_sha: z.string(),
  stale: z.boolean(),
});
export type PrBriefResponse = z.infer<typeof PrBriefResponse>;
