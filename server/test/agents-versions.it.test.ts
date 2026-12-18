import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { eq } from 'drizzle-orm';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import * as t from '../src/db/schema.js';
import { MockGitClient, MockGitHubClient } from '../src/adapters/mocks.js';
import { AgentsService } from '../src/modules/agents/service.js';
import { AgentsRepository } from '../src/modules/agents/repository.js';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

if (!hasDocker) {
  // eslint-disable-next-line no-console
  console.warn('[agents-versions] Docker not available — skipping integration tests.');
}

/**
 * Agent version history — the read path over `agent_versions` snapshots that
 * `POST/PUT /agents` already write. Covers: a fresh agent has v1, a config edit
 * appends v2 (newest-first), single-version fetch, and the 404s (unknown agent,
 * unknown version, cross-workspace).
 */
d('GET /agents/:id/versions', () => {
  let pg: PgFixture;

  beforeAll(async () => {
    pg = await startPg();
    await seed(pg.handle.db);
  });
  afterAll(async () => {
    await pg?.stop();
  });

  function makeApp() {
    const config = loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv);
    return buildApp({
      config,
      db: pg.handle.db,
      overrides: { git: new MockGitClient(), github: new MockGitHubClient() },
    });
  }

  const createBody = {
    name: 'Versioned Agent',
    provider: 'openai' as const,
    model: 'gpt-4o-mini',
    system_prompt: 'Review the diff.',
  };

  it('a new agent has exactly one version (v1) capturing its config', async () => {
    const app = await makeApp();
    const created = await app.inject({ method: 'POST', url: '/agents', payload: createBody });
    expect(created.statusCode).toBe(201);
    const agentId = created.json().id as string;

    const res = await app.inject({ method: 'GET', url: `/agents/${agentId}/versions` });
    expect(res.statusCode).toBe(200);
    const versions = res.json();
    expect(versions).toHaveLength(1);
    expect(versions[0]).toMatchObject({
      agent_id: agentId,
      version: 1,
      config: { provider: 'openai', model: 'gpt-4o-mini', system_prompt: 'Review the diff.' },
    });
    expect(typeof versions[0].created_at).toBe('string');
    await app.close();
  });

  it('a config edit appends a new version; list is newest-first', async () => {
    const app = await makeApp();
    const agentId = (
      await app.inject({ method: 'POST', url: '/agents', payload: createBody })
    ).json().id as string;

    // A config-affecting change (model) bumps the version → snapshot v2.
    const updated = await app.inject({
      method: 'PUT',
      url: `/agents/${agentId}`,
      payload: { model: 'gpt-4o' },
    });
    expect(updated.statusCode).toBe(200);
    expect(updated.json().version).toBe(2);

    const versions = (
      await app.inject({ method: 'GET', url: `/agents/${agentId}/versions` })
    ).json();
    expect(versions.map((v: { version: number }) => v.version)).toEqual([2, 1]);
    expect(versions[0].config.model).toBe('gpt-4o');
    expect(versions[1].config.model).toBe('gpt-4o-mini');
    await app.close();
  });

  it('toggling enabled does NOT create a new version', async () => {
    const app = await makeApp();
    const agentId = (
      await app.inject({ method: 'POST', url: '/agents', payload: createBody })
    ).json().id as string;

    await app.inject({ method: 'PUT', url: `/agents/${agentId}`, payload: { enabled: false } });

    const versions = (
      await app.inject({ method: 'GET', url: `/agents/${agentId}/versions` })
    ).json();
    expect(versions).toHaveLength(1);
    await app.close();
  });

  it('GET /agents/:id/versions/:version returns one snapshot', async () => {
    const app = await makeApp();
    const agentId = (
      await app.inject({ method: 'POST', url: '/agents', payload: createBody })
    ).json().id as string;
    await app.inject({ method: 'PUT', url: `/agents/${agentId}`, payload: { model: 'gpt-4o' } });

    const v1 = await app.inject({ method: 'GET', url: `/agents/${agentId}/versions/1` });
    expect(v1.statusCode).toBe(200);
    expect(v1.json()).toMatchObject({ version: 1, config: { model: 'gpt-4o-mini' } });
    await app.close();
  });

  it('404s for an unknown agent and an unknown version', async () => {
    const app = await makeApp();
    const agentId = (
      await app.inject({ method: 'POST', url: '/agents', payload: createBody })
    ).json().id as string;
    const ghost = '00000000-0000-0000-0000-000000000000';

    expect(
      (await app.inject({ method: 'GET', url: `/agents/${ghost}/versions` })).statusCode,
    ).toBe(404);
    expect(
      (await app.inject({ method: 'GET', url: `/agents/${ghost}/versions/1` })).statusCode,
    ).toBe(404);
    expect(
      (await app.inject({ method: 'GET', url: `/agents/${agentId}/versions/99` })).statusCode,
    ).toBe(404);
    await app.close();
  });

  it('a non-numeric :version is rejected at the edge (422, not 404)', async () => {
    const app = await makeApp();
    const agentId = (
      await app.inject({ method: 'POST', url: '/agents', payload: createBody })
    ).json().id as string;
    const res = await app.inject({ method: 'GET', url: `/agents/${agentId}/versions/abc` });
    expect(res.statusCode).toBe(422);
    await app.close();
  });

  it('versions are workspace-scoped: another tenant cannot read them', async () => {
    const { db } = pg.handle;
    // An agent that lives in a DIFFERENT workspace than the request context.
    const [otherWs] = await db.insert(t.workspaces).values({ name: 'other' }).returning();
    const repo = new AgentsRepository(db);
    const foreign = await repo.insert({
      workspaceId: otherWs!.id,
      name: 'Foreign',
      provider: 'openai',
      model: 'gpt-4o-mini',
      systemPrompt: 'x',
    });

    const service = new AgentsService({ repo: new AgentsRepository(db), llm: async () => { throw new Error('no llm'); }, deleteEvalData: async () => {} });
    const [{ id: defaultWs }] = await db
      .select({ id: t.workspaces.id })
      .from(t.workspaces)
      .where(eq(t.workspaces.name, 'default'));

    // Owner can read; a different workspace is denied (undefined → 404 at route).
    expect(await service.listVersions(otherWs!.id, foreign.id)).toHaveLength(1);
    expect(await service.listVersions(defaultWs!, foreign.id)).toBeUndefined();
    expect(await service.getVersion(defaultWs!, foreign.id, 1)).toBeUndefined();
  });

  // ---- promote (SPEC-04 AC-49, AC-50, AC-65) -----------------------------------

  async function agentWithTwoVersions(app: Awaited<ReturnType<typeof makeApp>>) {
    const agentId = (await app.inject({ method: 'POST', url: '/agents', payload: createBody })).json().id as string;
    // v2 changes the model, the prompt and the strategy.
    await app.inject({
      method: 'PUT',
      url: `/agents/${agentId}`,
      payload: { model: 'gpt-4o', system_prompt: 'Changed prompt.', strategy: 'map-reduce' },
    });
    return agentId;
  }
  const promote = (app: Awaited<ReturnType<typeof makeApp>>, id: string, v: number) =>
    app.inject({ method: 'POST', url: `/agents/${id}/versions/${v}/promote` });

  it('promoting v1 creates version current+1 with v1 config, keeping name, description and skill links', async () => {
    const app = await makeApp();
    const agentId = await agentWithTwoVersions(app);
    const [skill] = await pg.handle.db.select({ id: t.skills.id }).from(t.skills).limit(1);
    await app.inject({ method: 'POST', url: `/agents/${agentId}/skills`, payload: { skill_ids: [skill!.id] } });
    await app.inject({ method: 'PUT', url: `/agents/${agentId}`, payload: { description: 'Kept description' } });
    const before = (await app.inject({ method: 'GET', url: `/agents/${agentId}` })).json();

    const res = await promote(app, agentId, 1);
    // The 7 config fields come from v1; the result is the agent at its new current version.
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({
      id: agentId,
      version: before.version + 1,
      model: 'gpt-4o-mini',
      system_prompt: 'Review the diff.',
      name: 'Versioned Agent',
      description: 'Kept description',
    });
    // Name, description and skill links are untouched.
    const links = (await app.inject({ method: 'GET', url: `/agents/${agentId}/skills` })).json();
    expect(links.map((l: { skill_id: string }) => l.skill_id)).toEqual([skill!.id]);
    // A snapshot for the new version exists, carrying v1's config and the CURRENT skill ids.
    const snap = (await app.inject({ method: 'GET', url: `/agents/${agentId}/versions/${before.version + 1}` })).json();
    expect(snap.config).toMatchObject({ model: 'gpt-4o-mini', system_prompt: 'Review the diff.', skills: [skill!.id] });
    await app.close();
  });

  it('promotes even when the old config equals the current one (always a new version)', async () => {
    const app = await makeApp();
    const agentId = (await app.inject({ method: 'POST', url: '/agents', payload: createBody })).json().id as string;
    // Renaming bumps to v2 with the very same 7 config fields as v1.
    await app.inject({ method: 'PUT', url: `/agents/${agentId}`, payload: { name: 'Renamed' } });
    const res = await promote(app, agentId, 1);
    // The copy is not skipped as a no-op: the version still goes up, and the new name stays.
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ version: 3, name: 'Renamed' });
    const versions = (await app.inject({ method: 'GET', url: `/agents/${agentId}/versions` })).json();
    expect(versions.map((v: { version: number }) => v.version)).toEqual([3, 2, 1]);
    await app.close();
  });

  it('answers 400 for the current version and 404 for a missing version or agent', async () => {
    const app = await makeApp();
    const agentId = await agentWithTwoVersions(app);
    const ghost = '00000000-0000-0000-0000-000000000000';
    // The current version is refused, an unknown number has no snapshot, an unknown agent is unknown.
    expect((await promote(app, agentId, 2)).statusCode).toBe(400);
    expect((await promote(app, agentId, 99)).statusCode).toBe(404);
    expect((await promote(app, ghost, 1)).statusCode).toBe(404);
    // Nothing was created by the refused calls.
    const versions = (await app.inject({ method: 'GET', url: `/agents/${agentId}/versions` })).json();
    expect(versions).toHaveLength(2);
    await app.close();
  });

  it('a version without a stored snapshot (a gap in the history) is 404', async () => {
    const app = await makeApp();
    const agentId = await agentWithTwoVersions(app);
    await pg.handle.db.delete(t.agentVersions).where(eq(t.agentVersions.agentId, agentId));
    // The history rows are gone but the agent is still at v2: v1 has no snapshot to copy.
    expect((await promote(app, agentId, 1)).statusCode).toBe(404);
    await app.close();
  });

  it('another workspace cannot promote the agent (404 and no change)', async () => {
    const { db } = pg.handle;
    const [otherWs] = await db.insert(t.workspaces).values({ name: 'promote-other' }).returning();
    const repo = new AgentsRepository(db);
    const foreign = await repo.insert({ workspaceId: otherWs!.id, name: 'Foreign promote', provider: 'openai', model: 'a', systemPrompt: 'x' });
    await repo.update(otherWs!.id, foreign.id, { model: 'b' });
    const service = new AgentsService({ repo, llm: async () => { throw new Error('no llm'); }, deleteEvalData: async () => {} });
    const [{ id: defaultWs }] = await db.select({ id: t.workspaces.id }).from(t.workspaces).where(eq(t.workspaces.name, 'default'));
    // The caller's workspace does not own the agent.
    await expect(service.promoteVersion(defaultWs!, foreign.id, 1)).rejects.toMatchObject({ statusCode: 404 });
    expect((await repo.getById(otherWs!.id, foreign.id))?.version).toBe(2);
  });
});
