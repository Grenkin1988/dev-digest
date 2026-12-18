import { describe, expect, it, vi } from 'vitest';
import { SkillsService } from '../src/modules/skills/service.js';
import type { SkillsRepository } from '../src/modules/skills/repository.js';

/**
 * AC-60: deleting a skill also deletes its eval cases, runs, results and dataset version.
 * `owner_id` has no FK, so the SkillsService does it through an injected dep, like agents.
 */
function build(existing: boolean) {
  const order: string[] = [];
  const repo = {
    getById: vi.fn(async () => {
      order.push('getById');
      return existing ? { id: 's1' } : undefined;
    }),
    deleteById: vi.fn(async () => {
      order.push('deleteById');
      return existing;
    }),
  } as unknown as SkillsRepository;
  const deleteEvalData = vi.fn(async () => {
    order.push('deleteEvalData');
  });
  const service = new SkillsService({ repo, deleteEvalData });
  return { service, deleteEvalData, repo, order };
}

describe('SkillsService.delete (AC-60)', () => {
  it('removes the eval data of an existing skill before deleting the skill', async () => {
    const { service, deleteEvalData, order } = build(true);
    const ok = await service.delete('ws-1', 's1');
    // Ownership is proven by the workspace-scoped lookup, then eval data goes, then the skill row.
    expect(ok).toBe(true);
    expect(deleteEvalData).toHaveBeenCalledWith('ws-1', 's1');
    expect(order).toEqual(['getById', 'deleteEvalData', 'deleteById']);
  });

  it('does not touch eval data for a skill that is not in the workspace', async () => {
    const { service, deleteEvalData, repo } = build(false);
    const ok = await service.delete('ws-1', 'missing');
    // An id from another workspace must never wipe someone else's eval data.
    expect(ok).toBe(false);
    expect(deleteEvalData).not.toHaveBeenCalled();
    expect(repo.deleteById).not.toHaveBeenCalled();
  });
});
