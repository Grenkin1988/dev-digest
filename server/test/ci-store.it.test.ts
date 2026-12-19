/**
 * CiRepository on real Postgres (Testcontainers): the unique GitHub run id, the
 * one-agent-per-repo lookup across a workspace, the CI runs list, and AC-23 (CI rows never
 * reach the PR runs list or PR cost).
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { eq } from 'drizzle-orm';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { seed } from '../src/db/seed.js';
import * as t from '../src/db/schema.js';
import { CiRepository } from '../src/modules/ci/repository.js';
import { listRunsForPull, usageForPulls } from '../src/modules/reviews/repository/run.repo.js';
import type { NewCiRun } from '../src/modules/ci/ports.js';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

d('CiRepository (Testcontainers pg)', () => {
  let pg: PgFixture;
  let store: CiRepository;
  let ws: string;
  let otherWs: string;
  let agentA: string;
  let agentB: string;
  let agentOther: string;

  const run = (githubRunId: number, over: Partial<NewCiRun> = {}): NewCiRun => ({
    workspaceId: ws,
    agentId: agentA,
    repo: 'acme/widgets',
    prNumber: 1,
    githubRunId,
    runUrl: `https://github.com/acme/widgets/actions/runs/${githubRunId}`,
    verdict: 'comment',
    findingsCount: 2,
    costUsd: 0.5,
    durationMs: 1000,
    ranAt: new Date(Date.UTC(2026, 11, 1, 0, 0, githubRunId)),
    status: 'done',
    source: 'ci',
    prId: null,
    ...over,
  });

  const newAgent = async (workspaceId: string, name: string) => {
    const [a] = await pg.handle.db
      .insert(t.agents)
      .values({ workspaceId, name, provider: 'openrouter', model: 'm', systemPrompt: 'p' })
      .returning();
    return a!.id;
  };

  beforeAll(async () => {
    pg = await startPg();
    ({ workspaceId: ws } = await seed(pg.handle.db));
    const [w2] = await pg.handle.db.insert(t.workspaces).values({ name: 'other' }).returning();
    otherWs = w2!.id;
    agentA = await newAgent(ws, 'ci-agent-a');
    agentB = await newAgent(ws, 'ci-agent-b');
    agentOther = await newAgent(otherWs, 'ci-agent-other');
    store = new CiRepository(pg.handle.db);
  });
  afterAll(async () => {
    await pg?.stop();
  });

  it('upsertInstallation inserts once and then updates the same (agent, repo) row', async () => {
    const first = await store.upsertInstallation({ workspaceId: ws, agentId: agentA, repo: 'acme/widgets', exportedVersion: 1, prUrl: 'https://github.com/acme/widgets/pull/1' });
    const second = await store.upsertInstallation({ workspaceId: ws, agentId: agentA, repo: 'acme/widgets', exportedVersion: 4, prUrl: 'https://github.com/acme/widgets/pull/2' });

    expect(second.id).toBe(first.id);
    expect(second).toMatchObject({ exportedVersion: 4, prUrl: 'https://github.com/acme/widgets/pull/2', status: 'pr_open', targetType: 'gha' });
    expect(await store.listInstallations(ws, agentA)).toHaveLength(1);
  });

  it('finds the installation of a repo across the workspace, case-insensitively', async () => {
    const found = await store.findInstallationByRepo(ws, 'ACME/Widgets');
    expect(found).toMatchObject({ agentId: agentA, repo: 'acme/widgets', workspaceId: ws });
  });

  it('does not see another workspace installation of the same repo name', async () => {
    await store.upsertInstallation({ workspaceId: otherWs, agentId: agentOther, repo: 'zeta/lib', exportedVersion: 1, prUrl: null });
    expect(await store.findInstallationByRepo(ws, 'zeta/lib')).toBeUndefined();
    expect(await store.findInstallationByRepo(otherWs, 'zeta/lib')).toMatchObject({ agentId: agentOther });
    // Listing is scoped the same way.
    expect((await store.listInstallations(ws)).map((i) => i.repo)).not.toContain('zeta/lib');
  });

  it('filters installations by agent', async () => {
    await store.upsertInstallation({ workspaceId: ws, agentId: agentB, repo: 'acme/other', exportedVersion: 1, prUrl: null });
    expect((await store.listInstallations(ws, agentB)).map((i) => i.repo)).toEqual(['acme/other']);
  });

  it('inserts a GitHub run id once: a repeat is skipped by the unique index', async () => {
    expect(await store.insertCiRuns([run(101)])).toBe(1);
    expect(await store.insertCiRuns([run(101), run(102)])).toBe(1);
    expect(await store.knownRunIds(ws, [101, 102, 103])).toEqual(new Set([101, 102]));
    const rows = await pg.handle.db.select().from(t.agentRuns).where(eq(t.agentRuns.githubRunId, 101));
    expect(rows).toHaveLength(1);
  });

  it('knownRunIds is empty for no ids and ignores other workspaces', async () => {
    expect(await store.knownRunIds(ws, [])).toEqual(new Set());
    expect(await store.knownRunIds(otherWs, [101])).toEqual(new Set());
  });

  it('listCiRuns returns newest first, honours the limit and the agent filter, and keeps cost null', async () => {
    await store.insertCiRuns([run(110, { costUsd: null }), run(111), run(112, { agentId: agentB })]);

    const all = await store.listCiRuns(ws, { limit: 3 });
    expect(all.map((r) => r.githubRunId)).toEqual([112, 111, 110]);
    expect(all[2]!.costUsd).toBeNull();
    expect(all[0]).toMatchObject({ agentName: 'ci-agent-b', repo: 'acme/widgets', verdict: 'comment', durationMs: 1000 });

    const forB = await store.listCiRuns(ws, { agentId: agentB, limit: 20 });
    expect(forB.map((r) => r.githubRunId)).toEqual([112]);
  });

  it('shows a null agent name and id once the agent is deleted, keeping the run', async () => {
    const doomed = await newAgent(ws, 'ci-agent-doomed');
    await store.insertCiRuns([run(120, { agentId: doomed })]);

    await pg.handle.db.delete(t.agents).where(eq(t.agents.id, doomed));

    const [row] = (await store.listCiRuns(ws, { limit: 50 })).filter((r) => r.githubRunId === 120);
    expect(row).toMatchObject({ agentId: null, agentName: null });
  });

  it('never lists studio runs as CI runs', async () => {
    await pg.handle.db.insert(t.agentRuns).values({ workspaceId: ws, agentId: agentA, status: 'done', source: 'local' });
    const list = await store.listCiRuns(ws, { limit: 500 });
    expect(list.every((r) => r.githubRunId !== null)).toBe(true);
  });

  it('keeps CI rows out of the PR runs list and PR cost (AC-23)', async () => {
    const [repo] = await pg.handle.db
      .insert(t.repos)
      .values({ workspaceId: ws, owner: 'acme', name: 'ac23', fullName: 'acme/ac23' })
      .returning();
    const [pr] = await pg.handle.db
      .insert(t.pullRequests)
      .values({ workspaceId: ws, repoId: repo!.id, number: 7, title: 't', author: 'a', branch: 'b', base: 'main', headSha: 'sha' })
      .returning();
    await pg.handle.db.insert(t.agentRuns).values({ workspaceId: ws, agentId: agentA, prId: pr!.id, status: 'done', source: 'local', costUsd: 1 });
    await store.insertCiRuns([run(130, { costUsd: 50 }), run(131, { costUsd: 50 })]);

    const runs = await listRunsForPull(pg.handle.db, ws, pr!.id, () => null);
    const usage = await usageForPulls(pg.handle.db, [pr!.id], () => null);

    expect(runs).toHaveLength(1);
    expect(usage.total.get(pr!.id)?.cost_usd).toBe(1);
  });
});
