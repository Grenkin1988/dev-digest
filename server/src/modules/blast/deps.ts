import type { BlastIndexState, BlastInput } from './types.js';

/**
 * Everything the BlastService needs, injected by the composition root
 * (`platform/container.ts`). `pullFiles` throws NotFound for an unknown PR.
 */
export interface BlastDeps {
  pullRepoId: (workspaceId: string, prId: string) => Promise<string | undefined>;
  pullFiles: (workspaceId: string, prId: string) => Promise<{ path: string }[]>;
  blastRadius: (repoId: string, files: string[]) => Promise<BlastInput>;
  indexState: (repoId: string) => Promise<BlastIndexState>;
  repoIntelEnabled: boolean;
  now: () => number;
  log: { info: (obj: unknown, msg?: string) => void };
}
