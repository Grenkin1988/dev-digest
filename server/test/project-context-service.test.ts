import { describe, it, expect } from 'vitest';
import { ProjectContextService } from '../src/modules/project-context/service.js';
import { AGENT_ID, REPO_ID, SKILL_ID, WS, makeHarness } from './helpers/project-context-fakes.js';

const files = {
  'docs/a.md': '# A\nalpha',
  'docs/b.md': '# B\nbeta',
  'specs/c.md': '# C\ngamma',
  'docs/big.md': 'x'.repeat(200),
};

function setup(extra: Record<string, string | Buffer> = {}) {
  const h = makeHarness({ files: { ...files, ...extra } }, { maxDocBytes: 100 });
  return { h, svc: new ProjectContextService(h.deps) };
}

describe('ProjectContextService: listing and attachments', () => {
  it('lists docs with usage, the too-large flag and the configured root (AC-4, AC-6)', async () => {
    const { h, svc } = setup();
    h.repo.usage.set('docs/a.md', { agents: 2, skills: 1 });
    const list = await svc.listDocs(WS, REPO_ID);
    expect(list.state).toBe('available');
    if (list.state !== 'available') return;
    expect(list.docs.map((d) => d.path)).toEqual(['docs/a.md', 'docs/b.md', 'docs/big.md', 'specs/c.md']);
    expect(list.docs[0]).toMatchObject({ type: 'docs', too_large: false, used_by: { agents: 2, skills: 1 } });
    expect(list.docs[0]!.tokens).toBe(Math.ceil('# A\nalpha'.length / 4));
    expect(list.docs[2]).toMatchObject({ too_large: true, used_by: { agents: 0, skills: 0 } });
    expect(list.search_roots).toEqual(['**/{specs,docs}/**/*.md']);
    const filtered = await svc.listDocs(WS, REPO_ID, 'SPECS');
    expect(filtered).toMatchObject({ state: 'available', total: 1 });
  });

  it('answers not_available when the clone or ref is missing (AC-7)', async () => {
    const h = makeHarness({ files, refs: [] });
    const svc = new ProjectContextService(h.deps);
    expect(await svc.listDocs(WS, REPO_ID)).toMatchObject({ state: 'not_available' });
    expect(await svc.getAgentContext(WS, AGENT_ID, REPO_ID)).toMatchObject({ state: 'not_available', attached: [] });
  });

  it('404s on a repo, agent or skill of another workspace (AC-8)', async () => {
    const { svc } = setup();
    await expect(svc.listDocs('other', REPO_ID)).rejects.toMatchObject({ statusCode: 404 });
    await expect(svc.getAgentContext(WS, 'nope', REPO_ID)).rejects.toMatchObject({ statusCode: 404 });
    await expect(svc.getSkillContext(WS, 'nope', REPO_ID)).rejects.toMatchObject({ statusCode: 404 });
    await expect(svc.previewDoc('other', REPO_ID, 'docs/a.md')).rejects.toMatchObject({ statusCode: 404 });
  });

  it('keeps stored order, flags a vanished doc as missing, (AC-16, AC-24, AC-61)', async () => {
    const { h, svc } = setup();
    const saved = await svc.setAgentContext(WS, AGENT_ID, REPO_ID, ['specs/c.md', 'docs/a.md']);
    expect(saved.attached.map((a) => a.path)).toEqual(['specs/c.md', 'docs/a.md']);
    expect(h.repo.calls.replaceAgentDocs).toBe(1);

    // a doc deleted upstream after it was attached
    h.repo.agent.set(`${AGENT_ID}|${REPO_ID}`, ['docs/gone.md', 'specs/c.md']);
    const got = await svc.getAgentContext(WS, AGENT_ID, REPO_ID);
    expect(got.attached[0]).toEqual({ path: 'docs/gone.md', missing: true });
    expect(got.attached[1]).toMatchObject({ path: 'specs/c.md', missing: false, type: 'specs' });
  });

  it('returns every attached doc even past the 500 list cap (AC-61)', async () => {
    const many: Record<string, string> = {};
    for (let i = 0; i < 520; i++) many[`docs/f${String(i).padStart(3, '0')}.md`] = 'x';
    const h = makeHarness({ files: many });
    const svc = new ProjectContextService(h.deps);
    const list = await svc.listDocs(WS, REPO_ID);
    expect(list.state === 'available' && list.docs.length).toBe(500);
    expect(list.state === 'available' && list.truncated).toBe(true);
    h.repo.agent.set(`${AGENT_ID}|${REPO_ID}`, ['docs/f519.md']);
    const ctx = await svc.getAgentContext(WS, AGENT_ID, REPO_ID);
    expect(ctx.attached[0]).toMatchObject({ path: 'docs/f519.md', missing: false });
  });

  it('inherited docs come from enabled linked skills and exclude the agent\'s own paths (AC-21)', async () => {
    const { h, svc } = setup();
    h.skills.push({ id: SKILL_ID, name: 'Breaking change' }, { id: 'skill-empty', name: 'Empty' });
    h.repo.skill.set(`${SKILL_ID}|${REPO_ID}`, ['docs/a.md', 'docs/b.md']);
    await svc.setAgentContext(WS, AGENT_ID, REPO_ID, ['docs/a.md']);
    const ctx = await svc.getAgentContext(WS, AGENT_ID, REPO_ID);
    expect(ctx.inherited).toHaveLength(1);
    expect(ctx.inherited[0]).toMatchObject({ skill_id: SKILL_ID, skill_name: 'Breaking change' });
    expect(ctx.inherited[0]!.docs.map((d) => d.path)).toEqual(['docs/b.md']);
  });

  it('rejects a bad save with 400 and the offending paths, and stores nothing (AC-13, AC-59)', async () => {
    const { h, svc } = setup();
    await expect(
      svc.setAgentContext(WS, AGENT_ID, REPO_ID, ['docs/a.md', 'docs/a.md', 'docs/nope.md', 'docs/big.md', '../x.md']),
    ).rejects.toMatchObject({
      statusCode: 400,
      details: { paths: ['docs/nope.md', '../x.md', 'docs/a.md', 'docs/big.md'] },
    });
    expect(h.repo.calls.replaceAgentDocs).toBe(0);

    const tooMany = Array.from({ length: 51 }, (_, i) => `docs/f${i}.md`);
    await expect(svc.setSkillContext(WS, SKILL_ID, REPO_ID, tooMany)).rejects.toMatchObject({ statusCode: 400 });
    expect(h.repo.calls.replaceSkillDocs).toBe(0);
    // an empty list is a valid detach-all
    expect((await svc.setSkillContext(WS, SKILL_ID, REPO_ID, [])).attached).toEqual([]);
  });

  it('preview: 400 not listable, 404 gone, refused when too large or not UTF-8 (AC-11)', async () => {
    const { svc } = setup({ 'docs/bin.md': Buffer.from([0xff, 0xfe]) });
    await expect(svc.previewDoc(WS, REPO_ID, '../etc/passwd')).rejects.toMatchObject({ statusCode: 400 });
    await expect(svc.previewDoc(WS, REPO_ID, 'src/a.ts')).rejects.toMatchObject({ statusCode: 400 });
    await expect(svc.previewDoc(WS, REPO_ID, 'docs/gone.md')).rejects.toMatchObject({ statusCode: 404 });
    await expect(svc.previewDoc(WS, REPO_ID, 'docs/big.md')).rejects.toMatchObject({ statusCode: 413 });
    await expect(svc.previewDoc(WS, REPO_ID, 'docs/bin.md')).rejects.toMatchObject({ statusCode: 415 });
    expect(await svc.previewDoc(WS, REPO_ID, 'docs/a.md')).toEqual({ path: 'docs/a.md', content: '# A\nalpha' });
  });

  it('caches token estimates by blob id: a repeat listing reads no blobs', async () => {
    const { h, svc } = setup();
    let reads = 0;
    const orig = h.docs.readBlobs.bind(h.docs);
    h.docs.readBlobs = async (r, e) => {
      reads++;
      return orig(r, e);
    };
    await svc.listDocs(WS, REPO_ID);
    await svc.listDocs(WS, REPO_ID);
    expect(reads).toBe(1);
  });
});

describe('ProjectContextService.resolveForRun (AC-28, AC-29, AC-32, AC-54)', () => {
  it('reads at the given base ref, merges agent then skill docs, and reports statuses', async () => {
    const { h, svc } = setup({ 'docs/bin.md': Buffer.from([0xff, 0xfe, 0x41]) });
    h.skills.push({ id: SKILL_ID, name: 'S' });
    h.repo.agent.set(`${AGENT_ID}|${REPO_ID}`, ['docs/a.md', 'docs/gone.md', 'docs/big.md']);
    h.repo.skill.set(`${SKILL_ID}|${REPO_ID}`, ['docs/a.md', 'docs/bin.md', 'specs/c.md']);

    const run = await svc.resolveForRun({
      workspaceId: WS,
      agentId: AGENT_ID,
      repoId: REPO_ID,
      baseRef: 'origin/release',
      changedFiles: ['specs/c.md'],
    });
    expect(h.docs.resolved.map((r) => r.ref)).toEqual(['origin/release']);
    expect(run.specs.map((s) => s.path)).toEqual(['docs/a.md', 'specs/c.md']);
    expect(Object.fromEntries(run.trace.map((t) => [t.path, t.status]))).toEqual({
      'docs/a.md': 'injected',
      'docs/gone.md': 'missing',
      'docs/big.md': 'too_large',
      'docs/bin.md': 'not_utf8',
      'specs/c.md': 'injected',
    });
    expect(run.trace.find((t) => t.path === 'specs/c.md')).toMatchObject({
      changed_in_pr: true,
      origin: { kind: 'skill', skill_name: 'S' },
    });
    expect(run.logLine).toContain('project context: 2 doc(s)');
  });

  it('does nothing (no ref resolve) when no docs are attached, and throws when the ref is unreadable (AC-34)', async () => {
    const { h, svc } = setup();
    const input = { workspaceId: WS, agentId: AGENT_ID, repoId: REPO_ID, baseRef: 'origin/main', changedFiles: [] };
    expect(await svc.resolveForRun(input)).toEqual({ specs: [], trace: [], logLine: '' });
    expect(h.docs.resolved).toHaveLength(0);

    h.repo.agent.set(`${AGENT_ID}|${REPO_ID}`, ['docs/a.md']);
    const cold = makeHarness({ files, refs: [] });
    cold.repo.agent.set(`${AGENT_ID}|${REPO_ID}`, ['docs/a.md']);
    await expect(new ProjectContextService(cold.deps).resolveForRun(input)).rejects.toThrow(/origin\/main/);
  });

  it('stops injecting at the token budget', async () => {
    const h = makeHarness({ files: { 'docs/a.md': 'a'.repeat(40), 'docs/b.md': 'b'.repeat(40) } }, { budgetTokens: 10 });
    h.repo.agent.set(`${AGENT_ID}|${REPO_ID}`, ['docs/a.md', 'docs/b.md']);
    const run = await new ProjectContextService(h.deps).resolveForRun({
      workspaceId: WS, agentId: AGENT_ID, repoId: REPO_ID, baseRef: 'origin/main', changedFiles: [],
    });
    expect(run.trace.map((t) => t.status)).toEqual(['injected', 'over_budget']);
  });
});

describe('ProjectContextService.resolveDocsForBrief (SI6, AC-18)', () => {
  const input = { workspaceId: WS, repoId: REPO_ID, baseRef: 'origin/main' };

  it('orders docs by enabled agent, own docs first then linked skill docs; the first path wins', async () => {
    const { h, svc } = setup({ 'docs/bin.md': Buffer.from([0xff, 0xfe, 0x41]) });
    h.deps.enabledAgentIds = async () => ['agent-1', 'agent-2'];
    h.deps.enabledLinkedSkills = async (agentId) => (agentId === 'agent-1' ? [{ id: SKILL_ID, name: 'S' }] : []);
    h.repo.agent.set(`agent-1|${REPO_ID}`, ['docs/b.md']);
    h.repo.skill.set(`${SKILL_ID}|${REPO_ID}`, ['docs/a.md', 'docs/b.md']);
    // agent-2 repeats a.md; it must not appear twice
    h.repo.agent.set(`agent-2|${REPO_ID}`, ['docs/a.md', 'specs/c.md', 'docs/gone.md', 'docs/big.md', 'docs/bin.md']);

    const docs = await svc.resolveDocsForBrief(input);
    expect(docs.map((d) => d.path)).toEqual(['docs/b.md', 'docs/a.md', 'specs/c.md']);
    expect(docs[0]).toEqual({ path: 'docs/b.md', content: '# B\nbeta' });
    expect(h.docs.resolved.map((r) => r.ref)).toEqual(['origin/main']);
  });

  it('returns [] without touching the clone when no docs are attached', async () => {
    const { h, svc } = setup();
    expect(await svc.resolveDocsForBrief(input)).toEqual([]);
    expect(h.docs.resolved).toHaveLength(0);
  });

  it('returns [] when no agent is enabled', async () => {
    const { h, svc } = setup();
    h.deps.enabledAgentIds = async () => [];
    h.repo.agent.set(`${AGENT_ID}|${REPO_ID}`, ['docs/a.md']);
    expect(await svc.resolveDocsForBrief(input)).toEqual([]);
    expect(h.docs.resolved).toHaveLength(0);
  });

  it('throws when the ref is unreadable so the brief can record docs/no_clone', async () => {
    const cold = makeHarness({ files, refs: [] });
    cold.repo.agent.set(`${AGENT_ID}|${REPO_ID}`, ['docs/a.md']);
    await expect(new ProjectContextService(cold.deps).resolveDocsForBrief(input)).rejects.toThrow(/origin\/main/);
  });
});
