import type { CiFailOn, Provider, ReviewStrategy, Verdict } from '@devdigest/shared';

/**
 * Module-local ports of the CI module (SPEC-05). `CiStore` is the only data seam
 * (intent-named, workspace-scoped, no query builders); `repository.ts` implements it over
 * Drizzle, tests over a Map. `RunnerBundleSource` hides the filesystem.
 */

/** The agent fields an export needs (an `AgentRow` satisfies this). */
export interface CiAgent {
  id: string;
  name: string;
  provider: Provider;
  model: string;
  systemPrompt: string;
  strategy: ReviewStrategy;
  ciFailOn: CiFailOn;
  version: number;
}

/** A linked, enabled skill (a `LinkedSkillRow` satisfies this, in link order). */
export interface CiLinkedSkill {
  skill: { name: string; body: string };
}

export interface CiInstallationRecord {
  id: string;
  workspaceId: string;
  agentId: string;
  repo: string;
  targetType: 'gha';
  status: 'pr_open';
  exportedVersion: number;
  prUrl: string | null;
  installedAt: Date;
}

export interface UpsertInstallation {
  workspaceId: string;
  agentId: string;
  /** Lowercase `owner/name`. */
  repo: string;
  exportedVersion: number;
  prUrl: string | null;
}

/** One `agent_runs` row to insert for an ingested CI run (`source='ci'`, `pr_id` null). */
export interface NewCiRun {
  workspaceId: string;
  agentId: string;
  repo: string;
  prNumber: number | null;
  githubRunId: number;
  runUrl: string | null;
  verdict: Verdict | null;
  findingsCount: number;
  costUsd: number | null;
  durationMs: number | null;
  ranAt: Date;
  status: 'done';
  source: 'ci';
  prId: null;
}

/** A stored CI run as the list shows it; `agentName` is null once the agent is deleted. */
export interface CiRunRecord {
  id: string;
  agentId: string | null;
  agentName: string | null;
  repo: string | null;
  prNumber: number | null;
  githubRunId: number | null;
  runUrl: string | null;
  verdict: Verdict | null;
  findingsCount: number | null;
  costUsd: number | null;
  durationMs: number | null;
  ranAt: Date;
  status: string | null;
}

export interface CiStore {
  /** Installations of the workspace (joined through `agents`), optionally of one agent. */
  listInstallations(workspaceId: string, agentId?: string): Promise<CiInstallationRecord[]>;
  /** The installation of a lowercase `owner/name` anywhere in the workspace. */
  findInstallationByRepo(workspaceId: string, repo: string): Promise<CiInstallationRecord | undefined>;
  /** Update the (agent, repo) row when it exists, else insert one. */
  upsertInstallation(input: UpsertInstallation): Promise<CiInstallationRecord>;
  /** Which of these GitHub run ids are already stored. */
  knownRunIds(workspaceId: string, ids: number[]): Promise<Set<number>>;
  /** Insert rows, skipping any whose GitHub run id exists; returns how many were new. */
  insertCiRuns(rows: NewCiRun[]): Promise<number>;
  /** `source='ci'` runs, newest first. */
  listCiRuns(workspaceId: string, opts: { agentId?: string; limit: number }): Promise<CiRunRecord[]>;
}

/** The built runner (`agent-runner/dist/index.js`); `null` when it has not been built. */
export interface RunnerBundleSource {
  read(): Promise<string | null>;
}
