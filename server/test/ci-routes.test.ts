import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { AuthProvider } from '@devdigest/shared';
import { CiExport, CiInstallation, CiRefreshResult, CiRun } from '@devdigest/shared';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { AGENT2_ID, AGENT_ID, NOW, WS, makeAgent, makeCiEnv, type CiEnv } from './helpers/ci-fakes.js';

/**
 * Hermetic route tests: `ContainerOverrides.ciService` is the real service over in-memory
 * deps; auth is DB-free. Routing, response serialization and the error handler are the real ones.
 */
const config = loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv);
const auth: AuthProvider = {
  async currentUser() {
    return { id: 'u-test', email: 'test@example.com', name: 'Test' };
  },
  async currentWorkspace() {
    return { id: WS, name: 'test' };
  },
};

let env: CiEnv;
let app: FastifyInstance;

beforeEach(async () => {
  env = makeCiEnv();
  app = await buildApp({ config, overrides: { auth, ciService: env.service } });
});
afterEach(async () => {
  await app.close();
});

const exportCi = (id: string, payload: unknown) =>
  app.inject({ method: 'POST', url: `/agents/${id}/export-ci`, payload: payload as object });

describe('POST /agents/:id/export-ci', () => {
  it('returns the file set for action "files" in the CiExport shape', async () => {
    const res = await exportCi(AGENT_ID, { action: 'files' });
    expect(res.statusCode).toBe(200);
    const body = CiExport.parse(res.json());
    expect(body.installation).toBeNull();
    expect(body.files.at(-1)?.path).toBe('.github/workflows/devdigest-review.yml');
  });

  it('opens the install PR and returns the installation', async () => {
    const res = await exportCi(AGENT_ID, { action: 'open_pr', repo: 'acme/widgets' });
    expect(res.statusCode).toBe(200);
    const body = CiExport.parse(res.json());
    expect(body.installation).toMatchObject({ repo: 'acme/widgets', status: 'pr_open', exported_version: 2 });
    expect(body.pr_url).toBe('https://github.com/mock/mock/pull/1');
  });

  it('is 404 for an unknown agent', async () => {
    const res = await exportCi(AGENT2_ID, { action: 'files' });
    expect(res.statusCode).toBe(404);
  });

  it('maps a repository held by another agent to 409 with its stable code', async () => {
    env.agents.set(AGENT2_ID, makeAgent({ id: AGENT2_ID, name: 'Other' }));
    await env.store.upsertInstallation({ workspaceId: WS, agentId: AGENT2_ID, repo: 'acme/widgets', exportedVersion: 1, prUrl: null });
    const res = await exportCi(AGENT_ID, { action: 'open_pr', repo: 'acme/widgets' });
    expect(res.statusCode).toBe(409);
    expect(res.json()).toMatchObject({ error: { code: 'ci_repo_conflict' } });
  });

  it('maps an invalid workflow to 400 with its code, and a missing runner to 503', async () => {
    const bad = await exportCi(AGENT_ID, { action: 'files', workflow: 'a: [' });
    expect(bad.statusCode).toBe(400);
    expect(bad.json()).toMatchObject({ error: { code: 'ci_invalid_workflow' } });

    const noRunner = makeCiEnv({ bundle: null });
    const app2 = await buildApp({ config, overrides: { auth, ciService: noRunner.service } });
    const res = await app2.inject({ method: 'POST', url: `/agents/${AGENT_ID}/export-ci`, payload: { action: 'files' } });
    await app2.close();
    expect(res.statusCode).toBe(503);
    expect(res.json()).toMatchObject({ error: { code: 'ci_runner_missing' } });
  });

  it('answers a bad body with 400, not the zod 422', async () => {
    const res = await exportCi(AGENT_ID, { action: 'files', repo: 'no spaces allowed' });
    expect(res.statusCode).toBe(400);
  });
});

describe('GET /agents/:id/ci-installations', () => {
  it('lists the installations in the contract shape', async () => {
    await exportCi(AGENT_ID, { action: 'open_pr', repo: 'acme/widgets' });
    const res = await app.inject({ method: 'GET', url: `/agents/${AGENT_ID}/ci-installations` });
    expect(res.statusCode).toBe(200);
    const list = (res.json() as unknown[]).map((r) => CiInstallation.parse(r));
    expect(list).toHaveLength(1);
  });

  it('is 404 for an unknown agent', async () => {
    const res = await app.inject({ method: 'GET', url: `/agents/${AGENT2_ID}/ci-installations` });
    expect(res.statusCode).toBe(404);
  });
});

describe('GET /ci/runs', () => {
  it('lists ingested runs newest first in the CiRun shape', async () => {
    await env.store.insertCiRuns([1, 2].map((n) => ({
      workspaceId: WS,
      agentId: AGENT_ID,
      repo: 'acme/widgets',
      prNumber: n,
      githubRunId: n,
      runUrl: `https://github.com/acme/widgets/actions/runs/${n}`,
      verdict: 'comment' as const,
      findingsCount: n,
      costUsd: null,
      durationMs: 2500,
      ranAt: new Date(NOW.getTime() + n * 1000),
      status: 'done' as const,
      source: 'ci' as const,
      prId: null,
    })));
    const res = await app.inject({ method: 'GET', url: '/ci/runs' });
    expect(res.statusCode).toBe(200);
    const list = (res.json() as unknown[]).map((r) => CiRun.parse(r));
    expect(list.map((r) => r.pr_number)).toEqual([2, 1]);
    expect(list[0]).toMatchObject({ agent: 'Reviewer', cost_usd: null, duration_s: 2.5, github_url: 'https://github.com/acme/widgets/actions/runs/2' });
  });

  it('is 400 for a malformed agent_id and 404 for an unknown agent', async () => {
    expect((await app.inject({ method: 'GET', url: '/ci/runs?agent_id=x' })).statusCode).toBe(400);
    expect((await app.inject({ method: 'GET', url: `/ci/runs?agent_id=${AGENT2_ID}` })).statusCode).toBe(404);
  });

  it('accepts a known agent_id', async () => {
    const res = await app.inject({ method: 'GET', url: `/ci/runs?agent_id=${AGENT_ID}` });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual([]);
  });
});

describe('POST /ci/runs/refresh', () => {
  it('ingests and reports the new count and the failed repositories', async () => {
    await env.store.upsertInstallation({ workspaceId: WS, agentId: AGENT_ID, repo: 'acme/widgets', exportedVersion: 1, prUrl: null });
    await env.store.upsertInstallation({ workspaceId: WS, agentId: AGENT_ID, repo: 'acme/broken', exportedVersion: 1, prUrl: null });
    env.github.workflowRuns['acme/widgets'] = [{ id: 3, url: 'https://github.com/acme/widgets/actions/runs/3', startedAt: NOW.toISOString(), prNumber: 1 }];
    env.github.artifacts['acme/widgets#3'] = JSON.stringify({ findings_count: 1, cost_usd: 0.5, agent: 'Reviewer' });
    env.github.listRunsErrors['acme/broken'] = new Error('nope');

    const res = await app.inject({ method: 'POST', url: '/ci/runs/refresh' });

    expect(res.statusCode).toBe(200);
    expect(CiRefreshResult.parse(res.json())).toEqual({ new_runs: 1, failed_repos: ['acme/broken'] });
  });
});
