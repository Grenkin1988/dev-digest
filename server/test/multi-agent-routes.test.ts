import { describe, it, expect, afterEach, beforeEach } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { AgentEstimate, MultiAgentRun } from '@devdigest/shared';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { MultiAgentService } from '../src/modules/multi-agent/service.js';
import type { BatchRun, MultiAgentStore, RunFinding } from '../src/modules/multi-agent/deps.js';
import type { FindingRow } from '../src/db/rows.js';
import { fakeAuth } from './fake-auth.js';

/**
 * Hermetic: a real MultiAgentService over an in-memory store, injected through
 * ContainerOverrides, so routing, the zod serializer and the error handler are real.
 */
const config = loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv);
const MULTI_ID = '11111111-1111-4111-8111-111111111111';
const RUN_ID = '22222222-2222-4222-8222-222222222222';
const AGENT_ID = '33333333-3333-4333-8333-333333333333';

/** A stored finding whose free-text severity/category are outside the contract enums. */
const ODD_FINDING = {
  id: 'f1',
  reviewId: 'r1',
  file: 'src/a.ts',
  startLine: 3,
  endLine: 4,
  severity: 'BLOCKER',
  category: 'compliance',
  title: 'Odd',
  rationale: 'why',
  suggestion: null,
  confidence: 0.5,
  kind: 'finding',
  trifectaComponents: null,
  acceptedAt: null,
  dismissedAt: null,
} as FindingRow;

const run: BatchRun = {
  runId: RUN_ID,
  agentId: AGENT_ID,
  agentName: 'Odd agent',
  status: 'done',
  error: null,
  durationMs: 1200,
  model: 'm',
  tokensIn: null,
  tokensOut: null,
  costUsd: 0.01,
};

const store: MultiAgentStore = {
  async estimateRuns() {
    return [{ agentId: AGENT_ID, runs: [] }];
  },
  async getMultiRun(ws, id) {
    return ws === 'w-test' && id === MULTI_ID
      ? { id, prId: 'pr-1', prNumber: 7, ranAt: new Date('2026-01-01T00:00:00Z') }
      : undefined;
  },
  async runsForBatch() {
    return [run];
  },
  async findingsForRuns(): Promise<RunFinding[]> {
    return [{ runId: RUN_ID, row: ODD_FINDING }];
  },
  async latestForPr(ws, prId, limit) {
    latestCalls.push({ ws, prId, limit });
    return ws === 'w-test' && prId === PR_ID
      ? [{ id: MULTI_ID, ranAt: new Date('2026-01-02T03:04:05Z'), agentCount: 3 }]
      : [];
  },
};
const PR_ID = '44444444-4444-4444-8444-444444444444';
const latestCalls: { ws: string; prId: string; limit: number }[] = [];

let app: FastifyInstance;
beforeEach(async () => {
  app = await buildApp({
    config,
    overrides: {
      auth: fakeAuth,
      multiAgentService: new MultiAgentService({ repo: store, runCost: (r) => r.costUsd }),
    },
  });
});
afterEach(async () => {
  await app.close();
});

describe('GET /multi-agent-runs/:id', () => {
  it('serialises a finding with an odd severity and category without a 500 (Q6)', async () => {
    const res = await app.inject({ method: 'GET', url: `/multi-agent-runs/${MULTI_ID}` });

    // The response schema types those two columns as plain strings.
    expect(res.statusCode).toBe(200);
    const body = MultiAgentRun.parse(res.json());
    expect(body.columns[0]!.findings[0]).toMatchObject({ severity: 'BLOCKER', category: 'compliance', run_id: RUN_ID });
    // An unknown severity never forms a group.
    expect(body.groups).toEqual([]);
  });

  it('maps a missing or foreign multi-run to 404 (AC-24)', async () => {
    const res = await app.inject({ method: 'GET', url: '/multi-agent-runs/99999999-9999-4999-8999-999999999999' });

    // The service throws NotFoundError and the error handler turns it into 404.
    expect(res.statusCode).toBe(404);
  });

  it('answers 422 for a non-uuid id (route schema)', async () => {
    const res = await app.inject({ method: 'GET', url: '/multi-agent-runs/not-a-uuid' });

    // Params are validated at the edge like every other `/:id` route.
    expect(res.statusCode).toBe(422);
  });
});

describe('GET /pulls/:id/multi-agent-runs', () => {
  it("lists the PR's multi-runs as link targets, asking the store for the newest 5", async () => {
    latestCalls.length = 0;
    const res = await app.inject({ method: 'GET', url: `/pulls/${PR_ID}/multi-agent-runs` });

    // Expected: 200 with the id, the ISO launch time and the agent count of each multi-run.
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual([{ id: MULTI_ID, ran_at: '2026-01-02T03:04:05.000Z', agent_count: 3 }]);
    // Expected: scoped to the caller's workspace and capped at 5.
    expect(latestCalls).toEqual([{ ws: 'w-test', prId: PR_ID, limit: 5 }]);
  });

  it('answers an empty list for a PR with no multi-run', async () => {
    const res = await app.inject({ method: 'GET', url: '/pulls/55555555-5555-4555-8555-555555555555/multi-agent-runs' });

    // Expected: 200 and [], so PR Detail simply shows no link.
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual([]);
  });
});

describe('GET /agents/estimates', () => {
  it('returns one entry per agent with nulls when unknown, on a path that coexists with /agents/:id', async () => {
    const res = await app.inject({ method: 'GET', url: '/agents/estimates' });

    // Static route wins over `/agents/:id`; null (never 0) for an agent with no run.
    expect(res.statusCode).toBe(200);
    const list = (res.json() as unknown[]).map((e) => AgentEstimate.parse(e));
    expect(list).toEqual([{ agent_id: AGENT_ID, avg_duration_ms: null, avg_cost_usd: null, sample_size: 0 }]);
  });
});
