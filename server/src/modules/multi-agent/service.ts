import type { AgentEstimate, MultiAgentRun, MultiRunColumn, MultiRunSummary } from '@devdigest/shared';
import { NotFoundError } from '../../platform/errors.js';
import type { MultiAgentDeps } from './deps.js';
import { groupFindings } from './grouping.js';
import { columnStatus, estimateFromRuns, multiRunTotals, sortColumns, toMultiRunFinding } from './helpers.js';

/** How many of a PR's multi-runs `GET /pulls/:id/multi-agent-runs` lists. */
export const LATEST_LIMIT = 5;

/**
 * Multi-agent reads (SPEC-05): per-agent estimates and one multi-run with its
 * columns and location groups, computed from the current DB state on every read.
 * The launch itself stays in the reviews module.
 */
export class MultiAgentService {
  constructor(private readonly deps: MultiAgentDeps) {}

  /** One estimate per workspace agent (null time/cost when it has no qualifying run). */
  async estimates(workspaceId: string): Promise<AgentEstimate[]> {
    const rows = await this.deps.repo.estimateRuns(workspaceId);
    return rows.map((r) => estimateFromRuns(r.agentId, r.runs, this.deps.runCost));
  }

  /** A PR's newest multi-runs, newest first; empty for a PR with none (or another workspace's PR). */
  async latestForPr(workspaceId: string, prId: string): Promise<MultiRunSummary[]> {
    const rows = await this.deps.repo.latestForPr(workspaceId, prId, LATEST_LIMIT);
    return rows.map((r) => ({ id: r.id, ran_at: r.ranAt.toISOString(), agent_count: r.agentCount }));
  }

  /** 404 for an unknown id or another workspace's multi-run. */
  async get(workspaceId: string, id: string): Promise<MultiAgentRun> {
    const { repo, runCost } = this.deps;
    const head = await repo.getMultiRun(workspaceId, id);
    if (!head) throw new NotFoundError('Multi-agent run not found');

    const runs = await repo.runsForBatch(workspaceId, id);
    const found = await repo.findingsForRuns(workspaceId, runs.map((r) => r.runId));

    const columns: MultiRunColumn[] = sortColumns(
      runs.map((run): MultiRunColumn => {
        const status = columnStatus(run.status);
        return {
          run_id: run.runId,
          agent_id: run.agentId,
          agent_name: run.agentName,
          status,
          error: run.error,
          duration_ms: run.durationMs,
          cost_usd: runCost(run),
          findings: found
            .filter((f) => f.runId === run.runId)
            .map((f) => toMultiRunFinding(f.row, run.runId, run.agentId))
            .sort((a, b) => a.file.localeCompare(b.file) || a.start_line - b.start_line || a.id.localeCompare(b.id)),
        };
      }),
    );

    const groups = groupFindings(
      columns.map((c) => ({
        runId: c.run_id,
        agentId: c.agent_id,
        status: c.status,
        findings: c.findings.map((f) => ({
          id: f.id,
          file: f.file,
          startLine: f.start_line,
          endLine: f.end_line,
          severity: f.severity,
          dismissedAt: f.dismissed_at,
        })),
      })),
    );

    return {
      id: head.id,
      pr_id: head.prId,
      pr_number: head.prNumber,
      ran_at: head.ranAt.toISOString(),
      agent_count: columns.length,
      ...multiRunTotals(columns),
      columns,
      groups,
    };
  }
}
