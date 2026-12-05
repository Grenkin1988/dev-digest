import { describe, it, expect } from 'vitest';
import { ProjectContextService } from '../src/modules/project-context/service.js';
import { MockEmbedder } from '../src/adapters/mocks.js';
import { REPO_ID, WS, makeHarness } from './helpers/project-context-fakes.js';

const files = {
  'specs/s.md': '# S\nspec text',
  'docs/d.md': '# D\ndoc text',
  'docs/big.md': 'x'.repeat(200),
  'docs/bin.md': Buffer.from([0xff, 0xfe, 0x41]),
};

function setup() {
  const h = makeHarness({ files }, { maxDocBytes: 100 });
  const svc = new ProjectContextService(h.deps);
  svc.registerJobHandlers();
  return { h, svc };
}

describe('doc index (AC-41 to AC-47, AC-55)', () => {
  it('status is never before any run, then running with a single job, then done (AC-41, AC-46)', async () => {
    const { h, svc } = setup();
    expect(await svc.getIndexStatus(WS, REPO_ID)).toEqual({ status: 'never', pct: 0 });

    expect((await svc.requestReindex(WS, REPO_ID)).status).toBe('running');
    // a second click while running starts nothing
    expect((await svc.requestReindex(WS, REPO_ID)).status).toBe('running');
    expect(h.jobs.enqueued).toHaveLength(1);
    expect(h.jobs.enqueued[0]).toMatchObject({ kind: 'project-context.reindex', payload: { workspaceId: WS, repoId: REPO_ID } });
    // nothing is indexed until the job runs: the only trigger is the request
    expect(h.repo.calls.replaceDocChunks).toBe(0);

    h.embedder.impl = async () => new MockEmbedder();
    await h.jobs.runAll();
    expect(await svc.getIndexStatus(WS, REPO_ID)).toMatchObject({
      status: 'done',
      files_indexed: 2,
      embeddings_off: false,
    });
  });

  it('chunks only readable docs, with source spec/docs and embeddings when available (AC-42, AC-43)', async () => {
    const { h, svc } = setup();
    h.embedder.impl = async () => new MockEmbedder();
    await svc.requestReindex(WS, REPO_ID);
    await h.jobs.runAll();
    expect(h.repo.chunks.map((c) => [c.path, c.source])).toEqual([
      ['docs/d.md', 'docs'],
      ['specs/s.md', 'spec'],
    ]);
    expect(h.repo.chunks.every((c) => c.embedding?.length === 1536)).toBe(true);
  });

  it('embeddings off still indexes with null embeddings (AC-44)', async () => {
    const { h, svc } = setup();
    await svc.requestReindex(WS, REPO_ID);
    await h.jobs.runAll();
    expect(h.repo.chunks).toHaveLength(2);
    expect(h.repo.chunks.every((c) => c.embedding === null)).toBe(true);
    expect(await svc.getIndexStatus(WS, REPO_ID)).toMatchObject({ status: 'done', embeddings_off: true });
  });

  it('an embedder that throws mid-way also gives embeddings off, not an error (AC-44)', async () => {
    const { h, svc } = setup();
    h.embedder.impl = async () => ({
      dims: 1536,
      embed: async () => {
        throw new Error('boom');
      },
    });
    await svc.requestReindex(WS, REPO_ID);
    await h.jobs.runAll();
    expect(await svc.getIndexStatus(WS, REPO_ID)).toMatchObject({ status: 'done', embeddings_off: true });
    expect(h.repo.chunks).toHaveLength(2);
  });

  it('a failure records the message and keeps the old chunks (AC-45)', async () => {
    const h = makeHarness({ files, refs: [] });
    const svc = new ProjectContextService(h.deps);
    svc.registerJobHandlers();
    h.repo.chunks = [{ path: 'docs/old.md', content: 'old', source: 'docs', embedding: null }];
    await svc.requestReindex(WS, REPO_ID);
    await h.jobs.runAll(); // the handler swallows the error (JobRunner would retry a throw)
    const status = await svc.getIndexStatus(WS, REPO_ID);
    expect(status).toMatchObject({ status: 'error' });
    expect(status.message).toMatch(/cloned or synced/);
    expect(h.repo.chunks.map((c) => c.path)).toEqual(['docs/old.md']);
    expect(h.repo.calls.replaceDocChunks).toBe(0);
  });

  it('a failed enqueue marks the index as failed instead of leaving it running', async () => {
    const { h, svc } = setup();
    h.jobs.failEnqueue = true;
    expect(await svc.requestReindex(WS, REPO_ID)).toMatchObject({ status: 'error', message: 'queue down' });
    // and a retry is allowed
    h.jobs.failEnqueue = false;
    expect((await svc.requestReindex(WS, REPO_ID)).status).toBe('running');
  });

  it('is not triggered by listing, previewing or attaching (AC-55)', async () => {
    const { h, svc } = setup();
    await svc.listDocs(WS, REPO_ID);
    await svc.previewDoc(WS, REPO_ID, 'docs/d.md');
    expect(h.jobs.enqueued).toHaveLength(0);
    expect(h.repo.index).toBeUndefined();
  });

  it('404s on another workspace\'s repo', async () => {
    const { svc } = setup();
    await expect(svc.getIndexStatus('other', REPO_ID)).rejects.toMatchObject({ statusCode: 404 });
    await expect(svc.requestReindex('other', REPO_ID)).rejects.toMatchObject({ statusCode: 404 });
  });
});
