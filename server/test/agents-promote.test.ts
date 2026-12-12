import { describe, expect, it, vi } from 'vitest';
import { AgentsService } from '../src/modules/agents/service.js';
import type { AgentsRepository } from '../src/modules/agents/repository.js';
import type { AgentVersionRow } from '../src/db/rows.js';
import { AGENT_ID, WS, makeAgent } from './helpers/eval-fakes.js';

/**
 * SPEC-04 Promote (AC-49, AC-50, AC-65): the service checks agent, current version and
 * snapshot in that order, then hands the snapshot's 7 config fields to the repository's
 * transactional `promoteFromVersion`. Only the repository (the store) is replaced.
 */
const snapshot = (version: number, over: Record<string, unknown> = {}): AgentVersionRow => ({
  agentId: AGENT_ID,
  version,
  configJson: {
    provider: 'anthropic',
    model: 'sonnet',
    system_prompt: 'Old prompt.',
    output_schema: null,
    strategy: 'map-reduce',
    ci_fail_on: 'warning',
    repo_intel: false,
    skills: ['99999999-9999-4999-8999-999999999999'],
    ...over,
  },
  createdAt: new Date('2026-01-01T00:00:00.000Z'),
});

function build(opts: { agent?: boolean; version?: AgentVersionRow | undefined; promoted?: boolean } = {}) {
  const current = makeAgent({ version: 5 });
  const promoted = makeAgent({
    version: 6,
    provider: 'anthropic',
    model: 'sonnet',
    systemPrompt: 'Old prompt.',
    strategy: 'map-reduce',
    ciFailOn: 'warning',
    repoIntel: false,
  });
  const repo = {
    getById: vi.fn(async () => (opts.agent === false ? undefined : current)),
    getVersion: vi.fn(async () => ('version' in opts ? opts.version : snapshot(2))),
    promoteFromVersion: vi.fn(async () => (opts.promoted === false ? undefined : promoted)),
    update: vi.fn(),
  } as unknown as AgentsRepository;
  const service = new AgentsService({ repo, llm: async () => { throw new Error('no llm'); }, deleteEvalData: async () => {} });
  return { service, repo };
}

describe('AgentsService.promoteVersion', () => {
  it('copies the snapshot config (and nothing else) onto the agent and returns the new version', async () => {
    const { service, repo } = build();
    const agent = await service.promoteVersion(WS, AGENT_ID, 2);
    // Exactly the 7 config fields travel; name, description and skill links are not part of the call.
    expect(repo.promoteFromVersion).toHaveBeenCalledWith(WS, AGENT_ID, {
      provider: 'anthropic',
      model: 'sonnet',
      systemPrompt: 'Old prompt.',
      outputSchema: null,
      strategy: 'map-reduce',
      ciFailOn: 'warning',
      repoIntel: false,
    });
    expect(agent).toMatchObject({ id: AGENT_ID, version: 6, model: 'sonnet' });
    // The normal edit path (which skips a no-op change) is never used.
    expect(repo.update).not.toHaveBeenCalled();
  });

  it('refuses the current version with 400 and changes nothing (AC-50)', async () => {
    const { service, repo } = build();
    // The agent is at version 5; promoting 5 would be a no-op.
    await expect(service.promoteVersion(WS, AGENT_ID, 5)).rejects.toMatchObject({ statusCode: 400 });
    expect(repo.getVersion).not.toHaveBeenCalled();
    expect(repo.promoteFromVersion).not.toHaveBeenCalled();
  });

  it('answers 404 when that version has no stored snapshot, with no fallback (AC-65)', async () => {
    const { service, repo } = build({ version: undefined });
    // A legacy version (for example an eval run's frozen copy) cannot be promoted.
    await expect(service.promoteVersion(WS, AGENT_ID, 1)).rejects.toMatchObject({ statusCode: 404 });
    expect(repo.promoteFromVersion).not.toHaveBeenCalled();
  });

  it('answers 404 for an agent outside the workspace before looking at versions', async () => {
    const { service, repo } = build({ agent: false });
    // Ownership first, so a foreign id leaks nothing about versions.
    await expect(service.promoteVersion(WS, AGENT_ID, 2)).rejects.toMatchObject({ statusCode: 404 });
    expect(repo.getVersion).not.toHaveBeenCalled();
  });

  it('answers 404 when the agent vanishes during the promote', async () => {
    const { service } = build({ promoted: false });
    // The repository reports "no such agent" with undefined.
    await expect(service.promoteVersion(WS, AGENT_ID, 2)).rejects.toMatchObject({ statusCode: 404 });
  });
});
