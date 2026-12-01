/**
 * Driven adapter: a thin typed client over the local DevDigest REST API.
 * - `fetch` is injected (tests pass a fake).
 * - No `Origin` header is ever sent: the API treats Origin-less loopback calls as
 *   non-browser clients (server/src/platform/local-only.ts:14).
 * - Every request has its own timeout, combined with the tool call's abort signal.
 * - Responses are parsed once here; failures become `ApiFailure`.
 * Implements app/ports.ts (ApiPort) structurally.
 */
import type { z } from 'zod';
import { REQUEST_TIMEOUT_MS } from '../constants.js';
import { ApiFailure } from '../domain/errors.js';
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
import {
  ActiveRunWire,
  AgentWire,
  ApiErrorWire,
  BlastWire,
  ConventionListWire,
  PullWire,
  RepoWire,
  ReviewWire,
  RunStartedWire,
  RunWire,
} from './schemas.js';

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

const seg = (value: string | number): string => encodeURIComponent(String(value));

export class DevDigestApi {
  constructor(
    private readonly baseUrl: string,
    private readonly fetchImpl: FetchLike,
    private readonly timeoutMs: number = REQUEST_TIMEOUT_MS,
  ) {}

  listRepos(signal?: AbortSignal): Promise<RepoRef[]> {
    return this.request('GET', '/repos', RepoWire.array(), undefined, signal);
  }

  pullByNumber(repoId: string, number: number, signal?: AbortSignal): Promise<PullRef> {
    return this.request('GET', `/repos/${seg(repoId)}/pulls/by-number/${seg(number)}`, PullWire, undefined, signal);
  }

  listAgents(signal?: AbortSignal): Promise<AgentInfo[]> {
    return this.request('GET', '/agents', AgentWire.array(), undefined, signal);
  }

  async startReview(prId: string, agentId: string, signal?: AbortSignal): Promise<StartedRun[]> {
    const res = await this.request('POST', `/pulls/${seg(prId)}/review`, RunStartedWire, { agentId }, signal);
    return res.runs;
  }

  listRuns(prId: string, signal?: AbortSignal): Promise<RunInfo[]> {
    return this.request('GET', `/pulls/${seg(prId)}/runs`, RunWire.array(), undefined, signal);
  }

  activeRuns(prId: string, signal?: AbortSignal): Promise<ActiveRun[]> {
    return this.request('GET', `/pulls/${seg(prId)}/runs/active`, ActiveRunWire.array(), undefined, signal);
  }

  listReviews(prId: string, signal?: AbortSignal): Promise<ReviewRecord[]> {
    return this.request('GET', `/pulls/${seg(prId)}/reviews`, ReviewWire.array(), undefined, signal);
  }

  listConventions(repoId: string, signal?: AbortSignal): Promise<ConventionList> {
    return this.request('GET', `/repos/${seg(repoId)}/conventions`, ConventionListWire, undefined, signal);
  }

  getBlast(prId: string, signal?: AbortSignal): Promise<BlastRecord> {
    return this.request('GET', `/pulls/${seg(prId)}/blast`, BlastWire, undefined, signal);
  }

  private async request<S extends z.ZodTypeAny>(
    method: 'GET' | 'POST',
    path: string,
    schema: S,
    body: unknown,
    signal: AbortSignal | undefined,
  ): Promise<z.output<S>> {
    const timeout = AbortSignal.timeout(this.timeoutMs);
    const headers: Record<string, string> = { accept: 'application/json' };
    if (body !== undefined) headers['content-type'] = 'application/json';

    let res: Response;
    try {
      res = await this.fetchImpl(`${this.baseUrl}${path}`, {
        method,
        headers,
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
        signal: signal ? AbortSignal.any([timeout, signal]) : timeout,
      });
    } catch (err) {
      throw new ApiFailure('unreachable', err instanceof Error ? err.message : String(err), this.baseUrl);
    }

    const text = await res.text().catch(() => '');
    let json: unknown;
    try {
      json = text ? JSON.parse(text) : undefined;
    } catch {
      json = undefined;
    }

    if (!res.ok) {
      const envelope = ApiErrorWire.safeParse(json);
      const message = envelope.success ? envelope.data.error.message : res.statusText || `HTTP ${res.status}`;
      const code = envelope.success ? envelope.data.error.code : undefined;
      throw new ApiFailure('http', message, this.baseUrl, res.status, code);
    }

    const parsed = schema.safeParse(json);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      const where = issue ? `${issue.path.join('.') || '<root>'}: ${issue.message}` : 'invalid body';
      throw new ApiFailure('invalid_response', `${method} ${path} → ${where}`, this.baseUrl, res.status);
    }
    return parsed.data;
  }
}
