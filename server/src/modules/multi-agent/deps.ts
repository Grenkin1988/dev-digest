import type { FindingRow } from '../../db/rows.js';
import type { RunUsageRow } from '../reviews/cost.js';
import type { EstimateRun } from './helpers.js';

/** A multi-run's own row plus the number of its PR. */
export interface MultiRunHead {
  id: string;
  prId: string;
  prNumber: number;
  ranAt: Date;
}

/** One agent run of a multi-run; the agent is null when it was deleted. */
export interface BatchRun extends RunUsageRow {
  runId: string;
  agentId: string | null;
  agentName: string | null;
  status: string | null;
  error: string | null;
  durationMs: number | null;
}

export interface RunFinding {
  runId: string;
  row: FindingRow;
}

/** Reads the multi-agent service needs (implemented by `MultiAgentRepository`). */
export interface MultiAgentStore {
  /** One entry per workspace agent: its newest qualifying runs (done, local; at most 5). */
  estimateRuns(workspaceId: string): Promise<{ agentId: string; runs: EstimateRun[] }[]>;
  getMultiRun(workspaceId: string, id: string): Promise<MultiRunHead | undefined>;
  runsForBatch(workspaceId: string, batchId: string): Promise<BatchRun[]>;
  findingsForRuns(workspaceId: string, runIds: string[]): Promise<RunFinding[]>;
  /** A PR's newest multi-runs (at most `limit`), each with its number of agent runs. */
  latestForPr(workspaceId: string, prId: string, limit: number): Promise<MultiRunListRow[]>;
}

export interface MultiRunListRow {
  id: string;
  ranAt: Date;
  agentCount: number;
}

/** Everything the multi-agent service needs, injected by the composition root. */
export interface MultiAgentDeps {
  repo: MultiAgentStore;
  /** Stored cost, else tokens x price; null when unknown. */
  runCost: (run: RunUsageRow) => number | null;
}
