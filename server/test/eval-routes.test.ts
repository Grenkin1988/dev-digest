import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { AuthProvider } from '@devdigest/shared';
import {
  EvalAgentDashboard,
  EvalCaseDraft,
  EvalCaseDto,
  EvalCaseListResponse,
  EvalOverview,
  EvalRunAllResponse,
  EvalRunStartResponse,
  EvalSuiteRunDetail,
  EvalSuiteRunListResponse,
} from '@devdigest/shared';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { MAX_CASES_PER_RUN } from '../src/modules/eval/constants.js';
import { AGENT_ID, FINDING_ID, HOST_ID, OTHER_WS, SKILL_ID, WS, caseBody, makeAgent, makeEnv, mustFind, type EvalEnv } from './helpers/eval-fakes.js';

/**
 * Hermetic route tests: `ContainerOverrides.evalService` is a real service over the
 * in-memory store; auth is DB-free. Routing, response serialization and the global error
 * handler are the real ones.
 */
const config = loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv);
const authFor = (ws: string): AuthProvider => ({
  async currentUser() {
    return { id: 'u-test', email: 'test@example.com', name: 'Test' };
  },
  async currentWorkspace() {
    return { id: ws, name: 'test' };
  },
});
const UNKNOWN = '12345678-1234-4234-8234-123456789012';

let env: EvalEnv;
let app: FastifyInstance;

beforeEach(async () => {
  env = makeEnv();
  app = await buildApp({ config, overrides: { auth: authFor(WS), evalService: env.service } });
});
afterEach(async () => {
  await app.close();
});

const post = (url: string, payload?: unknown) => app.inject({ method: 'POST', url, ...(payload !== undefined ? { payload: payload as object } : {}) });

describe('case routes', () => {
  it('POST /agents/:id/eval-cases creates a case (201) that satisfies the contract', async () => {
    const res = await post(`/agents/${AGENT_ID}/eval-cases`, caseBody());
    // 201 with the stored case; the response is serialized through EvalCaseDto.
    expect(res.statusCode).toBe(201);
    expect(EvalCaseDto.parse(res.json())).toMatchObject({ name: 'hardcoded key', owner_id: AGENT_ID });
  });

  it('answers 400 (not 422) with field errors for an unknown field and for an unwinnable item (AC-7)', async () => {
    const extra = await post(`/agents/${AGENT_ID}/eval-cases`, { ...caseBody(), extra: true });
    // The body schema is loose at the route so the service owns the 400.
    expect(extra.statusCode).toBe(400);
    const bad = await post(`/agents/${AGENT_ID}/eval-cases`, caseBody({ expected_output: [mustFind('nope.ts', 1)] }));
    expect(bad.statusCode).toBe(400);
    expect(bad.json().error.details.fields.expected_output[0]).toMatchObject({ index: 0 });
  });

  it('a duplicate name is 409 with error.details { field: "name" } (AC-10)', async () => {
    await post(`/agents/${AGENT_ID}/eval-cases`, caseBody());
    const res = await post(`/agents/${AGENT_ID}/eval-cases`, caseBody());
    expect(res.statusCode).toBe(409);
    expect(res.json().error).toMatchObject({ code: 'conflict', details: { field: 'name' } });
  });

  it('lists, reads, edits and deletes a case', async () => {
    const created = (await post(`/agents/${AGENT_ID}/eval-cases`, caseBody())).json() as { id: string };
    const list = await app.inject({ method: 'GET', url: `/agents/${AGENT_ID}/eval-cases` });
    // The list carries last_result (null before any run).
    expect(EvalCaseListResponse.parse(list.json())).toMatchObject([{ id: created.id, last_result: null }]);
    expect((await app.inject({ method: 'GET', url: `/eval-cases/${created.id}` })).statusCode).toBe(200);
    const put = await app.inject({ method: 'PUT', url: `/eval-cases/${created.id}`, payload: caseBody({ notes: 'n' }) });
    expect(put.json().notes).toBe('n');
    const del = await app.inject({ method: 'DELETE', url: `/eval-cases/${created.id}` });
    expect(del.statusCode).toBe(200);
    expect((await app.inject({ method: 'GET', url: `/eval-cases/${created.id}` })).statusCode).toBe(404);
  });

  it('an unknown agent or case is 404 and a non-uuid id is 422', async () => {
    expect((await post(`/agents/${UNKNOWN}/eval-cases`, caseBody())).statusCode).toBe(404);
    expect((await app.inject({ method: 'GET', url: `/eval-cases/${UNKNOWN}` })).statusCode).toBe(404);
    // Params are validated by the route schema, which answers 422.
    expect((await app.inject({ method: 'GET', url: '/eval-cases/not-a-uuid' })).statusCode).toBe(422);
  });

  it('a case of another workspace is 404 for every verb', async () => {
    const created = (await post(`/agents/${AGENT_ID}/eval-cases`, caseBody())).json() as { id: string };
    const other = await buildApp({ config, overrides: { auth: authFor(OTHER_WS), evalService: env.service } });
    // Workspace ownership is checked on every id.
    expect((await other.inject({ method: 'GET', url: `/eval-cases/${created.id}` })).statusCode).toBe(404);
    expect((await other.inject({ method: 'PUT', url: `/eval-cases/${created.id}`, payload: caseBody() })).statusCode).toBe(404);
    expect((await other.inject({ method: 'DELETE', url: `/eval-cases/${created.id}` })).statusCode).toBe(404);
    expect((await other.inject({ method: 'GET', url: `/agents/${AGENT_ID}/eval-cases` })).statusCode).toBe(404);
    await other.close();
  });
});

describe('draft route', () => {
  it('GET /findings/:id/eval-case-draft returns a draft; an unknown finding is 404', async () => {
    env.finding.current = {
      workspaceId: WS,
      finding: { id: FINDING_ID, file: 'src/auth.ts', startLine: 2, endLine: 2, severity: 'CRITICAL', category: 'security', title: 'Key', state: 'accepted' },
      agentId: AGENT_ID,
      pull: { title: 'T', body: null },
      files: [{ path: 'src/auth.ts', patch: '@@ -1,3 +1,4 @@\n a\n+b\n c\n d\n' }],
    };
    const res = await app.inject({ method: 'GET', url: `/findings/${FINDING_ID}/eval-case-draft` });
    // A pre-filled case; nothing is stored.
    expect(res.statusCode).toBe(200);
    expect(EvalCaseDraft.parse(res.json())).toMatchObject({ owner_agent_id: AGENT_ID, diff_notice: null });
    expect(env.store.cases.size).toBe(0);
    expect((await app.inject({ method: 'GET', url: `/findings/${UNKNOWN}/eval-case-draft` })).statusCode).toBe(404);
  });
});

describe('run routes', () => {
  it('POST /agents/:id/eval-runs answers 202 { run_id, status: "queued" } (AC-14)', async () => {
    await post(`/agents/${AGENT_ID}/eval-cases`, caseBody());
    const res = await post(`/agents/${AGENT_ID}/eval-runs`, {});
    expect(res.statusCode).toBe(202);
    expect(EvalRunStartResponse.parse(res.json()).status).toBe('queued');
  });

  it('accepts a start with no body at all', async () => {
    await post(`/agents/${AGENT_ID}/eval-cases`, caseBody());
    // The client may omit the body; that still starts a full run.
    expect((await post(`/agents/${AGENT_ID}/eval-runs`)).statusCode).toBe(202);
  });

  it('answers 400 for a body field, an unknown case_id, no cases, and more than the limit (AC-21, AC-23)', async () => {
    const noCases = await post(`/agents/${AGENT_ID}/eval-runs`, {});
    expect(noCases.statusCode).toBe(400);
    expect(noCases.json().error.message).toBe('No eval cases');
    await post(`/agents/${AGENT_ID}/eval-cases`, caseBody());
    expect((await post(`/agents/${AGENT_ID}/eval-runs`, { case_id: UNKNOWN })).statusCode).toBe(400);
    for (let i = 0; i < MAX_CASES_PER_RUN; i++) await post(`/agents/${AGENT_ID}/eval-cases`, caseBody({ name: `c${i}` }));
    const tooMany = await post(`/agents/${AGENT_ID}/eval-runs`, {});
    expect(tooMany.statusCode).toBe(400);
    expect(tooMany.json().error.message).toContain(String(MAX_CASES_PER_RUN));
  });

  it('a second start answers 409 with error.details.active_run_id (AC-22)', async () => {
    await post(`/agents/${AGENT_ID}/eval-cases`, caseBody());
    const first = (await post(`/agents/${AGENT_ID}/eval-runs`, {})).json() as { run_id: string };
    const second = await post(`/agents/${AGENT_ID}/eval-runs`, {});
    expect(second.statusCode).toBe(409);
    expect(second.json().error.details).toEqual({ active_run_id: first.run_id });
  });

  it('lists runs and reads one with its case results after execution', async () => {
    await post(`/agents/${AGENT_ID}/eval-cases`, caseBody());
    const { run_id } = (await post(`/agents/${AGENT_ID}/eval-runs`, {})).json() as { run_id: string };
    await env.drain();
    const list = await app.inject({ method: 'GET', url: `/agents/${AGENT_ID}/eval-runs` });
    expect(EvalSuiteRunListResponse.parse(list.json())).toMatchObject([{ id: run_id, status: 'done' }]);
    const detail = await app.inject({ method: 'GET', url: `/eval-runs/${run_id}` });
    // The detail has the snapshot prompt and the per-case results.
    expect(EvalSuiteRunDetail.parse(detail.json())).toMatchObject({ system_prompt: 'You are the baseline reviewer.', case_results: [{ status: 'passed' }] });
  });

  it('a run of another workspace or an unknown run is 404', async () => {
    await post(`/agents/${AGENT_ID}/eval-cases`, caseBody());
    const { run_id } = (await post(`/agents/${AGENT_ID}/eval-runs`, {})).json() as { run_id: string };
    const other = await buildApp({ config, overrides: { auth: authFor(OTHER_WS), evalService: env.service } });
    expect((await other.inject({ method: 'GET', url: `/eval-runs/${run_id}` })).statusCode).toBe(404);
    expect((await other.inject({ method: 'POST', url: `/agents/${AGENT_ID}/eval-runs`, payload: {} })).statusCode).toBe(404);
    await other.close();
    expect((await app.inject({ method: 'GET', url: `/eval-runs/${UNKNOWN}` })).statusCode).toBe(404);
  });
});

describe('single-case run (AC-55)', () => {
  it('POST /agents/:id/eval-runs with case_id answers 202 and runs that case only', async () => {
    const created = (await post(`/agents/${AGENT_ID}/eval-cases`, caseBody())).json() as { id: string };
    await post(`/agents/${AGENT_ID}/eval-cases`, caseBody({ name: 'other' }));
    const res = await post(`/agents/${AGENT_ID}/eval-runs`, { case_id: created.id });
    // The case id is accepted by the body schema and selects one case.
    expect(res.statusCode).toBe(202);
    expect(env.store.runs.get(res.json().run_id)).toMatchObject({ scope: 'single_case', progressTotal: 1 });
  });

  it('answers 400 for a non-uuid case_id, an unknown case and an unknown field', async () => {
    await post(`/agents/${AGENT_ID}/eval-cases`, caseBody());
    // All of them are the service's 400 (a body-schema failure at the route would be 422).
    expect((await post(`/agents/${AGENT_ID}/eval-runs`, { case_id: 'nope' })).statusCode).toBe(400);
    expect((await post(`/agents/${AGENT_ID}/eval-runs`, { case_id: UNKNOWN })).statusCode).toBe(400);
    expect((await post(`/agents/${AGENT_ID}/eval-runs`, { extra: 1 })).statusCode).toBe(400);
  });
});

describe('overview and run-all routes (AC-43, AC-44)', () => {
  it('GET /eval/overview returns cards and recent runs that satisfy the contract', async () => {
    await post(`/agents/${AGENT_ID}/eval-cases`, caseBody());
    env.store.addRun({ ownerKind: 'agent', ownerId: AGENT_ID, recall: 0.5 });
    const res = await app.inject({ method: 'GET', url: '/eval/overview' });
    expect(res.statusCode).toBe(200);
    // One card with the latest counted metrics, and the run in the recent list.
    expect(EvalOverview.parse(res.json())).toMatchObject({
      cards: [{ agent_id: AGENT_ID, recall: 0.5 }],
      recent_runs: [{ agent_name: 'Security Reviewer', host_agent_id: null }],
    });
  });

  it('POST /eval/run-all answers 202 with the started runs and the skipped agents', async () => {
    env.moreAgents.current = [makeAgent({ id: HOST_ID, name: 'Empty' })];
    await post(`/agents/${AGENT_ID}/eval-cases`, caseBody());
    const res = await post('/eval/run-all');
    // The agent with a case starts; the one without cases is skipped with its reason.
    expect(res.statusCode).toBe(202);
    const body = EvalRunAllResponse.parse(res.json());
    expect(body.started).toHaveLength(1);
    expect(body.skipped).toEqual([{ agent_id: HOST_ID, agent_name: 'Empty', reason: 'no_cases' }]);
  });
});

describe('dashboard route (AC-45, AC-66)', () => {
  it('GET /agents/:id/eval-dashboard returns the dashboard and defaults days to 30', async () => {
    const res = await app.inject({ method: 'GET', url: `/agents/${AGENT_ID}/eval-dashboard` });
    // No runs yet: an empty dashboard for the default range.
    expect(res.statusCode).toBe(200);
    expect(EvalAgentDashboard.parse(res.json())).toMatchObject({ agent_id: AGENT_ID, days: 30, latest: null, trend: [] });
  });

  it.each(['0', '366', '7.5', 'abc'])('days=%s is 400 (not 422)', async (days) => {
    const res = await app.inject({ method: 'GET', url: `/agents/${AGENT_ID}/eval-dashboard?days=${days}` });
    // A bad range is the service's 400 with a field error.
    expect(res.statusCode).toBe(400);
    expect(res.json().error.details.fields.days).toBeDefined();
  });

  it('an unknown agent, or one of another workspace, is 404', async () => {
    const other = await buildApp({ config, overrides: { auth: authFor(OTHER_WS), evalService: env.service } });
    // Workspace ownership is checked.
    expect((await app.inject({ method: 'GET', url: `/agents/${UNKNOWN}/eval-dashboard` })).statusCode).toBe(404);
    expect((await other.inject({ method: 'GET', url: `/agents/${AGENT_ID}/eval-dashboard` })).statusCode).toBe(404);
    await other.close();
  });
});

describe('skill eval routes (AC-58, AC-59)', () => {
  const skillPost = (url: string, payload?: unknown) => post(`/skills/${SKILL_ID}${url}`, payload);

  it('creates (201) and lists a skill case', async () => {
    const created = await skillPost('/eval-cases', caseBody());
    // The skill owner uses the same case rules.
    expect(created.statusCode).toBe(201);
    expect(EvalCaseDto.parse(created.json())).toMatchObject({ owner_kind: 'skill', owner_id: SKILL_ID });
    const list = await app.inject({ method: 'GET', url: `/skills/${SKILL_ID}/eval-cases` });
    expect(EvalCaseListResponse.parse(list.json())).toHaveLength(1);
  });

  it('starts a run on a host (202) and lists the skill history', async () => {
    await skillPost('/eval-cases', caseBody());
    const res = await skillPost('/eval-runs', { host_agent_id: AGENT_ID });
    expect(res.statusCode).toBe(202);
    const list = await app.inject({ method: 'GET', url: `/skills/${SKILL_ID}/eval-runs` });
    // The run is the skill's, hosted by the agent.
    expect(EvalSuiteRunListResponse.parse(list.json())).toMatchObject([
      { id: res.json().run_id, owner_kind: 'skill', owner_id: SKILL_ID, host_agent_id: AGENT_ID },
    ]);
  });

  it('answers 400 without a host and for an unknown field', async () => {
    await skillPost('/eval-cases', caseBody());
    const noHost = await skillPost('/eval-runs', {});
    // The host is required, and the failure is reported on its field.
    expect(noHost.statusCode).toBe(400);
    expect(noHost.json().error.details.fields.host_agent_id).toBeDefined();
    expect((await skillPost('/eval-runs', { host_agent_id: AGENT_ID, x: 1 })).statusCode).toBe(400);
  });

  it('answers 404 for an unknown skill or host and for a skill of another workspace', async () => {
    await skillPost('/eval-cases', caseBody());
    const other = await buildApp({ config, overrides: { auth: authFor(OTHER_WS), evalService: env.service } });
    // Skill, host and workspace are each checked.
    expect((await skillPost('/eval-runs', { host_agent_id: UNKNOWN })).statusCode).toBe(404);
    expect((await post(`/skills/${UNKNOWN}/eval-runs`, { host_agent_id: AGENT_ID })).statusCode).toBe(404);
    expect((await post(`/skills/${UNKNOWN}/eval-cases`, caseBody())).statusCode).toBe(404);
    expect((await other.inject({ method: 'GET', url: `/skills/${SKILL_ID}/eval-cases` })).statusCode).toBe(404);
    expect((await other.inject({ method: 'POST', url: `/skills/${SKILL_ID}/eval-runs`, payload: { host_agent_id: AGENT_ID } })).statusCode).toBe(404);
    await other.close();
  });

  it('a second start answers 409 with error.details.active_run_id', async () => {
    await skillPost('/eval-cases', caseBody());
    const first = (await skillPost('/eval-runs', { host_agent_id: AGENT_ID })).json() as { run_id: string };
    const second = await skillPost('/eval-runs', { host_agent_id: AGENT_ID });
    // One active run per skill.
    expect(second.statusCode).toBe(409);
    expect(second.json().error.details).toEqual({ active_run_id: first.run_id });
  });
});
