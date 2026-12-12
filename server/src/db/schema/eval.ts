import { sql } from 'drizzle-orm';
import {
  pgTable,
  uuid,
  text,
  integer,
  boolean,
  jsonb,
  timestamp,
  doublePrecision,
  index,
  uniqueIndex,
  primaryKey,
} from 'drizzle-orm/pg-core';
import type {
  EvalCaseMeta,
  EvalDroppedFinding,
  EvalExpectationItem,
  EvalMatchPair,
  EvalResultFinding,
  EvalSkillVersion,
} from '@devdigest/shared';
import { workspaces } from './core';
import { pullRequests } from './pulls';

// ============================================================ Eval / Conformance / Compose

export const evalCases = pgTable(
  'eval_cases',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    ownerKind: text('owner_kind', { enum: ['skill', 'agent'] }).notNull(),
    ownerId: uuid('owner_id').notNull(),
    name: text('name').notNull(),
    inputDiff: text('input_diff'),
    inputFiles: jsonb('input_files'),
    inputMeta: jsonb('input_meta').$type<EvalCaseMeta>(),
    expectedOutput: jsonb('expected_output').$type<EvalExpectationItem[]>(),
    notes: text('notes'),
    /** Traceability only: no FK, so a finding's later deletion never touches the case (AC-12). */
    sourceFindingId: uuid('source_finding_id'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => ({
    // Case-sensitive unique name per owner (names are trimmed before they are stored).
    nameUq: uniqueIndex('eval_cases_owner_name_uq').on(t.ownerKind, t.ownerId, t.name),
    sourceFindingIdx: index('eval_cases_source_finding_idx').on(t.sourceFindingId),
  }),
);

/** Per-owner dataset version, bumped in the same transaction as every case write. */
export const evalDatasets = pgTable(
  'eval_datasets',
  {
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    ownerKind: text('owner_kind', { enum: ['skill', 'agent'] }).notNull(),
    ownerId: uuid('owner_id').notNull(),
    version: integer('version').notNull().default(0),
  },
  (t) => ({ pk: primaryKey({ columns: [t.ownerKind, t.ownerId] }) }),
);

/** Frozen config of a run: the system prompt, strategy and skills it executes with. */
export interface EvalRunSnapshot {
  systemPrompt: string;
  strategy: string;
  skills: { id: string; version: number; name: string; description: string; body: string }[];
  cases: {
    id: string;
    name: string;
    inputDiff: string;
    inputMeta: EvalCaseMeta;
    expectedOutput: EvalExpectationItem[];
  }[];
  /** Skill runs only (SPEC-04): the host agent and the skill, each with the version it ran at. */
  hostAgentId?: string;
  hostAgentVersion?: number;
  skillId?: string;
  skillVersion?: number;
}

export const evalSuiteRuns = pgTable(
  'eval_suite_runs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    ownerKind: text('owner_kind', { enum: ['skill', 'agent'] }).notNull(),
    ownerId: uuid('owner_id').notNull(),
    scope: text('scope', { enum: ['full', 'single_case'] }).notNull().default('full'),
    status: text('status', { enum: ['queued', 'running', 'done', 'partial', 'failed'] }).notNull(),
    progressDone: integer('progress_done').notNull().default(0),
    progressTotal: integer('progress_total').notNull().default(0),
    datasetVersion: integer('dataset_version').notNull(),
    agentVersion: integer('agent_version').notNull(),
    skillVersions: jsonb('skill_versions').$type<EvalSkillVersion[]>().notNull(),
    provider: text('provider').notNull(),
    model: text('model').notNull(),
    strategy: text('strategy').notNull(),
    snapshot: jsonb('snapshot').$type<EvalRunSnapshot>().notNull(),
    recall: doublePrecision('recall'),
    precision: doublePrecision('precision'),
    citationAccuracy: doublePrecision('citation_accuracy'),
    invalidCitations: integer('invalid_citations').notNull().default(0),
    passed: integer('passed').notNull().default(0),
    scored: integer('scored').notNull().default(0),
    costUsd: doublePrecision('cost_usd'),
    durationMs: integer('duration_ms').notNull().default(0),
    error: text('error'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    startedAt: timestamp('started_at', { withTimezone: true }),
    finishedAt: timestamp('finished_at', { withTimezone: true }),
  },
  (t) => ({
    // At most one queued/running run per owner, enforced by the database (AC-22).
    activeUq: uniqueIndex('eval_suite_runs_active_uq')
      .on(t.ownerKind, t.ownerId)
      .where(sql`status IN ('queued','running')`),
    ownerCreatedIdx: index('eval_suite_runs_owner_created_idx').on(t.ownerKind, t.ownerId, t.createdAt),
  }),
);

/** One scored case of a suite run. `case_id` has no FK: a deleted case keeps its results (AC-9). */
export const evalCaseResults = pgTable(
  'eval_case_results',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    runId: uuid('run_id')
      .notNull()
      .references(() => evalSuiteRuns.id, { onDelete: 'cascade' }),
    caseId: uuid('case_id'),
    position: integer('position').notNull(),
    caseName: text('case_name').notNull(),
    expectation: jsonb('expectation').$type<EvalExpectationItem[]>().notNull(),
    status: text('status', { enum: ['passed', 'failed', 'error'] }).notNull(),
    kept: jsonb('kept').$type<EvalResultFinding[]>().notNull(),
    dropped: jsonb('dropped').$type<EvalDroppedFinding[]>().notNull(),
    matches: jsonb('matches').$type<EvalMatchPair[]>().notNull(),
    tokensIn: integer('tokens_in').notNull().default(0),
    tokensOut: integer('tokens_out').notNull().default(0),
    costUsd: doublePrecision('cost_usd'),
    durationMs: integer('duration_ms').notNull().default(0),
    error: text('error'),
  },
  (t) => ({
    runIdx: index('eval_case_results_run_idx').on(t.runId),
    caseIdx: index('eval_case_results_case_idx').on(t.caseId),
  }),
);

export const evalRuns = pgTable('eval_runs', {
  id: uuid('id').primaryKey().defaultRandom(),
  caseId: uuid('case_id')
    .notNull()
    .references(() => evalCases.id, { onDelete: 'cascade' }),
  ranAt: timestamp('ran_at', { withTimezone: true }).defaultNow().notNull(),
  actualOutput: jsonb('actual_output'),
  pass: boolean('pass'),
  recall: doublePrecision('recall'),
  precision: doublePrecision('precision'),
  citationAccuracy: doublePrecision('citation_accuracy'),
  durationMs: integer('duration_ms'),
  costUsd: doublePrecision('cost_usd'),
});

export const conformanceChecks = pgTable('conformance_checks', {
  id: uuid('id').primaryKey().defaultRandom(),
  prId: uuid('pr_id')
    .notNull()
    .references(() => pullRequests.id, { onDelete: 'cascade' }),
  specId: text('spec_id').notNull(),
  completenessPct: doublePrecision('completeness_pct'),
  items: jsonb('items'),
});

export const composedReviews = pgTable('composed_reviews', {
  id: uuid('id').primaryKey().defaultRandom(),
  prId: uuid('pr_id')
    .notNull()
    .references(() => pullRequests.id, { onDelete: 'cascade' }),
  body: text('body').notNull(),
  verdict: text('verdict'),
  postedAt: timestamp('posted_at', { withTimezone: true }),
  githubReviewId: text('github_review_id'),
});
