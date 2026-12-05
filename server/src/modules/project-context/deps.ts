import type { Embedder, RepoRef } from '@devdigest/shared';
import type { JobQueue } from '../../platform/jobs.js';
import type { ProjectContextRepository } from './repository.js';
import type { ProjectDocSource } from './ports.js';

/** A repository as the doc reader needs it: the clone key and the branch its docs are listed at. */
export interface ProjectRepoRef {
  ref: RepoRef;
  defaultBranch: string;
}

/**
 * Everything the project-context service needs, injected by the composition root
 * (`platform/container.ts`). Agents and skills are reached only through these
 * functions, never through their modules' repositories (onion §5).
 */
export interface ProjectContextDeps {
  repo: ProjectContextRepository;
  docs: ProjectDocSource;
  /** Search glob, per-run token budget and per-doc byte cap (`AppConfig.projectContext`). */
  config: { searchGlob: string; budgetTokens: number; maxDocBytes: number };
  jobs: JobQueue;
  /** The repository of this workspace, or `undefined` when it is not the caller's (→ 404). */
  repoRef: (workspaceId: string, repoId: string) => Promise<ProjectRepoRef | undefined>;
  agentInWorkspace: (workspaceId: string, agentId: string) => Promise<boolean>;
  skillInWorkspace: (workspaceId: string, skillId: string) => Promise<boolean>;
  /** Ids of the workspace's enabled agents, in the agents module's listing order. */
  enabledAgentIds: (workspaceId: string) => Promise<string[]>;
  /** Skills linked to the agent AND enabled, in link order. */
  enabledLinkedSkills: (agentId: string) => Promise<{ id: string; name: string }[]>;
  /** Rejects when embeddings are disabled or unavailable. */
  embedder: () => Promise<Embedder>;
  now: () => number;
}
