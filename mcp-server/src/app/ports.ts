/**
 * Ports the use-cases depend on. The HTTP adapter (api/client.ts) satisfies
 * ApiPort structurally; the composition root (index.ts) wires it in.
 */
import type {
  ActiveRun,
  AgentInfo,
  BlastRecord,
  ConventionList,
  PullRef,
  RepoRef,
  ReviewRecord,
  RunInfo,
  StartedRun,
} from '../domain/types.js';

export interface ApiPort {
  listRepos(signal?: AbortSignal): Promise<RepoRef[]>;
  pullByNumber(repoId: string, number: number, signal?: AbortSignal): Promise<PullRef>;
  listAgents(signal?: AbortSignal): Promise<AgentInfo[]>;
  startReview(prId: string, agentId: string, signal?: AbortSignal): Promise<StartedRun[]>;
  listRuns(prId: string, signal?: AbortSignal): Promise<RunInfo[]>;
  activeRuns(prId: string, signal?: AbortSignal): Promise<ActiveRun[]>;
  listReviews(prId: string, signal?: AbortSignal): Promise<ReviewRecord[]>;
  listConventions(repoId: string, signal?: AbortSignal): Promise<ConventionList>;
  getBlast(prId: string, signal?: AbortSignal): Promise<BlastRecord>;
}

/** Resolves after `ms`, or rejects when `signal` aborts. */
export type Sleep = (ms: number, signal?: AbortSignal) => Promise<void>;

export interface ToolSettings {
  waitMs: number;
  pollMs: number;
}

export interface ToolDeps {
  api: ApiPort;
  settings: ToolSettings;
  sleep: Sleep;
  now: () => number;
}
