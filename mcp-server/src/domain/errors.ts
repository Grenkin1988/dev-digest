/**
 * Tool-facing errors. Every message names a next step (a tool, a command or a UI
 * action) — "an error leads somewhere". Texts are pinned by tests; change them
 * together with the plan (docs/plans/2026-11-30-devdigest-mcp-server.md, Tool table).
 */
import { LIMITS, WEB_UI_URL } from '../constants.js';

/** A failure the model should see as `isError: true` with this exact text. */
export class ToolError extends Error {
  override readonly name = 'ToolError';
}

export type ApiFailureKind = 'unreachable' | 'http' | 'invalid_response';

/** Raised by the HTTP adapter; mapped to a ToolError by `apiFailureToToolError`. */
export class ApiFailure extends Error {
  override readonly name = 'ApiFailure';
  constructor(
    readonly kind: ApiFailureKind,
    message: string,
    readonly baseUrl: string,
    readonly status?: number,
    readonly code?: string,
  ) {
    super(message);
  }
}

const listNames = (names: readonly string[]): string => {
  if (names.length === 0) return 'none';
  const shown = names.slice(0, LIMITS.namesInError);
  const more = names.length - shown.length;
  return shown.join(', ') + (more > 0 ? `, … (+${more} more)` : '');
};

export const messages = {
  unreachable: (baseUrl: string) =>
    `DevDigest API is not reachable at ${baseUrl}. Start it with ./scripts/dev.sh from the repo root, then retry.`,
  badRepo: (value: string) => `repo must be "owner/name" (e.g. acme/payments-api); got "${value}".`,
  repoNotConnected: (repo: string, available: readonly string[]) =>
    `Repo "${repo}" is not connected in DevDigest. Available repos: ${listNames(available)}. Add it in the web UI (${WEB_UI_URL}) first.`,
  badPr: (value: string) => `pr must be a PR number (482), "#482" or a GitHub PR URL; got "${value}".`,
  prUrlMismatch: (urlRepo: string, repo: string) => `pr URL points to ${urlRepo}, but repo is ${repo}. Use one repo.`,
  prNotFound: (n: number, repo: string) =>
    `PR #${n} not found in ${repo} (not on GitHub or not synced yet). Check the number, or open the repo in the web UI to sync pull requests.`,
  agentNotFound: (agent: string, names: readonly string[]) =>
    `Agent "${agent}" not found. Call list_agents (available: ${listNames(names)}).`,
  agentAmbiguous: (agent: string, matches: readonly { id: string; name: string }[]) =>
    `Agent name "${agent}" matches ${matches.length} agents. Pass the id instead: ${matches.map((m) => `${m.name} (${m.id})`).join(', ')}.`,
  noReview: (repo: string, n: number, agent?: string, activeRunId?: string) =>
    `No finished review for ${repo}#${n}${agent ? ` by ${agent}` : ''}. Call run_agent_on_pr to start one.` +
    (activeRunId ? ` A run is in progress (run_id ${activeRunId}); call get_findings in a minute.` : ''),
  runUnknown: (runId: string, repo: string, n: number) =>
    `Run ${runId} not found for ${repo}#${n}. Omit run_id to get the latest review.`,
  runVanished: (runId: string, repo: string, n: number) =>
    `Run ${runId} disappeared from the run history of ${repo}#${n} before it finished (it may have been deleted in the web UI). Call get_findings for this PR in a minute, or retry run_agent_on_pr.`,
  allRunsWithRunId: () =>
    'all_runs and run_id cannot be combined. Drop run_id to compare every run, or drop all_runs to read one run.',
  runStillRunning: (runId: string) => `Run ${runId} is still running. Call get_findings again in a minute.`,
  runFailed: (runId: string, error: string | null) =>
    `Run ${runId} failed: ${error ?? 'unknown reason'}. See the run's Live Log in the web UI; fix the cause (e.g. an LLM key in Settings, or a repo that is not cloned) and retry run_agent_on_pr.`,
  runCancelled: (runId: string) => `Run ${runId} was cancelled. Start a new one with run_agent_on_pr.`,
  reviewMissing: (runId: string) =>
    `Run ${runId} finished but its review was not found. Call get_findings with run_id in a minute.`,
  reviewNotStarted: () =>
    'DevDigest did not start a review run. Call list_agents to check the agent is configured, then retry run_agent_on_pr.',
  rateLimited: () => 'DevDigest rate limit hit (review starts: 10/min). Wait a minute and retry.',
  rejected: (message: string) =>
    `DevDigest rejected the request: ${message}. Check the arguments (call list_agents for valid agents) and retry.`,
  notFound: (message: string) =>
    `DevDigest API returned 404: ${message}. Check repo, pr and agent (call list_agents for valid agents).`,
  serverError: (status: number, message: string) =>
    `DevDigest API error ${status}: ${message}. Check the API terminal log; on a fresh DB run "cd server && pnpm db:migrate && pnpm db:seed".`,
  forbidden: (code: string) =>
    `DevDigest API refused the request (${code}). Use DEVDIGEST_API_URL=http://127.0.0.1:3001.`,
  invalidResponse: (detail: string) =>
    `DevDigest API returned an unexpected response (${detail}). The API and devdigest-mcp may be out of sync; update mcp-server/src/api/schemas.ts.`,
} as const;

/** Generic mapping for API failures that need no tool-specific context. */
export function apiFailureToToolError(err: ApiFailure): ToolError {
  if (err.kind === 'unreachable') return new ToolError(messages.unreachable(err.baseUrl));
  if (err.kind === 'invalid_response') return new ToolError(messages.invalidResponse(err.message));
  const status = err.status ?? 0;
  if (status === 429) return new ToolError(messages.rateLimited());
  if (status === 403 && (err.code === 'forbidden_host' || err.code === 'forbidden_origin')) {
    return new ToolError(messages.forbidden(err.code));
  }
  if (status === 404) return new ToolError(messages.notFound(err.message));
  if (status >= 500) return new ToolError(messages.serverError(status, err.message));
  return new ToolError(messages.rejected(err.message));
}
