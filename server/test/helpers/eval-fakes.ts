import { randomUUID } from 'node:crypto';
import type { EvalExpectationItem } from '@devdigest/shared';
import { MockLLMProvider } from '../../src/adapters/mocks.js';
import { parseUnifiedDiff } from '../../src/adapters/git/diff-parser.js';
import type { AgentRow, EvalCaseResultRow, EvalCaseRow, EvalSuiteRunRow } from '../../src/db/rows.js';
import { EvalService } from '../../src/modules/eval/service.js';
import type {
  CaseListRow,
  CaseResultWrite,
  CaseWrite,
  CaseWriteResult,
  EvalDeps,
  EvalStore,
  FindingSource,
  InsertRunResult,
  NewRun,
  OwnerRef,
  OwnerSnapshot,
  RunFinish,
  RunWithResults,
} from '../../src/modules/eval/ports.js';
import type { SnapshotSkill } from '../../src/modules/eval/helpers.js';

export const WS = '11111111-1111-4111-8111-111111111111';
export const OTHER_WS = '99999999-9999-4999-8999-999999999999';
export const AGENT_ID = '22222222-2222-4222-8222-222222222222';
export const FINDING_ID = '33333333-3333-4333-8333-333333333333';

const ACTIVE = new Set(['queued', 'running']);
const key = (o: OwnerRef) => `${o.kind}:${o.id}`;

/**
 * In-memory `EvalStore`: workspace scoping, per-owner unique case names, the dataset
 * version bump, one active run per owner and conditional (active-only) executor writes.
 * `clock` is shared with the service so `created_at` follows the test's fixed time.
 */
export class InMemoryEvalStore implements EvalStore {
  cases = new Map<string, EvalCaseRow>();
  datasets = new Map<string, number>();
  runs = new Map<string, EvalSuiteRunRow>();
  results: EvalCaseResultRow[] = [];

  constructor(private clock: { now: () => Date }) {}

  datasetVersion(owner: OwnerRef): number {
    return this.datasets.get(key(owner)) ?? 0;
  }

  private bump(owner: OwnerRef) {
    this.datasets.set(key(owner), this.datasetVersion(owner) + 1);
  }

  private ownerCases(ws: string, owner: OwnerRef): EvalCaseRow[] {
    return [...this.cases.values()].filter(
      (c) => c.workspaceId === ws && c.ownerKind === owner.kind && c.ownerId === owner.id,
    );
  }

  async listCases(ws: string, owner: OwnerRef): Promise<CaseListRow[]> {
    return this.ownerCases(ws, owner).map((c) => {
      const newest = [...this.results]
        .filter((r) => r.caseId === c.id)
        .sort(
          (a, b) =>
            (this.runs.get(b.runId)?.createdAt.getTime() ?? 0) - (this.runs.get(a.runId)?.createdAt.getTime() ?? 0),
        )[0];
      return {
        case: c,
        lastResult: newest
          ? {
              status: newest.status,
              expectedCount: newest.expectation.filter((i) => i.kind === 'must_find').length,
              gotCount: newest.kept.length,
            }
          : null,
      };
    });
  }

  async getCase(ws: string, id: string) {
    const c = this.cases.get(id);
    return c && c.workspaceId === ws ? c : undefined;
  }

  async findCaseBySourceFinding(ws: string, findingId: string) {
    return [...this.cases.values()].find((c) => c.workspaceId === ws && c.sourceFindingId === findingId);
  }

  async createCase(ws: string, owner: OwnerRef, data: CaseWrite): Promise<CaseWriteResult> {
    if (this.ownerCases(ws, owner).some((c) => c.name === data.name)) return { status: 'name_conflict' };
    const now = this.clock.now();
    const row: EvalCaseRow = {
      id: randomUUID(),
      workspaceId: ws,
      ownerKind: owner.kind,
      ownerId: owner.id,
      name: data.name,
      inputDiff: data.inputDiff,
      inputFiles: null,
      inputMeta: data.inputMeta,
      expectedOutput: data.expectedOutput,
      notes: data.notes,
      sourceFindingId: data.sourceFindingId ?? null,
      createdAt: now,
      updatedAt: now,
    };
    this.cases.set(row.id, row);
    this.bump(owner);
    return { status: 'ok', case: row };
  }

  async updateCase(ws: string, caseId: string, data: CaseWrite): Promise<CaseWriteResult> {
    const existing = await this.getCase(ws, caseId);
    if (!existing) return { status: 'not_found' };
    const owner = { kind: existing.ownerKind, id: existing.ownerId };
    if (this.ownerCases(ws, owner).some((c) => c.id !== caseId && c.name === data.name)) {
      return { status: 'name_conflict' };
    }
    const row: EvalCaseRow = {
      ...existing,
      name: data.name,
      inputDiff: data.inputDiff,
      inputMeta: data.inputMeta,
      expectedOutput: data.expectedOutput,
      notes: data.notes,
      updatedAt: this.clock.now(),
    };
    this.cases.set(caseId, row);
    this.bump(owner);
    return { status: 'ok', case: row };
  }

  async deleteCase(ws: string, caseId: string): Promise<boolean> {
    const existing = await this.getCase(ws, caseId);
    if (!existing) return false;
    this.cases.delete(caseId);
    this.bump({ kind: existing.ownerKind, id: existing.ownerId });
    return true;
  }

  async snapshotOwner(ws: string, owner: OwnerRef): Promise<OwnerSnapshot> {
    // Copies, like a repeatable-read transaction: later edits must not leak in.
    return {
      datasetVersion: this.datasetVersion(owner),
      cases: structuredClone(this.ownerCases(ws, owner)),
    };
  }

  async insertRun(run: NewRun): Promise<InsertRunResult> {
    const active = [...this.runs.values()].find((r) => key({ kind: r.ownerKind, id: r.ownerId }) === key(run.owner) && ACTIVE.has(r.status));
    if (active) return { activeRunId: active.id };
    const row: EvalSuiteRunRow = {
      id: randomUUID(),
      workspaceId: run.workspaceId,
      ownerKind: run.owner.kind,
      ownerId: run.owner.id,
      scope: 'full',
      status: 'queued',
      progressDone: 0,
      progressTotal: run.total,
      datasetVersion: run.datasetVersion,
      agentVersion: run.agentVersion,
      skillVersions: run.skillVersions,
      provider: run.provider,
      model: run.model,
      strategy: run.strategy,
      snapshot: structuredClone(run.snapshot),
      recall: null,
      precision: null,
      citationAccuracy: null,
      invalidCitations: 0,
      passed: 0,
      scored: 0,
      costUsd: null,
      durationMs: 0,
      error: null,
      createdAt: this.clock.now(),
      startedAt: null,
      finishedAt: null,
    };
    this.runs.set(row.id, row);
    return { runId: row.id };
  }

  async sweepInterrupted(ws: string, owner: OwnerRef, createdBefore: Date, finishedAt: Date): Promise<number> {
    let n = 0;
    for (const r of this.runs.values()) {
      if (
        r.workspaceId === ws &&
        key({ kind: r.ownerKind, id: r.ownerId }) === key(owner) &&
        ACTIVE.has(r.status) &&
        r.createdAt < createdBefore
      ) {
        this.runs.set(r.id, { ...r, status: 'failed', error: 'interrupted', finishedAt });
        n++;
      }
    }
    return n;
  }

  private activeRun(runId: string): EvalSuiteRunRow | undefined {
    const r = this.runs.get(runId);
    return r && ACTIVE.has(r.status) ? r : undefined;
  }

  async markRunning(runId: string, startedAt: Date): Promise<boolean> {
    const r = this.activeRun(runId);
    if (!r) return false;
    this.runs.set(runId, { ...r, status: 'running', startedAt });
    return true;
  }

  async saveCaseResult(runId: string, result: CaseResultWrite, progressDone: number): Promise<boolean> {
    const r = this.activeRun(runId);
    if (!r) return false;
    this.runs.set(runId, { ...r, progressDone });
    this.results.push({ id: randomUUID(), runId, ...result });
    return true;
  }

  async finishRun(runId: string, f: RunFinish): Promise<boolean> {
    const r = this.activeRun(runId);
    if (!r) return false;
    this.runs.set(runId, { ...r, ...f });
    return true;
  }

  async listRuns(ws: string, owner: OwnerRef): Promise<EvalSuiteRunRow[]> {
    return [...this.runs.values()]
      .filter((r) => r.workspaceId === ws && key({ kind: r.ownerKind, id: r.ownerId }) === key(owner))
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  }

  async getRun(ws: string, runId: string): Promise<RunWithResults | undefined> {
    const run = this.runs.get(runId);
    if (!run || run.workspaceId !== ws) return undefined;
    return { run, results: this.results.filter((r) => r.runId === runId).sort((a, b) => a.position - b.position) };
  }

  async deleteOwnerData(ws: string, owner: OwnerRef): Promise<void> {
    for (const r of [...this.runs.values()]) {
      if (r.workspaceId === ws && key({ kind: r.ownerKind, id: r.ownerId }) === key(owner)) {
        this.runs.delete(r.id);
        this.results = this.results.filter((x) => x.runId !== r.id);
      }
    }
    for (const c of this.ownerCases(ws, owner)) this.cases.delete(c.id);
    this.datasets.delete(key(owner));
  }
}

// ---- builders ---------------------------------------------------------------

export const FIXED_NOW = new Date('2026-01-15T10:00:00.000Z');

/** A full git diff: new-side lines 1-6 of src/auth.ts are covered by the hunk. */
export const AUTH_DIFF = [
  'diff --git a/src/auth.ts b/src/auth.ts',
  '--- a/src/auth.ts',
  '+++ b/src/auth.ts',
  '@@ -1,3 +1,6 @@',
  " import { sign } from './sign';",
  "+const KEY = 'sk_test_FAKE_DO_NOT_USE_0000';",
  '+export const a = 1;',
  '+export const b = 2;',
  ' export function login() {}',
  ' export function logout() {}',
  '',
].join('\n');

export const mustFind = (file: string, start: number, end?: number): EvalExpectationItem => ({
  kind: 'must_find',
  file,
  start_line: start,
  ...(end !== undefined ? { end_line: end } : {}),
});

export function makeAgent(over: Partial<AgentRow> = {}): AgentRow {
  return {
    id: AGENT_ID,
    workspaceId: WS,
    name: 'Security Reviewer',
    description: '',
    provider: 'openai',
    model: 'gpt-4.1',
    systemPrompt: 'You are the baseline reviewer.',
    outputSchema: null,
    strategy: 'single-pass',
    ciFailOn: 'critical',
    repoIntel: true,
    enabled: true,
    version: 3,
    createdBy: null,
    createdAt: FIXED_NOW,
    ...over,
  };
}

/** A review the fake model returns: one CRITICAL finding on src/auth.ts line 2. */
export function reviewFixture(findings: { file: string; start: number; end?: number }[] = [{ file: 'src/auth.ts', start: 2 }]) {
  return {
    verdict: 'comment',
    summary: 'summary',
    score: 80,
    findings: findings.map((f, i) => ({
      id: `f${i}`,
      severity: 'CRITICAL',
      category: 'security',
      title: `Finding ${i}`,
      file: f.file,
      start_line: f.start,
      end_line: f.end ?? f.start,
      rationale: 'why',
      confidence: 0.9,
    })),
  };
}

export interface EvalEnv {
  service: EvalService;
  store: InMemoryEvalStore;
  deps: EvalDeps;
  llm: MockLLMProvider;
  agent: { current: AgentRow };
  skills: { current: SnapshotSkill[] };
  finding: { current: FindingSource | undefined };
  clock: { t: Date; now: () => Date; advance: (ms: number) => void };
  scheduled: (() => Promise<void>)[];
  /** Run every scheduled background task to completion. */
  drain: () => Promise<void>;
}

export function makeEnv(opts: { structured?: unknown; agent?: Partial<AgentRow> } = {}): EvalEnv {
  const clock = {
    t: new Date(FIXED_NOW),
    now: () => new Date(clock.t),
    advance: (ms: number) => {
      clock.t = new Date(clock.t.getTime() + ms);
    },
  };
  const store = new InMemoryEvalStore(clock);
  const llm = new MockLLMProvider('openai', { structured: opts.structured ?? reviewFixture() });
  const agent = { current: makeAgent(opts.agent) };
  const skills: { current: SnapshotSkill[] } = { current: [] };
  const finding: { current: FindingSource | undefined } = { current: undefined };
  const scheduled: (() => Promise<void>)[] = [];
  const deps: EvalDeps = {
    store,
    getAgent: async (ws, id) => (agent.current.workspaceId === ws && agent.current.id === id ? agent.current : undefined),
    enabledSkills: async () => skills.current,
    findingSource: async (ws, id) => (finding.current && finding.current.workspaceId === ws && finding.current.finding.id === id ? finding.current : undefined),
    llm: async () => llm,
    estimate: () => null,
    parseDiff: parseUnifiedDiff,
    now: clock.now,
    schedule: (fn) => {
      scheduled.push(fn);
    },
    log: { info: () => {}, warn: () => {} },
    defaultStrategy: 'single-pass',
  };
  return {
    service: new EvalService(deps),
    store,
    deps,
    llm,
    agent,
    skills,
    finding,
    clock,
    scheduled,
    drain: async () => {
      while (scheduled.length > 0) await scheduled.shift()!();
    },
  };
}

export function caseBody(over: Record<string, unknown> = {}) {
  return {
    name: 'hardcoded key',
    input_diff: AUTH_DIFF,
    input_meta: { title: 'Add auth', body: 'Adds login helpers.' },
    expected_output: [mustFind('src/auth.ts', 2)],
    ...over,
  };
}
