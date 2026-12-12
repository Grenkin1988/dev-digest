import type {
  EvalDroppedFinding,
  EvalExpectationItem,
  EvalCaseMeta,
  EvalMatchPair,
  EvalResultFinding,
  EvalRunScope,
  EvalRunStatus,
  EvalSkillVersion,
  EvalSuiteOwnerKind,
  LLMProvider,
  Provider,
  ReviewStrategy,
  UnifiedDiff,
} from '@devdigest/shared';
import type {
  AgentRow,
  EvalCaseResultRow,
  EvalCaseRow,
  EvalRunSnapshot,
  EvalSuiteRunRow,
  SkillRow,
} from '../../db/rows.js';
import type { CostEstimator } from '../reviews/cost.js';
import type { SnapshotSkill } from './helpers.js';

/**
 * Module-local ports of the eval module (SPEC-03). The store is the only data seam:
 * intent-named, workspace-scoped methods, no query builders. `repository.ts` implements
 * it over Drizzle, tests over a Map.
 */

export interface OwnerRef {
  kind: EvalSuiteOwnerKind;
  id: string;
}

/** The writable fields of a case (create and edit share them). */
export interface CaseWrite {
  name: string;
  inputDiff: string;
  inputMeta: EvalCaseMeta;
  expectedOutput: EvalExpectationItem[];
  notes: string | null;
  /** Stored on create only; ignored by `updateCase` (AC-12). */
  sourceFindingId?: string | null;
}

export type CaseWriteResult =
  | { status: 'ok'; case: EvalCaseRow }
  | { status: 'name_conflict' }
  | { status: 'not_found' };

export interface CaseLastResult {
  status: 'passed' | 'failed' | 'error';
  expectedCount: number;
  gotCount: number;
  durationMs: number;
  costUsd: number | null;
}

export interface CaseListRow {
  case: EvalCaseRow;
  lastResult: CaseLastResult | null;
}

export interface OwnerSnapshot {
  datasetVersion: number;
  cases: EvalCaseRow[];
}

export interface NewRun {
  workspaceId: string;
  owner: OwnerRef;
  /** `full` snapshots every case; `single_case` holds exactly one (SPEC-04). */
  scope: EvalRunScope;
  datasetVersion: number;
  agentVersion: number;
  skillVersions: EvalSkillVersion[];
  provider: string;
  model: string;
  strategy: string;
  snapshot: EvalRunSnapshot;
  total: number;
}

export type InsertRunResult = { runId: string } | { activeRunId: string };

/** A case result as the executor writes it (the run id is given separately). */
export interface CaseResultWrite {
  caseId: string | null;
  position: number;
  caseName: string;
  expectation: EvalExpectationItem[];
  status: 'passed' | 'failed' | 'error';
  kept: EvalResultFinding[];
  dropped: EvalDroppedFinding[];
  matches: EvalMatchPair[];
  tokensIn: number;
  tokensOut: number;
  costUsd: number | null;
  durationMs: number;
  error: string | null;
}

export interface RunFinish {
  status: Extract<EvalRunStatus, 'done' | 'partial' | 'failed'>;
  recall: number | null;
  precision: number | null;
  citationAccuracy: number | null;
  invalidCitations: number;
  passed: number;
  scored: number;
  costUsd: number | null;
  durationMs: number;
  error: string | null;
  finishedAt: Date;
}

export interface RunWithResults {
  run: EvalSuiteRunRow;
  results: EvalCaseResultRow[];
}

export interface EvalStore {
  listCases(workspaceId: string, owner: OwnerRef): Promise<CaseListRow[]>;
  getCase(workspaceId: string, caseId: string): Promise<EvalCaseRow | undefined>;
  findCaseBySourceFinding(workspaceId: string, findingId: string): Promise<EvalCaseRow | undefined>;
  /** Insert a case and bump the owner's dataset version in one transaction (AC-4). */
  createCase(workspaceId: string, owner: OwnerRef, data: CaseWrite): Promise<CaseWriteResult>;
  /** Update a case and bump its owner's dataset version in one transaction (AC-8). */
  updateCase(workspaceId: string, caseId: string, data: CaseWrite): Promise<CaseWriteResult>;
  /** Delete a case and bump the dataset version in one transaction; results stay (AC-9). */
  deleteCase(workspaceId: string, caseId: string): Promise<boolean>;
  /** Cases plus dataset version, read in one repeatable-read transaction. */
  snapshotOwner(workspaceId: string, owner: OwnerRef): Promise<OwnerSnapshot>;
  /** Insert a `queued` run; at most one active run per owner (AC-22). */
  insertRun(run: NewRun): Promise<InsertRunResult>;
  /** Fail the owner's runs that stayed active past the cutoff (AC-24). Returns how many. */
  sweepInterrupted(workspaceId: string, owner: OwnerRef, createdBefore: Date, finishedAt: Date): Promise<number>;
  /** Conditional writes: `false` means the run is gone or no longer active (stop quietly). */
  markRunning(runId: string, startedAt: Date): Promise<boolean>;
  saveCaseResult(runId: string, result: CaseResultWrite, progressDone: number): Promise<boolean>;
  finishRun(runId: string, finish: RunFinish): Promise<boolean>;
  listRuns(workspaceId: string, owner: OwnerRef): Promise<EvalSuiteRunRow[]>;
  /** Case counts per owner id of one kind, in one query (run-all, overview). */
  countCasesByOwner(workspaceId: string, kind: EvalSuiteOwnerKind): Promise<Map<string, number>>;
  /** The owner's counted runs (full scope, done or partial), newest first. */
  listCountedRuns(workspaceId: string, owner: OwnerRef): Promise<EvalSuiteRunRow[]>;
  /** Counted runs of every owner of one kind, newest first. */
  listCountedRunsByKind(workspaceId: string, kind: EvalSuiteOwnerKind): Promise<EvalSuiteRunRow[]>;
  /** The newest runs of one owner kind, both scopes and any status. */
  listRecentRunsByKind(workspaceId: string, kind: EvalSuiteOwnerKind, limit: number): Promise<EvalSuiteRunRow[]>;
  /** Fail every owner's runs in the workspace that stayed active past the cutoff. Returns how many. */
  sweepInterruptedAll(workspaceId: string, createdBefore: Date, finishedAt: Date): Promise<number>;
  getRun(workspaceId: string, runId: string): Promise<RunWithResults | undefined>;
  /** Remove the owner's runs (results cascade), cases and dataset version (AC-62). */
  deleteOwnerData(workspaceId: string, owner: OwnerRef): Promise<void>;
}

/** What the draft endpoint needs about a finding, its review and its PR (workspace-checked). */
export interface FindingSource {
  workspaceId: string;
  finding: {
    id: string;
    file: string;
    startLine: number;
    endLine: number;
    severity: string;
    category: string;
    title: string;
    state: 'accepted' | 'dismissed' | 'open';
  };
  /** The review's agent id (no FK; may point at a deleted agent). */
  agentId: string | null;
  pull: { title: string; body: string | null };
  files: { path: string; patch: string | null }[];
}

export interface EvalLogger {
  info: (obj: unknown, msg?: string) => void;
  warn: (obj: unknown, msg?: string) => void;
}

/** Narrow dependencies of `EvalService` and `EvalRunExecutor` (wired in the Container). */
export interface EvalDeps {
  store: EvalStore;
  getAgent: (workspaceId: string, agentId: string) => Promise<AgentRow | undefined>;
  /** A skill of the workspace (any enabled state), or undefined. */
  getSkill: (workspaceId: string, skillId: string) => Promise<SkillRow | undefined>;
  /** Every agent of the workspace (run-all, overview). */
  listAgents: (workspaceId: string) => Promise<AgentRow[]>;
  /** The agent's linked skills that are globally enabled, in link order. */
  enabledSkills: (agentId: string) => Promise<SnapshotSkill[]>;
  findingSource: (workspaceId: string, findingId: string) => Promise<FindingSource | undefined>;
  llm: (provider: Provider) => Promise<LLMProvider>;
  estimate: CostEstimator;
  parseDiff: (raw: string) => UnifiedDiff;
  now: () => Date;
  /** Fire-and-forget: prod runs `fn` after the response; tests capture it. */
  schedule: (fn: () => Promise<void>) => void;
  log: EvalLogger;
  /** Strategy used when the agent has none (the studio default). */
  defaultStrategy: ReviewStrategy;
}
