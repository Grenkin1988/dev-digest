/** Shared test fixtures: finding/review builders and a recording fake ApiPort. */
import type { ApiPort, ToolDeps } from '../src/app/ports.js';
import type {
  ActiveRun,
  AgentInfo,
  BlastRecord,
  ConventionList,
  PullRef,
  RepoRef,
  ReviewFinding,
  ReviewRecord,
  RunInfo,
  StartedRun,
} from '../src/domain/types.js';

export const REPO_ID = 'repo-1';
export const PR_ID = 'pr-1';
export const AGENT_SEC = '11111111-1111-4111-8111-111111111111';
export const AGENT_GEN = '22222222-2222-4222-8222-222222222222';
export const RUN_ID = '33333333-3333-4333-8333-333333333333';

let seq = 0;
export function finding(over: Partial<ReviewFinding> = {}): ReviewFinding {
  seq += 1;
  return {
    id: `f-${seq}`,
    severity: 'WARNING',
    category: 'bug',
    title: `Finding ${seq}`,
    file: 'src/a.ts',
    start_line: 10,
    end_line: 12,
    rationale: 'because',
    suggestion: null,
    confidence: 0.5,
    kind: 'finding',
    accepted_at: null,
    dismissed_at: null,
    ...over,
  };
}

export function review(over: Partial<ReviewRecord> = {}): ReviewRecord {
  return {
    id: 'rev-1',
    agent_id: null,
    run_id: null,
    agent_name: null,
    kind: 'review',
    verdict: 'request_changes',
    summary: 'Needs work',
    score: 61,
    created_at: '2026-11-20T10:00:00Z',
    findings: [],
    ...over,
  };
}

export const AGENTS: AgentInfo[] = [
  { id: AGENT_SEC, name: 'Security Reviewer', model: 'm1', enabled: true },
  { id: AGENT_GEN, name: 'General Reviewer', model: 'm2', enabled: false },
];

export function run(over: Partial<RunInfo> = {}): RunInfo {
  return {
    run_id: RUN_ID,
    agent_id: AGENT_SEC,
    agent_name: 'Security Reviewer',
    status: 'done',
    error: null,
    duration_ms: 4000,
    cost_usd: 0.01,
    ...over,
  };
}

export interface FakeApi extends ApiPort {
  /** Names of every call made, in order, e.g. "listRepos", "listRuns:pr-1". */
  calls: string[];
}

export function fakeApi(over: Partial<ApiPort> = {}): FakeApi {
  const calls: string[] = [];
  const rec = <A extends unknown[], R>(name: string, fn: (...a: A) => Promise<R>) =>
    (...a: A): Promise<R> => {
      calls.push(name);
      return fn(...a);
    };
  const base: ApiPort = {
    listRepos: rec('listRepos', async (): Promise<RepoRef[]> => [{ id: REPO_ID, full_name: 'acme/payments-api' }]),
    pullByNumber: rec(
      'pullByNumber',
      async (_r: string, number: number): Promise<PullRef> => ({ id: PR_ID, number, title: 'T' }),
    ),
    listAgents: rec('listAgents', async () => AGENTS),
    startReview: rec(
      'startReview',
      async (_p: string, agentId: string): Promise<StartedRun[]> => [
        { run_id: RUN_ID, agent_id: agentId, agent_name: 'Security Reviewer' },
      ],
    ),
    listRuns: rec('listRuns', async () => [run()]),
    activeRuns: rec('activeRuns', async (): Promise<ActiveRun[]> => []),
    listReviews: rec('listReviews', async () => [review({ run_id: RUN_ID, agent_id: AGENT_SEC })]),
    listConventions: rec(
      'listConventions',
      async (): Promise<ConventionList> => ({ conventions: [], last_scan_at: null }),
    ),
    getBlast: rec(
      'getBlast',
      async (): Promise<BlastRecord> => ({
        changed_symbols: [],
        downstream: [],
        summary: '0 changed symbols, no downstream callers found.',
        degraded: false,
        reason: null,
        indexed_sha: null,
        stats: { symbols: 0, callers: 0, endpoints: 0, crons: 0 },
        other_endpoints: [],
      }),
    ),
  };
  // Overrides still get recorded.
  const api: Record<string, unknown> = {};
  for (const key of Object.keys(base) as (keyof ApiPort)[]) {
    const impl = (over[key] ?? base[key]) as (...a: unknown[]) => Promise<unknown>;
    api[key] = over[key]
      ? (...a: unknown[]) => {
          calls.push(key);
          return impl(...a);
        }
      : impl;
  }
  return Object.assign(api as unknown as ApiPort, { calls });
}

/** Fake clock: `sleep` advances `now` instead of waiting. */
export function fakeClock(start = 0): { now: () => number; sleep: ToolDeps['sleep']; sleeps: number[] } {
  let t = start;
  const sleeps: number[] = [];
  return {
    now: () => t,
    sleeps,
    sleep: async (ms, signal) => {
      if (signal?.aborted) throw new Error('aborted');
      sleeps.push(ms);
      t += ms;
    },
  };
}

export function deps(api: ApiPort, settings = { waitMs: 9000, pollMs: 3000 }): ToolDeps & { sleeps: number[] } {
  const clock = fakeClock();
  return { api, settings, sleep: clock.sleep, now: clock.now, sleeps: clock.sleeps };
}
