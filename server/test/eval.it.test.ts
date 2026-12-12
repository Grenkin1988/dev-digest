import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { eq, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { LocalNoAuthProvider } from '../src/adapters/auth/local.js';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import * as t from '../src/db/schema.js';
import { SEED_EVAL_AGENT, SEED_EVAL_CASES } from '../src/db/seed-evals.js';
import { MockGitClient, MockGitHubClient, MockLLMProvider } from '../src/adapters/mocks.js';
import { caseBody, mustFind, reviewFixture } from './helpers/eval-fakes.js';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

if (!hasDocker) {
  // eslint-disable-next-line no-console
  console.warn('[eval] Docker not available — skipping integration tests.');
}

/**
 * AC-41: migration 0015 applied to a real Postgres, the seed fixture, and the case and run
 * routes end to end with a fake LLM, including the database-backed halves of AC-4, AC-9,
 * AC-16, AC-22, AC-24 and AC-62.
 */
d('eval pipeline (database)', () => {
  let pg: PgFixture;
  let app: FastifyInstance;
  let workspaceId: string;
  let llm: MockLLMProvider;
  let general: string; // an agent with no seeded cases: General Reviewer

  beforeAll(async () => {
    pg = await startPg();
    ({ workspaceId } = await seed(pg.handle.db));
    llm = new MockLLMProvider('openai', { structured: reviewFixture() });
    const config = loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv);
    // Explicit: the seeded system user and default workspace (a fake user id breaks created_by FKs).
    const auth = new LocalNoAuthProvider(pg.handle.db);
    app = await buildApp({
      config,
      db: pg.handle.db,
      overrides: { auth, git: new MockGitClient(), github: new MockGitHubClient(), llm: { openrouter: llm } },
    });
    const [agent] = await pg.handle.db.select().from(t.agents).where(eq(t.agents.name, 'General Reviewer'));
    general = agent!.id;
  });
  afterAll(async () => {
    await app?.close();
    await pg?.stop();
  });

  const db = () => pg.handle.db;
  const datasetVersion = async (agentId: string) =>
    (await db().select().from(t.evalDatasets).where(eq(t.evalDatasets.ownerId, agentId)))[0]?.version ?? 0;
  const createCase = (agentId: string, over: Record<string, unknown> = {}) =>
    app.inject({ method: 'POST', url: `/agents/${agentId}/eval-cases`, payload: caseBody(over) });
  async function waitForRun(runId: string) {
    for (let i = 0; i < 200; i++) {
      const res = await app.inject({ method: 'GET', url: `/eval-runs/${runId}` });
      const run = res.json() as { status: string };
      if (run.status !== 'queued' && run.status !== 'running') return res.json();
      await new Promise((r) => setTimeout(r, 50));
    }
    throw new Error(`run ${runId} did not finish`);
  }

  it('the seed gives the Security Reviewer versions 1-2, curated cases and two done runs, and re-seeding changes nothing (AC-34, AC-64)', async () => {
    const [agent] = await db().select().from(t.agents).where(eq(t.agents.name, SEED_EVAL_AGENT));
    const snapshot = async () => ({
      versions: (await db().select().from(t.agentVersions).where(eq(t.agentVersions.agentId, agent!.id))).map((v) => v.version).sort(),
      cases: (await db().select().from(t.evalCases).where(eq(t.evalCases.ownerId, agent!.id))).length,
      runs: (await db().select().from(t.evalSuiteRuns).where(eq(t.evalSuiteRuns.ownerId, agent!.id))).map((r) => [r.agentVersion, r.status]),
    });
    const first = await snapshot();
    // Version 1 is the older baseline, version 2 the current prompt; both runs completed.
    expect(first.versions).toEqual([1, 2]);
    expect(first.cases).toBe(SEED_EVAL_CASES.length);
    expect(first.runs.sort()).toEqual([[1, 'done'], [2, 'done']]);
    expect((await db().select().from(t.agents).where(eq(t.agents.id, agent!.id)))[0]?.version).toBe(2);
    await seed(db());
    // A second seed adds no versions, cases or runs.
    expect(await snapshot()).toEqual(first);
    const list = await app.inject({ method: 'GET', url: `/agents/${agent!.id}/eval-cases` });
    expect(list.json()).toHaveLength(SEED_EVAL_CASES.length);
  });

  it('create, edit and delete bump the dataset version in the same transaction; a duplicate name is 409 (AC-4, AC-8, AC-9, AC-10)', async () => {
    const created = await createCase(general);
    expect(created.statusCode).toBe(201);
    expect(await datasetVersion(general)).toBe(1);
    // The real unique index (not a pre-check) turns a duplicate into 409 { field: 'name' }.
    const dup = await createCase(general);
    expect(dup.statusCode).toBe(409);
    expect(dup.json().error.details).toEqual({ field: 'name' });
    expect(await datasetVersion(general)).toBe(1);
    const id = created.json().id as string;
    await app.inject({ method: 'PUT', url: `/eval-cases/${id}`, payload: caseBody({ notes: 'edited' }) });
    expect(await datasetVersion(general)).toBe(2);
    await app.inject({ method: 'DELETE', url: `/eval-cases/${id}` });
    expect(await datasetVersion(general)).toBe(3);
  });

  it('a started run uses its snapshot: editing and deleting cases mid-run changes nothing, results survive the delete (AC-9, AC-14, AC-16)', async () => {
    const keep = (await createCase(general, { name: 'snap keep' })).json().id as string;
    const gone = (await createCase(general, { name: 'snap gone', expected_output: [mustFind('src/auth.ts', 5)] })).json().id as string;
    // Hold the first model call open so the run is in flight while the cases are changed.
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const original = llm.completeStructured.bind(llm);
    const spy = vi.spyOn(llm, 'completeStructured').mockImplementation(async (req) => {
      await gate;
      return original(req);
    });
    const start = await app.inject({ method: 'POST', url: `/agents/${general}/eval-runs`, payload: {} });
    expect(start.statusCode).toBe(202);
    const runId = start.json().run_id as string;
    await app.inject({ method: 'PUT', url: `/eval-cases/${keep}`, payload: caseBody({ name: 'snap renamed', expected_output: [] }) });
    await app.inject({ method: 'DELETE', url: `/eval-cases/${gone}` });
    release();
    const run = await waitForRun(runId);
    spy.mockRestore();

    // Results carry the case names and expectations as they were at start; the deleted case's result stays.
    expect(run.status).toBe('done');
    expect(run.case_results.map((r: { case_name: string; status: string }) => [r.case_name, r.status])).toEqual([['snap keep', 'passed'], ['snap gone', 'failed']]);
    expect(run.case_results[1].case_id).toBe(gone);
    const list = await app.inject({ method: 'GET', url: `/agents/${general}/eval-cases` });
    expect(list.json().map((c: { name: string }) => c.name)).toEqual(['snap renamed']);
  });

  it('two concurrent starts give exactly one 202 and one 409 with the active run id (AC-22)', async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const original = llm.completeStructured.bind(llm);
    const spy = vi.spyOn(llm, 'completeStructured').mockImplementation(async (req) => {
      await gate;
      return original(req);
    });
    const [a, b] = await Promise.all([
      app.inject({ method: 'POST', url: `/agents/${general}/eval-runs`, payload: {} }),
      app.inject({ method: 'POST', url: `/agents/${general}/eval-runs`, payload: {} }),
    ]);
    const statuses = [a.statusCode, b.statusCode].sort();
    // The partial unique index decides the winner, whatever the interleaving.
    expect(statuses).toEqual([202, 409]);
    const winner = [a, b].find((r) => r.statusCode === 202)!.json().run_id as string;
    const loser = [a, b].find((r) => r.statusCode === 409)!;
    expect(loser.json().error.details).toEqual({ active_run_id: winner });
    release();
    await waitForRun(winner);
    spy.mockRestore();
  });

  it('a run active for over 30 minutes is persisted as failed "interrupted" when the runs are read (AC-24)', async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const original = llm.completeStructured.bind(llm);
    const spy = vi.spyOn(llm, 'completeStructured').mockImplementation(async (req) => {
      await gate;
      return original(req);
    });
    const runId = (await app.inject({ method: 'POST', url: `/agents/${general}/eval-runs`, payload: {} })).json().run_id as string;
    await db().execute(sql`UPDATE eval_suite_runs SET created_at = now() - interval '31 minutes' WHERE id = ${runId}`);
    const runs = await app.inject({ method: 'GET', url: `/agents/${general}/eval-runs` });
    // The read itself persists the failure; the executor's next write is then rejected.
    expect(runs.json().find((r: { id: string }) => r.id === runId)).toMatchObject({ status: 'failed', error: 'interrupted' });
    release();
    await new Promise((r) => setTimeout(r, 200));
    spy.mockRestore();
    const [row] = await db().select().from(t.evalSuiteRuns).where(eq(t.evalSuiteRuns.id, runId));
    expect(row).toMatchObject({ status: 'failed', error: 'interrupted', scored: 0 });
    const results = await db().select().from(t.evalCaseResults).where(eq(t.evalCaseResults.runId, runId));
    expect(results).toHaveLength(0);
  });

  it('deleting an agent removes its cases, runs, results and dataset version (AC-62)', async () => {
    const created = await app.inject({
      method: 'POST',
      url: '/agents',
      payload: { name: 'Doomed', provider: 'openrouter', model: 'm', system_prompt: 'p' },
    });
    const id = created.json().id as string;
    await createCase(id);
    const runId = (await app.inject({ method: 'POST', url: `/agents/${id}/eval-runs`, payload: {} })).json().run_id as string;
    await waitForRun(runId);
    expect((await app.inject({ method: 'DELETE', url: `/agents/${id}` })).statusCode).toBeLessThan(300);
    // Nothing keyed by the agent remains, results included (cascade from the run).
    expect(await db().select().from(t.evalCases).where(eq(t.evalCases.ownerId, id))).toHaveLength(0);
    expect(await db().select().from(t.evalSuiteRuns).where(eq(t.evalSuiteRuns.ownerId, id))).toHaveLength(0);
    expect(await db().select().from(t.evalCaseResults).where(eq(t.evalCaseResults.runId, runId))).toHaveLength(0);
    expect(await db().select().from(t.evalDatasets).where(eq(t.evalDatasets.ownerId, id))).toHaveLength(0);
    expect(workspaceId).toBeTruthy();
  });
});
