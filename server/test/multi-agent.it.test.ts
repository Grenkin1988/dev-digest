import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { and, eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import type { Review, StructuredRequest, StructuredResult } from '@devdigest/shared';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { waitForPrRuns } from './helpers/runs.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import { MockLLMProvider, MockEmbedder, MockGitClient } from '../src/adapters/mocks.js';
import { ReviewRepository } from '../src/modules/reviews/repository.js';
import * as t from '../src/db/schema.js';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

const config = () => loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv);

const DIFF = `diff --git a/src/config.ts b/src/config.ts
--- a/src/config.ts
+++ b/src/config.ts
@@ -10,3 +10,4 @@
   port: 3000,
+  stripeKey: "sk_live_xxx",
   redisUrl: x,`;

/** One grounded finding (src/config.ts:11, CRITICAL); every agent that runs gets it. */
const REVIEW_FIXTURE: Review = {
  verdict: 'request_changes',
  summary: 'Hardcoded Stripe secret introduced.',
  score: 42,
  findings: [
    {
      id: 'f-valid',
      severity: 'CRITICAL',
      category: 'security',
      title: 'Hardcoded Stripe secret key',
      file: 'src/config.ts',
      start_line: 11,
      end_line: 11,
      rationale: 'A live Stripe key is committed in source.',
      suggestion: 'Move the key to an environment variable.',
      confidence: 0.95,
      kind: 'finding',
    },
  ],
};

const REVIEW_SCHEMAS = new Set(['Review', 'ScopedReview']);

/** Holds every review call at a barrier until `expected` of them are in flight. */
class BarrierLLM extends MockLLMProvider {
  inFlight = 0;
  peak = 0;
  private started = 0;
  private release!: () => void;
  private readonly gate = new Promise<void>((resolve) => {
    this.release = resolve;
  });
  constructor(private readonly expected: number) {
    super('openai', { structured: REVIEW_FIXTURE });
  }
  override async completeStructured<T>(req: StructuredRequest<T>): Promise<StructuredResult<T>> {
    if (REVIEW_SCHEMAS.has(req.schemaName)) {
      this.started += 1;
      this.inFlight += 1;
      this.peak = Math.max(this.peak, this.inFlight);
      if (this.started >= this.expected) this.release();
      // A sequential executor never reaches `expected`; the timeout keeps that failure bounded.
      await Promise.race([this.gate, new Promise((r) => setTimeout(r, 4000))]);
      this.inFlight -= 1;
    }
    return super.completeStructured(req);
  }
}

/** Fails every review call of one model, answers the rest normally. */
class SelectiveLLM extends MockLLMProvider {
  constructor(private readonly badModel: string) {
    super('openai', { structured: REVIEW_FIXTURE });
  }
  override async completeStructured<T>(req: StructuredRequest<T>): Promise<StructuredResult<T>> {
    if (REVIEW_SCHEMAS.has(req.schemaName) && req.model === this.badModel) {
      throw new Error('provider exploded');
    }
    return super.completeStructured(req);
  }
}

let seq = 0;
async function setupPr(db: PgFixture['handle']['db'], workspaceId: string) {
  const name = `multi-${seq++}`;
  const [repo] = await db
    .insert(t.repos)
    .values({ workspaceId, owner: 'acme', name, fullName: `acme/${name}` })
    .returning();
  const [pr] = await db
    .insert(t.pullRequests)
    .values({
      workspaceId,
      repoId: repo!.id,
      number: 482,
      title: 'Add rate limiting',
      author: 'marisa.koch',
      branch: 'feat/rl',
      base: 'main',
      headSha: 'a1b2c3d4',
      additions: 1,
      deletions: 0,
      filesCount: 1,
      status: 'needs_review',
      body: 'Add rate limiting.',
    })
    .returning();
  await db.insert(t.prFiles).values({
    prId: pr!.id,
    path: 'src/config.ts',
    additions: 1,
    deletions: 0,
    patch: '@@ -10,3 +10,4 @@\n   port: 3000,\n+  stripeKey: "sk_live_xxx",\n   redisUrl: x,',
  });
  return pr!;
}

d('SPEC-05 multi-agent review (Testcontainers pg)', () => {
  let pg: PgFixture;
  let workspaceId: string;

  beforeAll(async () => {
    pg = await startPg();
    await seed(pg.handle.db);
    const [ws] = await pg.handle.db.select().from(t.workspaces);
    workspaceId = ws!.id;
  });
  afterAll(async () => {
    await pg?.stop();
  });

  function appWith(llm: MockLLMProvider = new MockLLMProvider('openai', { structured: REVIEW_FIXTURE })) {
    return buildApp({
      config: config(),
      db: pg.handle.db,
      overrides: {
        embedder: new MockEmbedder(),
        git: new MockGitClient({ diff: DIFF }),
        // Seeded agents (`{all}`) run on openrouter, so every provider must resolve to the
        // mock; a missing key falls through to the real network adapter (slow, flaky).
        llm: { openai: llm, anthropic: llm, openrouter: llm },
      },
    });
  }

  async function newAgent(app: FastifyInstance, name: string, model = 'gpt-4.1') {
    const res = await app.inject({
      method: 'POST',
      url: '/agents',
      payload: { name, provider: 'openai', model, system_prompt: 's' },
    });
    return res.json() as { id: string; name: string };
  }

  const launch = (app: FastifyInstance, prId: string, payload: unknown) =>
    app.inject({ method: 'POST', url: `/pulls/${prId}/review`, payload: payload as object });

  const counts = async (prId: string) => ({
    multi: (await pg.handle.db.select().from(t.multiAgentRuns).where(eq(t.multiAgentRuns.prId, prId))).length,
    runs: (await pg.handle.db.select().from(t.agentRuns).where(eq(t.agentRuns.prId, prId))).length,
  });

  it('agentIds: de-duplicates, creates one multi-run and links every run by batch_id (AC-15)', async () => {
    const app = await appWith();
    const pr = await setupPr(pg.handle.db, workspaceId);
    const a = await newAgent(app, 'Zeta reviewer');
    const b = await newAgent(app, 'alpha reviewer');

    const res = await launch(app, pr.id, { agentIds: [a.id, a.id, b.id] });

    // Duplicates collapse: 2 runs, in the requested order, and the multi-run id is returned.
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.runs.map((r: { agent_id: string }) => r.agent_id)).toEqual([a.id, b.id]);
    expect(typeof body.multi_agent_run_id).toBe('string');

    await waitForPrRuns(pg.handle.db, pr.id, { expected: 2 });
    const multi = await pg.handle.db.select().from(t.multiAgentRuns).where(eq(t.multiAgentRuns.prId, pr.id));
    // Exactly one multi_agent_runs row, in this workspace, with the returned id.
    expect(multi).toHaveLength(1);
    expect(multi[0]!.id).toBe(body.multi_agent_run_id);
    expect(multi[0]!.workspaceId).toBe(workspaceId);
    const runs = await pg.handle.db.select().from(t.agentRuns).where(eq(t.agentRuns.prId, pr.id));
    // Every run's batch_id is the multi-run id, and they are local runs.
    expect(runs.map((r) => r.batchId)).toEqual([body.multi_agent_run_id, body.multi_agent_run_id]);
    expect(runs.every((r) => r.source === 'local')).toBe(true);
    await app.close();
  });

  it('GET /multi-agent-runs/:id returns sorted columns, totals and groups (AC-23, AC-25, AC-43)', async () => {
    const app = await appWith();
    const pr = await setupPr(pg.handle.db, workspaceId);
    const a = await newAgent(app, 'Zeta reader');
    const b = await newAgent(app, 'alpha reader');
    const { multi_agent_run_id: id } = (await launch(app, pr.id, { agentIds: [a.id, b.id] })).json();
    await waitForPrRuns(pg.handle.db, pr.id, { expected: 2 });

    const res = await app.inject({ method: 'GET', url: `/multi-agent-runs/${id}` });

    expect(res.statusCode).toBe(200);
    const run = res.json();
    // Header: PR, count and totals known once nothing runs.
    expect(run).toMatchObject({ id, pr_id: pr.id, pr_number: 482, agent_count: 2 });
    expect(typeof run.total_duration_ms).toBe('number');
    expect(run.total_cost_usd).toBeGreaterThan(0);
    // Columns by agent name, case-insensitive: "alpha" before "Zeta".
    expect(run.columns.map((c: { agent_name: string }) => c.agent_name)).toEqual([
      'alpha reader',
      'Zeta reader',
    ]);
    expect(run.columns.every((c: { status: string }) => c.status === 'done')).toBe(true);
    // Each finding carries its run and agent.
    const colA = run.columns.find((c: { agent_id: string }) => c.agent_id === a.id);
    expect(colA.findings).toHaveLength(1);
    expect(colA.findings[0]).toMatchObject({ run_id: colA.run_id, agent_id: a.id, severity: 'CRITICAL' });
    // One group on src/config.ts:11 with a CRITICAL verdict for both agents: no conflict.
    expect(run.groups).toHaveLength(1);
    expect(run.groups[0]).toMatchObject({ file: 'src/config.ts', start_line: 11, end_line: 11, is_conflict: false });
    expect(run.groups[0].verdicts.map((v: { verdict: string }) => v.verdict)).toEqual(['CRITICAL', 'CRITICAL']);
    await app.close();
  });

  it('a foreign or unknown agent id gives 404 and creates nothing (AC-16, AC-46)', async () => {
    const app = await appWith();
    const pr = await setupPr(pg.handle.db, workspaceId);
    const mine = await newAgent(app, 'Mine');
    const [otherWs] = await pg.handle.db.insert(t.workspaces).values({ name: 'other' }).returning();
    const [foreign] = await pg.handle.db
      .insert(t.agents)
      .values({ workspaceId: otherWs!.id, name: 'Foreign', provider: 'openai', model: 'gpt-4.1', systemPrompt: 's' })
      .returning();

    const foreignRes = await launch(app, pr.id, { agentIds: [mine.id, foreign!.id] });
    const unknownRes = await launch(app, pr.id, { agentIds: [mine.id, '00000000-0000-4000-8000-000000000000'] });

    // Either bad id rejects the whole request, and no row is written.
    expect(foreignRes.statusCode).toBe(404);
    expect(unknownRes.statusCode).toBe(404);
    expect(await counts(pr.id)).toEqual({ multi: 0, runs: 0 });
    await app.close();
  });

  it.each([
    ['an empty array', { agentIds: [] }],
    ['a string', { agentIds: 'x' }],
    ['a non-string item', { agentIds: [1] }],
    ['agentIds with agentId', { agentIds: ['a'], agentId: 'b' }],
    ['agentIds with all', { agentIds: ['a'], all: true }],
  ])('%s gives 400 and starts nothing (AC-17)', async (_label, payload) => {
    const app = await appWith();
    const pr = await setupPr(pg.handle.db, workspaceId);

    const res = await launch(app, pr.id, payload);

    // The loose route body lets the service answer 400, not the schema's 422.
    expect(res.statusCode).toBe(400);
    expect(await counts(pr.id)).toEqual({ multi: 0, runs: 0 });
    await app.close();
  });

  it('legacy {agentId} and {all} keep their response and create no multi-run (AC-18)', async () => {
    const app = await appWith();
    const pr = await setupPr(pg.handle.db, workspaceId);
    const agent = await newAgent(app, 'Legacy');

    const single = await launch(app, pr.id, { agentId: agent.id });
    const all = await launch(app, pr.id, { all: true });

    // Same fields as before: runs and reviews, no multi_agent_run_id.
    expect(single.statusCode).toBe(200);
    expect(Object.keys(single.json()).sort()).toEqual(['pr_id', 'reviews', 'runs']);
    expect(all.statusCode).toBe(200);
    expect(all.json().multi_agent_run_id).toBeUndefined();
    await waitForPrRuns(pg.handle.db, pr.id, { expected: 1 + all.json().runs.length });
    expect((await counts(pr.id)).multi).toBe(0);
    await app.close();
  });

  it('starts every agent of a request concurrently (AC-19)', async () => {
    const llm = new BarrierLLM(2);
    const app = await appWith(llm);
    const pr = await setupPr(pg.handle.db, workspaceId);
    const a = await newAgent(app, 'Par A');
    const b = await newAgent(app, 'Par B');

    await launch(app, pr.id, { agentIds: [a.id, b.id] });
    await waitForPrRuns(pg.handle.db, pr.id, { expected: 2 });

    // Both review calls were in flight at once before either finished.
    expect(llm.peak).toBe(2);
    await app.close();
  });

  it('one failing agent leaves the others done (AC-19, AC-40)', async () => {
    const app = await appWith(new SelectiveLLM('bad-model'));
    const pr = await setupPr(pg.handle.db, workspaceId);
    const good = await newAgent(app, 'Good agent');
    const bad = await newAgent(app, 'Bad agent', 'bad-model');
    const { multi_agent_run_id: id } = (await launch(app, pr.id, { agentIds: [good.id, bad.id] })).json();
    await waitForPrRuns(pg.handle.db, pr.id, { expected: 2 });

    const run = (await app.inject({ method: 'GET', url: `/multi-agent-runs/${id}` })).json();

    // The healthy agent is done with its finding; the other one is failed with a reason.
    const byId = (agentId: string) => run.columns.find((c: { agent_id: string }) => c.agent_id === agentId);
    expect(byId(good.id).status).toBe('done');
    expect(byId(bad.id)).toMatchObject({ status: 'failed' });
    expect(byId(bad.id).error).toContain('provider exploded');
    // The failed agent "did not run"; that alone is not a conflict.
    const verdicts = run.groups[0].verdicts as { agent_id: string; verdict: string }[];
    expect(verdicts.find((v) => v.agent_id === bad.id)?.verdict).toBe('did_not_run');
    expect(run.groups[0].is_conflict).toBe(false);
    await app.close();
  });

  it('a diff-load failure fails every run with the same reason (AC-20)', async () => {
    const app = await appWith();
    const pr = await setupPr(pg.handle.db, workspaceId);
    const a = await newAgent(app, 'Diff A');
    const b = await newAgent(app, 'Diff B');
    // The mock git has a diff, so force the loader itself to fail: git.diff + pr_files both unavailable.
    const gitDiff = vi
      .spyOn(MockGitClient.prototype, 'diff')
      .mockRejectedValue(new Error('no clone'));
    const prFiles = vi
      .spyOn(ReviewRepository.prototype, 'getPrFiles')
      .mockRejectedValue(new Error('pr_files unreadable'));
    try {
      const { multi_agent_run_id: id } = (await launch(app, pr.id, { agentIds: [a.id, b.id] })).json();
      await waitForPrRuns(pg.handle.db, pr.id, { expected: 2 });

      const run = (await app.inject({ method: 'GET', url: `/multi-agent-runs/${id}` })).json();

      // Both columns failed, with one shared reason, and there are no findings or groups.
      expect(run.columns.map((c: { status: string }) => c.status)).toEqual(['failed', 'failed']);
      const reasons = new Set(run.columns.map((c: { error: string }) => c.error));
      expect(reasons.size).toBe(1);
      expect([...reasons][0]).toContain('Failed to load PR diff');
      expect(run.groups).toEqual([]);
    } finally {
      gitDiff.mockRestore();
      prFiles.mockRestore();
      await app.close();
    }
  });

  it('two launches on one PR make two separate multi-runs (AC-21)', async () => {
    const app = await appWith();
    const pr = await setupPr(pg.handle.db, workspaceId);
    const a = await newAgent(app, 'Twice A');
    const b = await newAgent(app, 'Twice B');

    const [r1, r2] = await Promise.all([
      launch(app, pr.id, { agentIds: [a.id, b.id] }),
      launch(app, pr.id, { agentIds: [a.id, b.id] }),
    ]);
    await waitForPrRuns(pg.handle.db, pr.id, { expected: 4 });

    const id1 = r1.json().multi_agent_run_id;
    const id2 = r2.json().multi_agent_run_id;
    // Distinct ids; each multi-run lists only its own two runs.
    expect(id1).not.toBe(id2);
    for (const [id, res] of [[id1, r1], [id2, r2]] as const) {
      const run = (await app.inject({ method: 'GET', url: `/multi-agent-runs/${id}` })).json();
      expect(run.columns.map((c: { run_id: string }) => c.run_id).sort()).toEqual(
        res.json().runs.map((r: { run_id: string }) => r.run_id).sort(),
      );
    }
    await app.close();
  });

  it("GET /pulls/:id/multi-agent-runs lists the PR's multi-runs newest first, scoped to the workspace", async () => {
    const app = await appWith();
    const pr = await setupPr(pg.handle.db, workspaceId);
    const a = await newAgent(app, 'Latest A');
    const b = await newAgent(app, 'Latest B');
    const first = (await launch(app, pr.id, { agentIds: [a.id, b.id] })).json().multi_agent_run_id;
    const second = (await launch(app, pr.id, { agentIds: [a.id] })).json().multi_agent_run_id;
    // A legacy launch on the same PR is not a multi-run and must not appear.
    await launch(app, pr.id, { agentId: a.id });
    await waitForPrRuns(pg.handle.db, pr.id, { expected: 4 });

    const res = await app.inject({ method: 'GET', url: `/pulls/${pr.id}/multi-agent-runs` });

    // Expected: the two multi-runs, the later launch first, each with its own agent count.
    expect(res.statusCode).toBe(200);
    expect(res.json().map((r: { id: string; agent_count: number }) => [r.id, r.agent_count])).toEqual([
      [second, 1],
      [first, 2],
    ]);

    // Expected: another workspace's PR reads as an empty list, never its multi-runs.
    const [otherWs] = await pg.handle.db.insert(t.workspaces).values({ name: 'other-latest' }).returning();
    const foreignPr = await setupPr(pg.handle.db, otherWs!.id);
    await pg.handle.db.insert(t.multiAgentRuns).values({ workspaceId: otherWs!.id, prId: foreignPr.id });
    const foreign = await app.inject({ method: 'GET', url: `/pulls/${foreignPr.id}/multi-agent-runs` });
    expect(foreign.json()).toEqual([]);
    await app.close();
  });

  it('a run left running by a restart reads as failed after the reaper (AC-27)', async () => {
    const app = await appWith();
    const pr = await setupPr(pg.handle.db, workspaceId);
    const a = await newAgent(app, 'Reaped');
    const [multi] = await pg.handle.db
      .insert(t.multiAgentRuns)
      .values({ workspaceId, prId: pr.id })
      .returning();
    await pg.handle.db.insert(t.agentRuns).values({
      workspaceId,
      agentId: a.id,
      prId: pr.id,
      batchId: multi!.id,
      status: 'running',
      source: 'local',
    });
    const before = (await app.inject({ method: 'GET', url: `/multi-agent-runs/${multi!.id}` })).json();
    // While running: pending, and the duration total stays unknown.
    expect(before.columns[0].status).toBe('running');
    expect(before.total_duration_ms).toBeNull();

    await app.container.reviewService.reapStaleRuns();
    const after = (await app.inject({ method: 'GET', url: `/multi-agent-runs/${multi!.id}` })).json();

    // The boot reaper marked it failed, and the read follows the DB.
    expect(after.columns[0].status).toBe('failed');
    await app.close();
  });

  it('a deleted agent leaves a column with null agent id and name (AC-26)', async () => {
    const app = await appWith();
    const pr = await setupPr(pg.handle.db, workspaceId);
    const a = await newAgent(app, 'Doomed');
    const keep = await newAgent(app, 'Survivor');
    const { multi_agent_run_id: id } = (await launch(app, pr.id, { agentIds: [a.id, keep.id] })).json();
    await waitForPrRuns(pg.handle.db, pr.id, { expected: 2 });

    await app.inject({ method: 'DELETE', url: `/agents/${a.id}` });
    const run = (await app.inject({ method: 'GET', url: `/multi-agent-runs/${id}` })).json();

    // The run stays; the agent fields are null and the column sorts after named ones.
    expect(run.columns).toHaveLength(2);
    expect(run.columns[0].agent_name).toBe('Survivor');
    expect(run.columns[1]).toMatchObject({ agent_id: null, agent_name: null });
    await app.close();
  });

  it('a dismissed finding leaves the groups but stays in its column (AC-33)', async () => {
    const app = await appWith();
    const pr = await setupPr(pg.handle.db, workspaceId);
    const a = await newAgent(app, 'Dismiss A');
    const { multi_agent_run_id: id } = (await launch(app, pr.id, { agentIds: [a.id] })).json();
    await waitForPrRuns(pg.handle.db, pr.id, { expected: 1 });
    const before = (await app.inject({ method: 'GET', url: `/multi-agent-runs/${id}` })).json();
    const findingId = before.columns[0].findings[0].id;
    expect(before.groups).toHaveLength(1);

    await app.inject({ method: 'POST', url: `/findings/${findingId}/dismiss` });
    const after = (await app.inject({ method: 'GET', url: `/multi-agent-runs/${id}` })).json();

    // Groups are recomputed on every read, so the dismissed finding no longer forms one.
    expect(after.groups).toEqual([]);
    expect(after.columns[0].findings[0].dismissed_at).not.toBeNull();
    await app.close();
  });

  it('answers 404 for an unknown id and for another workspace\'s multi-run (AC-24, AC-46)', async () => {
    const app = await appWith();
    const [otherWs] = await pg.handle.db.insert(t.workspaces).values({ name: 'other-2' }).returning();
    const pr = await setupPr(pg.handle.db, otherWs!.id);
    const [foreignMulti] = await pg.handle.db
      .insert(t.multiAgentRuns)
      .values({ workspaceId: otherWs!.id, prId: pr.id })
      .returning();

    const foreign = await app.inject({ method: 'GET', url: `/multi-agent-runs/${foreignMulti!.id}` });
    const unknown = await app.inject({ method: 'GET', url: '/multi-agent-runs/00000000-0000-4000-8000-000000000000' });

    // Foreign and unknown look the same: 404.
    expect(foreign.statusCode).toBe(404);
    expect(unknown.statusCode).toBe(404);
    await app.close();
  });

  it('estimates average the newest 5 local done runs, skip CI runs, and use null without data (AC-22)', async () => {
    const app = await appWith();
    const pr = await setupPr(pg.handle.db, workspaceId);
    const withRuns = await newAgent(app, 'Estimated');
    const noRuns = await newAgent(app, 'Never ran');
    const ciOnly = await newAgent(app, 'CI only');
    const day = (n: number) => new Date(Date.UTC(2026, 0, n));
    const run = (agentId: string, n: number, over: Partial<typeof t.agentRuns.$inferInsert> = {}) => ({
      workspaceId,
      agentId,
      prId: pr.id,
      status: 'done',
      source: 'local' as const,
      ranAt: day(n),
      durationMs: n * 1000,
      costUsd: n,
      ...over,
    });
    await pg.handle.db.insert(t.agentRuns).values([
      // Six local runs: the oldest (1) must be ignored -> average of 2..6.
      ...[1, 2, 3, 4, 5, 6].map((n) => run(withRuns.id, n)),
      // A newer CI run and a failed run never count.
      run(withRuns.id, 20, { source: 'ci', durationMs: 999_000, costUsd: 999 }),
      run(withRuns.id, 21, { status: 'failed', durationMs: 999_000, costUsd: 999 }),
      run(ciOnly.id, 7, { source: 'ci' }),
    ]);

    const res = await app.inject({ method: 'GET', url: '/agents/estimates' });

    expect(res.statusCode).toBe(200);
    const byAgent = new Map((res.json() as { agent_id: string }[]).map((e) => [e.agent_id, e]));
    // Average of runs 2..6: 4000 ms and 4 USD, sample of 5.
    expect(byAgent.get(withRuns.id)).toEqual({
      agent_id: withRuns.id,
      avg_duration_ms: 4000,
      avg_cost_usd: 4,
      sample_size: 5,
    });
    // No qualifying run (none at all, or only CI): null, never 0.
    for (const id of [noRuns.id, ciOnly.id]) {
      expect(byAgent.get(id)).toEqual({ agent_id: id, avg_duration_ms: null, avg_cost_usd: null, sample_size: 0 });
    }
    await app.close();
  });

  it('keeps the legacy usage maths: a multi-run is just another batch (regression)', async () => {
    const app = await appWith();
    const pr = await setupPr(pg.handle.db, workspaceId);
    const a = await newAgent(app, 'Usage A');
    const b = await newAgent(app, 'Usage B');
    const { multi_agent_run_id: id } = (await launch(app, pr.id, { agentIds: [a.id, b.id] })).json();
    await waitForPrRuns(pg.handle.db, pr.id, { expected: 2 });

    const detail = (await app.inject({ method: 'GET', url: `/pulls/${pr.id}` })).json();
    const batch = await pg.handle.db
      .select()
      .from(t.agentRuns)
      .where(and(eq(t.agentRuns.prId, pr.id), eq(t.agentRuns.batchId, id)));
    const sum = batch.reduce((s, r) => s + (r.costUsd ?? 0), 0);

    // The PR's latest round is the multi-run's batch: the sum of both runs.
    expect(detail.latest_round_cost_usd).toBeCloseTo(sum);
    await app.close();
  });
});
