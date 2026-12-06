import { describe, it, expect, afterEach, beforeEach } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { AgentProjectContext, IndexStatus, ProjectDocList, SkillProjectContext } from '@devdigest/shared';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { ProjectContextService } from '../src/modules/project-context/service.js';
import { AGENT_ID, REPO_ID, SKILL_ID, makeHarness, type Harness } from './helpers/project-context-fakes.js';
import { fakeAuth } from './fake-auth.js';

/**
 * Hermetic: a real ProjectContextService over in-memory deps (workspace `w-test` from
 * fakeAuth), so routing, the Zod serializer and the error handler are real.
 */
const config = loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv);
const OTHER = '99999999-9999-4999-8999-999999999999';

let app: FastifyInstance;
let h: Harness;

async function build(opts: Parameters<typeof makeHarness>[0] = {}) {
  h = makeHarness(
    opts ?? {},
    { maxDocBytes: 100 },
  );
  app = await buildApp({
    config,
    overrides: { auth: fakeAuth, projectContextService: new ProjectContextService(h.deps) },
  });
}

const FILES = { 'docs/a.md': '# A', 'specs/b.md': '# B', 'docs/big.md': 'x'.repeat(200) };

beforeEach(async () => {
  await build({ files: FILES });
});
afterEach(async () => {
  await app.close();
});

describe('project-context routes', () => {
  it('GET /repos/:id/context lists docs, filters with q and validates the response contract (AC-4, AC-62)', async () => {
    const res = await app.inject({ method: 'GET', url: `/repos/${REPO_ID}/context` });
    expect(res.statusCode).toBe(200);
    const body = ProjectDocList.parse(res.json());
    expect(body.state === 'available' && body.docs.map((d) => d.path)).toEqual(['docs/a.md', 'docs/big.md', 'specs/b.md']);

    const q = await app.inject({ method: 'GET', url: `/repos/${REPO_ID}/context?q=spec` });
    const filtered = ProjectDocList.parse(q.json());
    expect(filtered.state === 'available' && filtered.docs.map((d) => d.path)).toEqual(['specs/b.md']);

    const tooLong = await app.inject({ method: 'GET', url: `/repos/${REPO_ID}/context?q=${'a'.repeat(201)}` });
    expect(tooLong.statusCode).toBe(422);
  });

  it('answers 200 not_available when the repo is not cloned (AC-7)', async () => {
    await app.close();
    await build({ files: FILES, refs: [] });
    const res = await app.inject({ method: 'GET', url: `/repos/${REPO_ID}/context` });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ state: 'not_available' });
  });

  it('preview: 200, 400 not a doc, 404 gone, 413 too large (AC-11)', async () => {
    const get = (path: string) =>
      app.inject({ method: 'GET', url: `/repos/${REPO_ID}/context/doc?path=${encodeURIComponent(path)}` });
    const ok = await get('docs/a.md');
    expect(ok.statusCode).toBe(200);
    expect(ok.json()).toEqual({ path: 'docs/a.md', content: '# A' });
    expect((await get('../../etc/passwd')).statusCode).toBe(400);
    expect((await get('src/a.ts')).statusCode).toBe(400);
    expect((await get('docs/gone.md')).statusCode).toBe(404);
    expect((await get('docs/big.md')).statusCode).toBe(413);
  });

  it('PUT agent context saves in order and GET reads it back (AC-18)', async () => {
    const put = await app.inject({
      method: 'PUT',
      url: `/agents/${AGENT_ID}/repos/${REPO_ID}/context`,
      payload: { paths: ['specs/b.md', 'docs/a.md'] },
    });
    expect(put.statusCode).toBe(200);
    const got = AgentProjectContext.parse(
      (await app.inject({ method: 'GET', url: `/agents/${AGENT_ID}/repos/${REPO_ID}/context` })).json(),
    );
    expect(got.attached.map((a) => a.path)).toEqual(['specs/b.md', 'docs/a.md']);
  });

  it('PUT skill context: same rules, own list (AC-27)', async () => {
    const put = await app.inject({
      method: 'PUT',
      url: `/skills/${SKILL_ID}/repos/${REPO_ID}/context`,
      payload: { paths: ['docs/a.md'] },
    });
    expect(put.statusCode).toBe(200);
    const got = SkillProjectContext.parse(
      (await app.inject({ method: 'GET', url: `/skills/${SKILL_ID}/repos/${REPO_ID}/context` })).json(),
    );
    expect(got.attached.map((a) => a.path)).toEqual(['docs/a.md']);
  });

  it('PUT answers 400 with the offending paths, and saves nothing (AC-13, AC-59)', async () => {
    for (const base of [`/agents/${AGENT_ID}`, `/skills/${SKILL_ID}`]) {
      const res = await app.inject({
        method: 'PUT',
        url: `${base}/repos/${REPO_ID}/context`,
        payload: { paths: ['docs/a.md', 'docs/a.md', 'docs/nope.md', 'docs/big.md'] },
      });
      expect(res.statusCode).toBe(400);
      expect(res.json().error.details.paths).toEqual(['docs/nope.md', 'docs/a.md', 'docs/big.md']);
    }
    const over = await app.inject({
      method: 'PUT',
      url: `/agents/${AGENT_ID}/repos/${REPO_ID}/context`,
      payload: { paths: Array.from({ length: 51 }, (_, i) => `docs/f${i}.md`) },
    });
    expect(over.statusCode).toBe(400);
    expect(h.repo.calls.replaceAgentDocs).toBe(0);
    expect(h.repo.calls.replaceSkillDocs).toBe(0);
  });

  it('POST reindex answers 202 with the running status; GET index reflects it (AC-41, AC-46)', async () => {
    expect(IndexStatus.parse((await app.inject({ method: 'GET', url: `/repos/${REPO_ID}/context/index` })).json()).status).toBe(
      'never',
    );
    const res = await app.inject({ method: 'POST', url: `/repos/${REPO_ID}/context/reindex` });
    expect(res.statusCode).toBe(202);
    expect(res.json().status).toBe('running');
    const again = await app.inject({ method: 'POST', url: `/repos/${REPO_ID}/context/reindex` });
    expect(again.json().status).toBe('running');
    expect(h.jobs.enqueued).toHaveLength(1);
  });

  it('answers 404 on every route for a repo, agent or skill outside the workspace (AC-8)', async () => {
    const reqs: { method: 'GET' | 'PUT' | 'POST'; url: string; payload?: unknown }[] = [
      { method: 'GET', url: `/repos/${OTHER}/context` },
      { method: 'GET', url: `/repos/${OTHER}/context/doc?path=docs/a.md` },
      { method: 'GET', url: `/repos/${OTHER}/context/index` },
      { method: 'POST', url: `/repos/${OTHER}/context/reindex` },
      { method: 'GET', url: `/agents/${AGENT_ID}/repos/${OTHER}/context` },
      { method: 'PUT', url: `/agents/${AGENT_ID}/repos/${OTHER}/context`, payload: { paths: [] } },
      { method: 'GET', url: `/skills/${SKILL_ID}/repos/${OTHER}/context` },
      { method: 'PUT', url: `/skills/${SKILL_ID}/repos/${OTHER}/context`, payload: { paths: [] } },
      // a foreign agent / skill on a real repo
      { method: 'GET', url: `/agents/${OTHER}/repos/${REPO_ID}/context` },
      { method: 'PUT', url: `/agents/${OTHER}/repos/${REPO_ID}/context`, payload: { paths: [] } },
      { method: 'GET', url: `/skills/${OTHER}/repos/${REPO_ID}/context` },
      { method: 'PUT', url: `/skills/${OTHER}/repos/${REPO_ID}/context`, payload: { paths: [] } },
    ];
    for (const r of reqs) {
      const res = await app.inject(r);
      expect(res.statusCode, `${r.method} ${r.url}`).toBe(404);
    }
    expect(h.repo.calls.replaceAgentDocs + h.repo.calls.replaceSkillDocs).toBe(0);
  });
});
