import type { SmartDiffPullFile, SmartDiffReview } from './types.js';

/**
 * Everything the SmartDiffService needs, injected by the composition root
 * (`platform/container.ts`). Both functions throw NotFound for an unknown PR.
 */
export interface SmartDiffDeps {
  pullFiles: (workspaceId: string, prId: string) => Promise<SmartDiffPullFile[]>;
  reviewsForPull: (workspaceId: string, prId: string) => Promise<SmartDiffReview[]>;
}
