import { describe, expect, it } from 'vitest';
import { ApiFailure, apiFailureToToolError, messages, ToolError } from '../src/domain/errors.js';

const BASE = 'http://127.0.0.1:3001';
const map = (f: ApiFailure): string => apiFailureToToolError(f).message;

describe('apiFailureToToolError', () => {
  it('unreachable names the base URL and ./scripts/dev.sh', () => {
    expect(map(new ApiFailure('unreachable', 'ECONNREFUSED', BASE))).toBe(
      'DevDigest API is not reachable at http://127.0.0.1:3001. Start it with ./scripts/dev.sh from the repo root, then retry.',
    );
  });

  it('429 gives the rate-limit hint', () => {
    expect(map(new ApiFailure('http', 'Too many', BASE, 429))).toBe(
      'DevDigest rate limit hit (review starts: 10/min). Wait a minute and retry.',
    );
  });

  it('422 gives the rejected text with the API message', () => {
    expect(map(new ApiFailure('http', 'bad body', BASE, 422, 'validation'))).toBe(
      'DevDigest rejected the request: bad body. Check the arguments (call list_agents for valid agents) and retry.',
    );
  });

  it('5xx carries status, message and the db:seed hint', () => {
    expect(map(new ApiFailure('http', 'Internal error', BASE, 500))).toBe(
      'DevDigest API error 500: Internal error. Check the API terminal log; on a fresh DB run "cd server && pnpm db:migrate && pnpm db:seed".',
    );
  });

  it.each(['forbidden_host', 'forbidden_origin'])('403 %s tells to use the loopback URL', (code) => {
    expect(map(new ApiFailure('http', 'no', BASE, 403, code))).toBe(
      `DevDigest API refused the request (${code}). Use DEVDIGEST_API_URL=http://127.0.0.1:3001.`,
    );
  });

  it('other 403 falls back to rejected', () => {
    expect(map(new ApiFailure('http', 'nope', BASE, 403, 'other'))).toBe(
      'DevDigest rejected the request: nope. Check the arguments (call list_agents for valid agents) and retry.',
    );
  });

  it('404 points to list_agents', () => {
    expect(map(new ApiFailure('http', 'Agent not found', BASE, 404))).toContain('call list_agents');
  });

  it('invalid_response mentions schemas.ts', () => {
    expect(map(new ApiFailure('invalid_response', 'GET /x → id: Required', BASE, 200))).toContain(
      'mcp-server/src/api/schemas.ts',
    );
  });

  it('never leaks the stack', () => {
    expect(map(new ApiFailure('http', 'x', BASE, 500))).not.toContain('at ');
  });
});

describe('messages next steps', () => {
  it('agentNotFound lists names under list_agents (available: …)', () => {
    expect(messages.agentNotFound('zz', ['A', 'B'])).toBe('Agent "zz" not found. Call list_agents (available: A, B).');
  });

  it('truncates long name lists', () => {
    const names = Array.from({ length: 20 }, (_, i) => `n${i}`);
    expect(messages.agentNotFound('zz', names)).toContain('… (+5 more)');
  });

  it('noReview appends the active run only when given', () => {
    expect(messages.noReview('a/b', 3)).toBe('No finished review for a/b#3. Call run_agent_on_pr to start one.');
    expect(messages.noReview('a/b', 3, 'Sec', 'r1')).toBe(
      'No finished review for a/b#3 by Sec. Call run_agent_on_pr to start one. A run is in progress (run_id r1); call get_findings in a minute.',
    );
  });

  it('runFailed falls back to "unknown reason"', () => {
    expect(messages.runFailed('r', null)).toContain('failed: unknown reason.');
    expect(messages.runFailed('r', 'repo not cloned')).toBe(
      "Run r failed: repo not cloned. See the run's Live Log in the web UI; fix the cause (e.g. an LLM key in Settings, or a repo that is not cloned) and retry run_agent_on_pr.",
    );
  });

  it('fixed texts', () => {
    expect(messages.runCancelled('r')).toBe('Run r was cancelled. Start a new one with run_agent_on_pr.');
    expect(messages.runStillRunning('r')).toBe('Run r is still running. Call get_findings again in a minute.');
    expect(messages.runUnknown('r', 'a/b', 3)).toBe('Run r not found for a/b#3. Omit run_id to get the latest review.');
    expect(messages.reviewMissing('r')).toBe(
      'Run r finished but its review was not found. Call get_findings with run_id in a minute.',
    );
    expect(messages.prNotFound(3, 'a/b')).toBe(
      'PR #3 not found in a/b (not on GitHub or not synced yet). Check the number, or open the repo in the web UI to sync pull requests.',
    );
    expect(messages.blastNotImplemented()).toBe(
      'get_blast_radius is not implemented yet (planned for M4 homework). Use get_findings for this PR instead.',
    );
  });

  it('ToolError is an Error with its name', () => {
    const e = new ToolError('x');
    expect(e).toBeInstanceOf(Error);
    expect(e.name).toBe('ToolError');
  });
});
