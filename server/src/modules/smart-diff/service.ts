import type { SmartDiff } from '@devdigest/shared';
import type { SmartDiffDeps } from './deps.js';
import { buildSmartDiff, latestActiveFindings } from './helpers.js';

/** Role-grouped view of a PR's changed files. LLM-free; works before any review. */
export class SmartDiffService {
  constructor(private readonly deps: SmartDiffDeps) {}

  async get(workspaceId: string, prId: string): Promise<SmartDiff> {
    // pullFiles throws NotFound for a PR outside the workspace.
    const files = await this.deps.pullFiles(workspaceId, prId);
    const reviews = await this.deps.reviewsForPull(workspaceId, prId);
    return buildSmartDiff(files, latestActiveFindings(reviews));
  }
}
