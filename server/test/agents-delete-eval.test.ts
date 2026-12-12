import { describe, expect, it, vi } from 'vitest';
import { AgentsService } from '../src/modules/agents/service.js';
import type { AgentsRepository } from '../src/modules/agents/repository.js';

/**
 * AC-62: deleting an agent also deletes its eval cases, runs, results and dataset version.
 * `owner_id` has no FK, so the AgentsService does it explicitly through an injected dep.
 */
function build(existing: boolean) {
  const order: string[] = [];
  const repo = {
    getById: vi.fn(async () => {
      order.push('getById');
      return existing ? { id: 'a1' } : undefined;
    }),
    deleteById: vi.fn(async () => {
      order.push('deleteById');
      return existing;
    }),
  } as unknown as AgentsRepository;
  const deleteEvalData = vi.fn(async () => {
    order.push('deleteEvalData');
  });
  const service = new AgentsService({ repo, llm: async () => { throw new Error('no llm'); }, deleteEvalData });
  return { service, deleteEvalData, repo, order };
}

describe('AgentsService.delete (AC-62)', () => {
  it('removes the eval data of an existing agent before deleting the agent', async () => {
    const { service, deleteEvalData, order } = build(true);
    const ok = await service.delete('ws-1', 'a1');
    // The workspace-scoped lookup proves ownership first, then eval data, then the agent row.
    expect(ok).toBe(true);
    expect(deleteEvalData).toHaveBeenCalledWith('ws-1', 'a1');
    expect(order).toEqual(['getById', 'deleteEvalData', 'deleteById']);
  });

  it('does not touch eval data for an agent that is not in the workspace', async () => {
    const { service, deleteEvalData, repo } = build(false);
    const ok = await service.delete('ws-1', 'missing');
    // An id from another workspace must never wipe someone else's eval data.
    expect(ok).toBe(false);
    expect(deleteEvalData).not.toHaveBeenCalled();
    expect(repo.deleteById).not.toHaveBeenCalled();
  });
});
