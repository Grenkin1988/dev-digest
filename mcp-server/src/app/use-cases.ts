/**
 * One use-case per tool: resolve the flat arguments, call the API through the
 * port, and format a concise result. Protocol-agnostic (no MCP SDK here).
 * Expected failures are thrown as ToolError; API failures surface as ApiFailure
 * and are mapped at the tool boundary unless a use-case needs context.
 */
import { LIMITS, type ConventionStatusFilter, type ResponseFormat, type Severity } from '../constants.js';
import { ApiFailure, messages, ToolError } from '../domain/errors.js';
import {
  buildBlastResult,
  buildConventionsResult,
  buildReviewResult,
  pickReview,
  reviewsByRun,
  truncate,
  withAllRuns,
} from '../domain/format.js';
import { checkPrRepo, matchAgent, matchRepo, parsePr, parseRepo, type ParsedRepo } from '../domain/resolve.js';
import type {
  AgentInfo,
  AgentOut,
  BlastResult,
  ConventionsResult,
  PullRef,
  RepoRef,
  ReviewRecord,
  ReviewResult,
} from '../domain/types.js';
import type { ToolDeps } from './ports.js';
import { waitForRun } from './wait.js';

// ---- shared resolution ----------------------------------------------------

interface ResolvedPr {
  repo: RepoRef;
  pull: PullRef;
}

async function resolveRepo(deps: ToolDeps, input: string, signal?: AbortSignal): Promise<{ parsed: ParsedRepo; repo: RepoRef }> {
  const parsed = parseRepo(input);
  const repo = matchRepo(await deps.api.listRepos(signal), parsed);
  return { parsed, repo };
}

async function resolvePr(deps: ToolDeps, repoInput: string, prInput: number | string, signal?: AbortSignal): Promise<ResolvedPr> {
  const parsedPr = parsePr(prInput);
  const { parsed, repo } = await resolveRepo(deps, repoInput, signal);
  checkPrRepo(parsedPr, parsed);
  try {
    const pull = await deps.api.pullByNumber(repo.id, parsedPr.number, signal);
    return { repo, pull };
  } catch (err) {
    if (err instanceof ApiFailure && err.status === 404) {
      throw new ToolError(messages.prNotFound(parsedPr.number, repo.full_name));
    }
    throw err;
  }
}

async function resolveAgent(deps: ToolDeps, input: string, signal?: AbortSignal): Promise<AgentInfo> {
  return matchAgent(await deps.api.listAgents(signal), input);
}

// ---- list_agents ------------------------------------------------------------

export interface ListAgentsResult {
  agents: AgentOut[];
  hint: string;
}

export async function listAgents(deps: ToolDeps, signal?: AbortSignal): Promise<ListAgentsResult> {
  const agents = await deps.api.listAgents(signal);
  return {
    agents: agents.map(({ id, name, model, enabled, description }) => ({
      id,
      name,
      model,
      enabled,
      description: description ? truncate(description, LIMITS.agentDescriptionMax) : null,
    })),
    hint:
      agents.length === 0
        ? 'No agents configured. Create one in the web UI (Agents page).'
        : 'Pass name or id as `agent` to run_agent_on_pr / get_findings.',
  };
}

// ---- run_agent_on_pr --------------------------------------------------------

export interface RunAgentArgs {
  repo: string;
  pr: number | string;
  agent: string;
}

export type RunAgentResult =
  | ({ status: 'done'; cost_usd: number | null; duration_ms: number | null } & ReviewResult & { run_id: string; agent: string })
  | { status: 'running'; run_id: string; agent: string; repo: string; pr: number; waited_s: number; hint: string };

export async function runAgentOnPr(deps: ToolDeps, args: RunAgentArgs, signal?: AbortSignal): Promise<RunAgentResult> {
  const { repo, pull } = await resolvePr(deps, args.repo, args.pr, signal);
  const agent = await resolveAgent(deps, args.agent, signal);

  const started = await deps.api.startReview(pull.id, agent.id, signal);
  const runId = started.find((r) => r.agent_id === agent.id)?.run_id ?? started[0]?.run_id;
  if (!runId) throw new ToolError(messages.reviewNotStarted());

  const outcome = await waitForRun(deps.api, pull.id, runId, {
    timeoutMs: deps.settings.waitMs,
    intervalMs: deps.settings.pollMs,
    sleep: deps.sleep,
    now: deps.now,
    ...(signal ? { signal } : {}),
  });

  switch (outcome.status) {
    case 'running':
      return {
        status: 'running',
        run_id: runId,
        agent: agent.name,
        repo: repo.full_name,
        pr: pull.number,
        waited_s: Math.round(outcome.waitedMs / 1000),
        hint: `The review is still running on the server. Call get_findings in a minute with run_id="${runId}".`,
      };
    case 'missing':
      throw new ToolError(messages.runVanished(runId, repo.full_name, pull.number));
    case 'failed':
      throw new ToolError(messages.runFailed(runId, outcome.run.error));
    case 'cancelled':
      throw new ToolError(messages.runCancelled(runId));
    case 'done': {
      // The review row is written before the run is marked done
      // (server/src/modules/reviews/run-executor.ts:252 → :278), so one extra poll is enough.
      let review = pickReview(await deps.api.listReviews(pull.id, signal), { runId });
      if (!review) {
        await deps.sleep(deps.settings.pollMs, signal);
        review = pickReview(await deps.api.listReviews(pull.id, signal), { runId });
      }
      if (!review) throw new ToolError(messages.reviewMissing(runId));

      const result = buildReviewResult(
        review,
        { repo: repo.full_name, pr: pull.number, agentName: agent.name },
        { limit: LIMITS.findingsDefault, format: 'concise' },
      );
      return {
        status: 'done',
        ...result,
        run_id: runId,
        agent: result.agent ?? agent.name,
        cost_usd: outcome.run.cost_usd,
        duration_ms: outcome.run.duration_ms,
        hint:
          result.hint ??
          `Call get_findings with run_id="${runId}" and response_format="detailed" for rationale and suggestions.`,
      };
    }
  }
}

// ---- get_findings -----------------------------------------------------------

export interface GetFindingsArgs {
  repo: string;
  pr: number | string;
  agent?: string;
  run_id?: string;
  /** List every finished run (newest first) in `runs[]`. Not combinable with run_id. */
  all_runs?: boolean;
  severity?: Severity;
  limit?: number;
  response_format?: ResponseFormat;
}

export async function getFindings(deps: ToolDeps, args: GetFindingsArgs, signal?: AbortSignal): Promise<ReviewResult> {
  if (args.all_runs && args.run_id) throw new ToolError(messages.allRunsWithRunId());
  const { repo, pull } = await resolvePr(deps, args.repo, args.pr, signal);
  const agent = args.agent ? await resolveAgent(deps, args.agent, signal) : undefined;

  if (args.run_id) {
    const run = (await deps.api.listRuns(pull.id, signal)).find((r) => r.run_id === args.run_id);
    if (!run) throw new ToolError(messages.runUnknown(args.run_id, repo.full_name, pull.number));
    if (run.status === 'failed') throw new ToolError(messages.runFailed(run.run_id, run.error));
    if (run.status === 'cancelled') throw new ToolError(messages.runCancelled(run.run_id));
    if (run.status !== 'done') throw new ToolError(messages.runStillRunning(run.run_id));
  }

  const reviews: ReviewRecord[] = await deps.api.listReviews(pull.id, signal);
  const review = pickReview(reviews, {
    ...(args.run_id ? { runId: args.run_id } : {}),
    ...(agent ? { agentId: agent.id } : {}),
  });

  if (!review) {
    if (args.run_id) throw new ToolError(messages.reviewMissing(args.run_id));
    const active = (await deps.api.activeRuns(pull.id, signal)).find((r) => !agent || r.agent_id === agent.id);
    throw new ToolError(messages.noReview(repo.full_name, pull.number, agent?.name, active?.run_id));
  }

  const ctx = { repo: repo.full_name, pr: pull.number, agentName: agent?.name ?? null };
  const result = buildReviewResult(review, ctx, {
    ...(args.severity ? { severity: args.severity } : {}),
    limit: args.limit ?? LIMITS.findingsDefault,
    format: args.response_format ?? 'concise',
  });
  if (!args.all_runs) return result;
  return withAllRuns(result, reviewsByRun(reviews, agent ? { agentId: agent.id } : {}), ctx, {
    ...(args.severity ? { severity: args.severity } : {}),
  });
}

// ---- get_conventions --------------------------------------------------------

export interface GetConventionsArgs {
  repo: string;
  status?: ConventionStatusFilter;
  limit?: number;
}

export async function getConventions(deps: ToolDeps, args: GetConventionsArgs, signal?: AbortSignal): Promise<ConventionsResult> {
  const { repo } = await resolveRepo(deps, args.repo, signal);
  const list = await deps.api.listConventions(repo.id, signal);
  return buildConventionsResult(repo.full_name, list, args.status ?? 'accepted', args.limit ?? LIMITS.conventionsDefault);
}

// ---- get_blast_radius ---------------------------------------------------------

export interface GetBlastRadiusArgs {
  repo: string;
  pr: number | string;
}

/** Same map as the web Overview card: resolve the PR, read GET /pulls/:id/blast, compact it. */
export async function getBlastRadius(
  deps: ToolDeps,
  args: GetBlastRadiusArgs,
  signal?: AbortSignal,
): Promise<BlastResult> {
  const { repo, pull } = await resolvePr(deps, args.repo, args.pr, signal);
  const record = await deps.api.getBlast(pull.id, signal);
  return buildBlastResult(record, { repo: repo.full_name, pr: pull.number });
}
