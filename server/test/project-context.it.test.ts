import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { and, eq } from 'drizzle-orm';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import { MockEmbedder, MockGitClient, MockLLMProvider, MockProjectDocSource } from '../src/adapters/mocks.js';
import { ProjectContextRepository } from '../src/modules/project-context/repository.js';
import * as t from '../src/db/schema.js';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

const FILES = { 'docs/a.md': '# A', 'docs/b.md': '# B', 'specs/c.md': '# C' };

/**
 * Project-context persistence on a real Postgres: ordered replace, cascades, the index lock,
 * chunk replacement, and that a save never bumps the agent version (AC-12, AC-14, AC-15, AC-16, AC-46).
 */
d('project-context (Testcontainers pg)', () => {
  let pg: PgFixture;
  let workspaceId: string;
  let repo: ProjectContextRepository;
  let n = 0;

  beforeAll(async () => {
    pg = await startPg();
    await seed(pg.handle.db);
    const [ws] = await pg.handle.db.select().from(t.workspaces);
    workspaceId = ws!.id;
    repo = new ProjectContextRepository(pg.handle.db);
  });
  afterAll(async () => {
    await pg?.stop();
  });

  const makeApp = () =>
    buildApp({
      config: loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv),
      db: pg.handle.db,
      overrides: {
        embedder: new MockEmbedder(),
        git: new MockGitClient(),
        projectDocs: new MockProjectDocSource({ files: FILES }),
        llm: { openai: new MockLLMProvider('openai', { structured: {} }) },
      },
    });

  async function newRepo() {
    const name = `ctx-${n++}`;
    const [r] = await pg.handle.db
      .insert(t.repos)
      .values({ workspaceId, owner: 'acme', name, fullName: `acme/${name}` })
      .returning();
    return r!;
  }
  async function newAgent(): Promise<{ id: string; version: number }> {
    const [a] = await pg.handle.db
      .insert(t.agents)
      .values({ workspaceId, name: `ag-${n++}`, provider: 'openai', model: 'gpt-4.1', systemPrompt: 'x' })
      .returning();
    return a!;
  }
  async function newSkill() {
    const [s] = await pg.handle.db
      .insert(t.skills)
      .values({ workspaceId, name: `sk-${n++}`, description: 'd', type: 'rubric', source: 'manual', body: 'b' })
      .returning();
    return s!;
  }

  it('replaces the ordered list, last write wins, and an empty list detaches all (AC-14)', async () => {
    const r = await newRepo();
    const a = await newAgent();
    await repo.replaceAgentDocs(workspaceId, a.id, r.id, ['docs/b.md', 'docs/a.md', 'specs/c.md']);
    expect(await repo.agentDocs(workspaceId, a.id, r.id)).toEqual(['docs/b.md', 'docs/a.md', 'specs/c.md']);
    await repo.replaceAgentDocs(workspaceId, a.id, r.id, ['specs/c.md', 'docs/a.md']);
    expect(await repo.agentDocs(workspaceId, a.id, r.id)).toEqual(['specs/c.md', 'docs/a.md']);
    await repo.replaceAgentDocs(workspaceId, a.id, r.id, []);
    expect(await repo.agentDocs(workspaceId, a.id, r.id)).toEqual([]);

    const s = await newSkill();
    await repo.replaceSkillDocs(workspaceId, s.id, r.id, ['docs/b.md', 'docs/a.md']);
    expect((await repo.skillDocsFor(workspaceId, [s.id], r.id)).get(s.id)).toEqual(['docs/b.md', 'docs/a.md']);
  });

  it('lists are per repository and scoped by workspace; usage counts per path', async () => {
    const r1 = await newRepo();
    const r2 = await newRepo();
    const a1 = await newAgent();
    const a2 = await newAgent();
    const s = await newSkill();
    await repo.replaceAgentDocs(workspaceId, a1.id, r1.id, ['docs/a.md']);
    await repo.replaceAgentDocs(workspaceId, a2.id, r1.id, ['docs/a.md', 'docs/b.md']);
    await repo.replaceSkillDocs(workspaceId, s.id, r1.id, ['docs/a.md']);
    expect(await repo.agentDocs(workspaceId, a1.id, r2.id)).toEqual([]);
    expect(await repo.agentDocs('00000000-0000-4000-8000-000000000000', a1.id, r1.id)).toEqual([]);
    const usage = await repo.usageCounts(workspaceId, r1.id);
    expect(usage.get('docs/a.md')).toEqual({ agents: 2, skills: 1 });
    expect(usage.get('docs/b.md')).toEqual({ agents: 1, skills: 0 });
    expect((await repo.usageCounts(workspaceId, r2.id)).size).toBe(0);
  });

  it('cascades on repo, agent and skill delete (AC-15)', async () => {
    const db = pg.handle.db;
    const r = await newRepo();
    const a = await newAgent();
    const s = await newSkill();
    await repo.replaceAgentDocs(workspaceId, a.id, r.id, ['docs/a.md']);
    await repo.replaceSkillDocs(workspaceId, s.id, r.id, ['docs/a.md']);
    await repo.tryStartIndex(workspaceId, r.id, new Date(0));

    await db.delete(t.agents).where(eq(t.agents.id, a.id));
    expect(await db.select().from(t.agentContextDocs).where(eq(t.agentContextDocs.repoId, r.id))).toHaveLength(0);
    expect(await db.select().from(t.skillContextDocs).where(eq(t.skillContextDocs.repoId, r.id))).toHaveLength(1);

    await db.delete(t.skills).where(eq(t.skills.id, s.id));
    expect(await db.select().from(t.skillContextDocs).where(eq(t.skillContextDocs.repoId, r.id))).toHaveLength(0);

    const a2 = await newAgent();
    await repo.replaceAgentDocs(workspaceId, a2.id, r.id, ['docs/b.md']);
    await db.delete(t.repos).where(eq(t.repos.id, r.id));
    expect(await db.select().from(t.agentContextDocs).where(eq(t.agentContextDocs.agentId, a2.id))).toHaveLength(0);
    expect(await db.select().from(t.docIndexState).where(eq(t.docIndexState.repoId, r.id))).toHaveLength(0);
  });

  it('tryStartIndex is a lock: a second start fails while running, succeeds after finish, failure or staleness (AC-46)', async () => {
    const r = await newRepo();
    const stale = new Date(Date.now() - 10 * 60 * 1000);
    expect(await repo.tryStartIndex(workspaceId, r.id, stale)).toBe(true);
    expect(await repo.tryStartIndex(workspaceId, r.id, stale)).toBe(false);
    const [first, second] = await Promise.all([
      repo.tryStartIndex(workspaceId, (await newRepo()).id, stale),
      repo.tryStartIndex(workspaceId, r.id, stale),
    ]);
    expect([first, second]).toEqual([true, false]);

    await repo.finishIndex(workspaceId, r.id, { filesIndexed: 3, chunksIndexed: 9, embeddingsOff: true });
    expect(await repo.getIndexState(workspaceId, r.id)).toMatchObject({
      status: 'done',
      filesIndexed: 3,
      chunksIndexed: 9,
      embeddingsOff: true,
    });
    expect(await repo.tryStartIndex(workspaceId, r.id, stale)).toBe(true);
    await repo.failIndex(workspaceId, r.id, 'boom');
    expect(await repo.getIndexState(workspaceId, r.id)).toMatchObject({ status: 'error', error: 'boom' });
    expect(await repo.tryStartIndex(workspaceId, r.id, stale)).toBe(true);
    // a crashed run (started before the stale cut-off) can be taken over
    expect(await repo.tryStartIndex(workspaceId, r.id, new Date(Date.now() + 60_000))).toBe(true);
  });

  it('replaceDocChunks swaps doc/spec chunks and leaves code chunks alone (AC-45)', async () => {
    const db = pg.handle.db;
    const r = await newRepo();
    await db.insert(t.codeChunks).values({ workspaceId, repoId: r.id, path: 'src/x.ts', content: 'code', source: 'code' });
    await repo.replaceDocChunks(workspaceId, r.id, [
      { path: 'docs/a.md', content: 'old', source: 'docs', embedding: null },
      { path: 'specs/c.md', content: 'old spec', source: 'spec', embedding: null },
    ]);
    await repo.replaceDocChunks(workspaceId, r.id, [
      { path: 'docs/a.md', content: 'new', source: 'docs', embedding: new Array(1536).fill(0.5) },
    ]);
    const rows = await db.select().from(t.codeChunks).where(eq(t.codeChunks.repoId, r.id));
    expect(rows.map((c) => [c.source, c.content]).sort()).toEqual([
      ['code', 'code'],
      ['docs', 'new'],
    ]);
  });

  it('a save through the API does not change the agent version (AC-16) and survives a re-read (AC-14)', async () => {
    const app = await makeApp();
    const r = await newRepo();
    const a = await newAgent();
    const put = await app.inject({
      method: 'PUT',
      url: `/agents/${a.id}/repos/${r.id}/context`,
      payload: { paths: ['specs/c.md', 'docs/a.md'] },
    });
    expect(put.statusCode).toBe(200);
    // the mock tree has no `origin/main` problem: every ref resolves
    const got = (await app.inject({ method: 'GET', url: `/agents/${a.id}/repos/${r.id}/context` })).json();
    expect(got.attached.map((x: { path: string }) => x.path)).toEqual(['specs/c.md', 'docs/a.md']);

    const [row] = await pg.handle.db.select().from(t.agents).where(eq(t.agents.id, a.id));
    expect(row!.version).toBe(a.version);
    const versions = await pg.handle.db.select().from(t.agentVersions).where(and(eq(t.agentVersions.agentId, a.id)));
    expect(versions).toHaveLength(0); // the agent was inserted directly: a save adds no version row
    await app.close();
  });
});
