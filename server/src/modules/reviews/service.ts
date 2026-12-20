import { randomUUID } from 'node:crypto';
import type { ReviewDeps } from './deps.js';
import type { FindingActionKind, RunEventKind, RunTrace } from '@devdigest/shared';
import { AppError, NotFoundError } from '../../platform/errors.js';
import type { AgentRow } from '../../db/rows.js';
import type { ReviewRepository } from './repository.js';
import { parseRunTargets, type ReviewDto, type ReviewDtoFinding } from './helpers.js';
import { ReviewRunExecutor, type Logger } from './run-executor.js';
import { actOnFinding as actOnFindingImpl } from './findings.js';
import { reviewToDto } from './helpers.js';
import { runCost, type CostEstimator } from './cost.js';

// Re-export DTO types + converters for backward-compatible imports from
// './service.js' (these previously lived here; logic now in ./helpers.ts).
export { findingRowToDto, reviewToDto } from './helpers.js';
export type { ReviewDto, ReviewDtoFinding } from './helpers.js';

/**
 * Review service (the core). Orchestrates:
 *   diff → assemblePrompt(system + repo-map + diff)
 *        → llm.completeStructured({ schema: Review }) (single-pass)
 *        → groundFindings(...) (citation gate — drops findings off the diff)
 *        → persist reviews + kept findings (+ grounding summary)
 *   while streaming RunEvents over the injected runBus, and on completion writing
 *   the whole log as ONE RunTrace doc + an agent_runs row.
 *
 * Also: the finding accept/dismiss actions. The bulky run execution lives in
 * run-executor; this class keeps the public method surface.
 */
export class ReviewService {
  private readonly repo: ReviewRepository;
  private readonly agents: ReviewDeps['agents'];
  private readonly executor: ReviewRunExecutor;
  private readonly estimateCost: CostEstimator;

  constructor(private readonly deps: ReviewDeps) {
    this.repo = deps.repo;
    this.agents = deps.agents;
    this.estimateCost = deps.estimate;
    this.executor = new ReviewRunExecutor(deps);
  }

  // ===========================================================================
  // Run a review for one or all enabled agents on a PR.
  // ===========================================================================

  /**
   * Resolve which agents to run. `all` → all enabled agents; else a single agent.
   */
  async resolveTargets(
    workspaceId: string,
    opts: { agentId?: string; all?: boolean },
  ): Promise<AgentRow[]> {
    if (opts.all) return this.agents.listEnabled(workspaceId);
    if (opts.agentId) {
      const agent = await this.agents.getById(workspaceId, opts.agentId);
      if (!agent) throw new NotFoundError('Agent not found');
      return [agent];
    }
    throw new AppError('invalid_run_request', 'Provide agentId or all:true', 400);
  }

  /**
   * Entry point of `POST /pulls/:id/review`. Validates the loose body, resolves the
   * agents and launches. Only `agentIds` creates a multi-run; `agentId` and `all`
   * keep their own random batch id.
   */
  async startReview(
    workspaceId: string,
    prId: string,
    body: { agentId?: string | undefined; all?: boolean | undefined; agentIds?: unknown },
    logger?: Logger,
  ): Promise<{
    runs: { run_id: string; agent_id: string; agent_name: string }[];
    reviews: ReviewDto[];
    multi_agent_run_id?: string;
  }> {
    const parsed = parseRunTargets(body);
    if (parsed.kind === 'invalid') throw new AppError('invalid_run_request', parsed.reason, 400);
    if (parsed.kind === 'multi') {
      const found = await this.agents.listByIds(workspaceId, parsed.agentIds);
      if (found.length !== parsed.agentIds.length) throw new NotFoundError('Agent not found');
      const byId = new Map(found.map((a) => [a.id, a]));
      const targets = parsed.agentIds.map((id) => byId.get(id)!);
      return this.runReview(workspaceId, prId, targets, logger, { multi: true });
    }
    const targets = await this.resolveTargets(workspaceId, {
      ...(parsed.kind === 'single' ? { agentId: parsed.agentId } : { all: true }),
    });
    return this.runReview(workspaceId, prId, targets, logger);
  }

  /** Delete a whole review run (one agent's pass) + its findings (cascade). */
  async deleteReview(workspaceId: string, reviewId: string): Promise<boolean> {
    return this.repo.deleteReview(workspaceId, reviewId);
  }

  /** In-flight runs for a PR (server-side source of truth, survives reload). */
  async activeRuns(workspaceId: string, prId: string) {
    return this.repo.activeRunsForPull(workspaceId, prId);
  }

  /** All runs for a PR (any status), newest first — the run history (incl. failures). */
  async listRuns(workspaceId: string, prId: string) {
    return this.repo.listRunsForPull(workspaceId, prId, this.estimateCost);
  }

  /** Delete one run from the history (+ its trace). */
  async deleteRun(workspaceId: string, runId: string): Promise<boolean> {
    return this.repo.deleteAgentRun(workspaceId, runId);
  }

  /**
   * Cancel an in-flight run. Signals a live runner to stop at its next
   * checkpoint AND marks the DB row cancelled + completes the bus immediately —
   * so cancel also works for ORPHANED runs (whose background process died on a
   * server restart) where signalling alone would do nothing.
   */
  async cancelRun(runId: string): Promise<void> {
    this.publish(runId, 'info', 'Cancellation requested — stopping…');
    this.deps.runBus.cancel(runId);
    await this.repo.cancelRunIfRunning(runId);
    this.deps.runBus.complete(runId);
  }

  /** Reap runs left 'running' by a previous (now-dead) process. Called on boot. */
  async reapStaleRuns(): Promise<number> {
    return this.repo.reapStaleRunningRuns();
  }

  /**
   * Run a review for each target agent. Each agent gets its own runId
   * (= agent_runs.id) created up-front so the SSE route can be subscribed
   * before/while the run progresses. A partial failure in one agent does not
   * abort the others.
   */
  async runReview(
    workspaceId: string,
    prId: string,
    targets: AgentRow[],
    logger?: Logger,
    opts: { multi?: boolean } = {},
  ): Promise<{
    runs: { run_id: string; agent_id: string; agent_name: string }[];
    reviews: ReviewDto[];
    multi_agent_run_id?: string;
  }> {
    const pull = await this.repo.getPull(workspaceId, prId);
    if (!pull) throw new NotFoundError('Pull request not found');
    const repo = await this.repo.getRepo(pull.repoId);
    if (!repo) throw new NotFoundError('Repo not found');

    // Create the agent_run rows up front so a runId is available IMMEDIATELY —
    // the client persists these in global state and subscribes to the SSE
    // stream. The actual (slow) review runs in the background below.
    const runs: { run_id: string; agent_id: string; agent_name: string }[] = [];
    const jobs: { agent: AgentRow; runId: string }[] = [];
    let multiAgentRunId: string | undefined;
    if (opts.multi) {
      // One transaction: the multi_agent_runs row + every agent run (batch_id = its id).
      const created = await this.repo.createMultiRun({
        workspaceId,
        prId,
        agents: targets.map((a) => ({ agentId: a.id, provider: a.provider, model: a.model })),
      });
      multiAgentRunId = created.multiRunId;
      targets.forEach((agent, i) => {
        const runId = created.runIds[i]!;
        runs.push({ run_id: runId, agent_id: agent.id, agent_name: agent.name });
        jobs.push({ agent, runId });
      });
    } else {
      // One id per request = one review round (the PR list/overview show the
      // latest round's summed cost).
      const batchId = randomUUID();
      for (const agent of targets) {
        const runId = await this.repo.createAgentRun({
          workspaceId,
          agentId: agent.id,
          prId,
          provider: agent.provider,
          model: agent.model,
          batchId,
        });
        runs.push({ run_id: runId, agent_id: agent.id, agent_name: agent.name });
        jobs.push({ agent, runId });
      }
    }

    // Fire-and-forget: the HTTP response returns now with the runIds; reviews
    // are persisted as each agent finishes and the client refetches on SSE done.
    void this.executor.executeRuns(workspaceId, pull, repo, jobs, logger).catch((err) => {
      logger?.error({ prId, err: (err as Error).message }, 'review: background execution crashed');
    });

    return { runs, reviews: [], ...(multiAgentRunId ? { multi_agent_run_id: multiAgentRunId } : {}) };
  }

  private publish(runId: string, kind: RunEventKind, msg: string, data?: unknown) {
    return this.deps.runBus.publish(runId, kind, msg, data);
  }

  // ===========================================================================
  // Finding actions
  // ===========================================================================

  async actOnFinding(
    workspaceId: string,
    findingId: string,
    action: FindingActionKind,
  ): Promise<{ finding: ReviewDtoFinding }> {
    return actOnFindingImpl(this.repo, workspaceId, findingId, action);
  }

  // ===========================================================================
  // Reads
  // ===========================================================================

  async reviewsForPull(workspaceId: string, prId: string): Promise<ReviewDto[]> {
    const pull = await this.repo.getPull(workspaceId, prId);
    if (!pull) throw new NotFoundError('Pull request not found');
    const rows = await this.repo.reviewsForPull(prId);
    const names = new Map<string, string>();
    for (const { review } of rows) {
      if (review.agentId && !names.has(review.agentId)) {
        const a = await this.agents.getById(workspaceId, review.agentId);
        if (a) names.set(review.agentId, a.name);
      }
    }
    return rows.map(({ review, findings }) =>
      reviewToDto(review, findings, review.agentId ? names.get(review.agentId) : null),
    );
  }

  /**
   * Run trace. Traces persisted before cost tracking carry no `stats.cost_usd`;
   * back-fill it from the run row (stored cost, else tokens x price).
   */
  async getRunTrace(runId: string): Promise<RunTrace | undefined> {
    const trace = await this.repo.getRunTrace(runId);
    if (!trace || trace.stats.cost_usd != null) return trace;
    const usage = await this.repo.getRunUsage(runId);
    const cost = usage ? runCost(usage, this.estimateCost) : null;
    return { ...trace, stats: { ...trace.stats, cost_usd: cost } };
  }
}
