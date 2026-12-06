import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { eq } from 'drizzle-orm';
import { PrBriefRecord, PrBriefResponse } from '@devdigest/shared';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed, seedPrBrief } from '../src/db/seed.js';
import * as t from '../src/db/schema.js';
import { BriefRepository } from '../src/modules/brief/repository.js';
import { BRIEF_OUTPUT, makeBriefHarness, structuredCalls } from './helpers/brief-harness.js';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;
const config = () => loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv);

const record = (over: Partial<PrBriefRecord> = {}): PrBriefRecord => ({
  ...seedPrBrief('sha-1'),
  summary: 'First brief.',
  ...over,
});

d('PR brief: pr_brief (Testcontainers pg)', () => {
  let pg: PgFixture;
  let prId: string;
  let headSha: string;
  let workspaceId: string;

  beforeAll(async () => {
    pg = await startPg();
    const seeded = await seed(pg.handle.db);
    workspaceId = seeded.workspaceId;
    const [pr] = await pg.handle.db.select().from(t.pullRequests).limit(1);
    prId = pr!.id;
    headSha = pr!.headSha;
  });
  afterAll(async () => {
    await pg?.stop();
  });

  it('the seeded brief of the seeded PR parses as a PrBriefRecord and is bound to its head', async () => {
    const [row] = await pg.handle.db.select().from(t.prBrief).where(eq(t.prBrief.prId, prId));
    expect(row).toBeDefined();
    const parsed = PrBriefRecord.parse(row!.json);
    expect(parsed.head_sha).toBe(headSha);
  });

  it('upsert replaces the single row of the PR and read returns what was stored', async () => {
    const repo = new BriefRepository(pg.handle.db);
    await repo.upsert(prId, record());
    expect(await repo.getForPull(prId)).toEqual(record());

    await repo.upsert(prId, record({ summary: 'Second brief.', head_sha: 'sha-2' }));
    const rows = await pg.handle.db.select().from(t.prBrief).where(eq(t.prBrief.prId, prId));
    expect(rows).toHaveLength(1);
    expect(await repo.getForPull(prId)).toMatchObject({ summary: 'Second brief.', head_sha: 'sha-2' });
  });

  it('a stored JSON that no longer fits the contract reads as no brief', async () => {
    const repo = new BriefRepository(pg.handle.db);
    await pg.handle.db.update(t.prBrief).set({ json: { summary: 'old shape' } }).where(eq(t.prBrief.prId, prId));
    expect(await repo.getForPull(prId)).toBeUndefined();
    await repo.upsert(prId, record());
  });

  it('GET after POST returns the stored brief with no second model call, and is stale once head_sha moves (AC-1, AC-13)', async () => {
    const repo = new BriefRepository(pg.handle.db);
    const h = makeBriefHarness({ repo: repo as never, prId, workspaceId });
    const app = await buildApp({ config: config(), db: pg.handle.db, overrides: { briefService: h.service } });
    try {
      const post = await app.inject({ method: 'POST', url: `/pulls/${prId}/brief` });
      expect(post.statusCode).toBe(200);
      expect(PrBriefResponse.parse(post.json()).brief?.summary).toBe(BRIEF_OUTPUT.summary);
      const modelCalls = structuredCalls(h.llm).length;
      expect(modelCalls).toBe(1);

      const get = await app.inject({ method: 'GET', url: `/pulls/${prId}/brief` });
      expect(get.json().brief.summary).toBe(BRIEF_OUTPUT.summary);
      expect(structuredCalls(h.llm)).toHaveLength(modelCalls);
    } finally {
      await app.close();
    }

    // real wiring (container service over Postgres): the stored head differs from the PR head
    const real = await buildApp({ config: config(), db: pg.handle.db, overrides: {} });
    try {
      const fresh = await real.inject({ method: 'GET', url: `/pulls/${prId}/brief` });
      expect(fresh.statusCode).toBe(200);
      const freshBody = PrBriefResponse.parse(fresh.json());
      expect(freshBody.current_head_sha).toBe(headSha);
      expect(freshBody.stale).toBe(freshBody.brief?.head_sha !== headSha);

      await new BriefRepository(pg.handle.db).upsert(prId, record({ head_sha: headSha }));
      expect((await real.inject({ method: 'GET', url: `/pulls/${prId}/brief` })).json().stale).toBe(false);

      await pg.handle.db.update(t.pullRequests).set({ headSha: 'moved-head' }).where(eq(t.pullRequests.id, prId));
      const stale = await real.inject({ method: 'GET', url: `/pulls/${prId}/brief` });
      expect(stale.json()).toMatchObject({ stale: true, current_head_sha: 'moved-head' });
      expect(stale.json().brief.head_sha).toBe(headSha);

      const missing = await real.inject({ method: 'GET', url: '/pulls/22222222-2222-4222-8222-222222222222/brief' });
      expect(missing.statusCode).toBe(404);
    } finally {
      await real.close();
    }
  });

  it('the brief row is deleted with its pull request (cascade)', async () => {
    const [pr] = await pg.handle.db
      .insert(t.pullRequests)
      .values({ ...(await pg.handle.db.select().from(t.pullRequests).where(eq(t.pullRequests.id, prId)))[0]!, id: undefined, number: 9991, headSha: 'tmp' } as never)
      .returning();
    await new BriefRepository(pg.handle.db).upsert(pr!.id, record());
    expect(await new BriefRepository(pg.handle.db).getForPull(pr!.id)).toBeDefined();
    await pg.handle.db.delete(t.pullRequests).where(eq(t.pullRequests.id, pr!.id));
    const rows = await pg.handle.db.select().from(t.prBrief).where(eq(t.prBrief.prId, pr!.id));
    expect(rows).toHaveLength(0);
  });
});
