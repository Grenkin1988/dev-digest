import { describe, expect, it } from 'vitest';
import { getBlastRadius, getConventions, getFindings, listAgents, runAgentOnPr } from '../src/app/use-cases.js';
import { LIMITS } from '../src/constants.js';
import { ApiFailure, ToolError } from '../src/domain/errors.js';
import { AGENT_SEC, AGENT_GEN, deps, fakeApi, finding, review, run, RUN_ID } from './helpers.js';

const rejects = async (p: Promise<unknown>): Promise<string> => {
  try {
    await p;
  } catch (e) {
    expect(e).toBeInstanceOf(ToolError);
    return (e as Error).message;
  }
  throw new Error('did not reject');
};

const base = { repo: 'acme/payments-api', pr: 482 };

describe('listAgents', () => {
  it('returns id/name/model/enabled (disabled agents included) and a hint', async () => {
    const out = await listAgents(deps(fakeApi()));
    expect(out.agents.map((a) => [a.name, a.enabled])).toEqual([
      ['Security Reviewer', true],
      ['General Reviewer', false],
    ]);
    expect(out.hint).toContain('run_agent_on_pr');
  });

  it('passes description through, truncates it to agentDescriptionMax, and returns null when missing or empty', async () => {
    const long = 'd'.repeat(LIMITS.agentDescriptionMax + 50);
    const api = fakeApi({
      listAgents: async () => [
        { id: 'a1', name: 'Short', model: 'm', enabled: true, description: 'Finds N+1 queries.' },
        { id: 'a2', name: 'Long', model: 'm', enabled: true, description: long },
        { id: 'a3', name: 'Missing', model: 'm', enabled: true },
        { id: 'a4', name: 'Empty', model: 'm', enabled: true, description: '' },
        { id: 'a5', name: 'Null', model: 'm', enabled: true, description: null },
      ],
    });
    const byName = Object.fromEntries((await listAgents(deps(api))).agents.map((a) => [a.name, a.description]));
    expect(byName.Short).toBe('Finds N+1 queries.');
    expect(byName.Long).toHaveLength(LIMITS.agentDescriptionMax);
    expect(byName.Long?.endsWith('…')).toBe(true);
    expect([byName.Missing, byName.Empty, byName.Null]).toEqual([null, null, null]);
  });
});

describe('runAgentOnPr', () => {
  const args = { ...base, agent: 'Security Reviewer' };
  const doneReview = review({
    run_id: RUN_ID,
    agent_id: AGENT_SEC,
    findings: [finding({ severity: 'CRITICAL' }), finding({ dismissed_at: 'x' })],
  });

  it('calls the API in the planned order and returns the done result', async () => {
    const api = fakeApi({ listReviews: async () => [doneReview] });
    const out = await runAgentOnPr(deps(api), args);
    expect(api.calls).toEqual(['listRepos', 'pullByNumber', 'listAgents', 'startReview', 'listRuns', 'listReviews']);
    expect(out).toMatchObject({
      status: 'done',
      run_id: RUN_ID,
      agent: 'Security Reviewer',
      repo: 'acme/payments-api',
      pr: 482,
      cost_usd: 0.01,
      duration_ms: 4000,
      total: 1,
    });
  });

  it('does not refuse a disabled agent (D3)', async () => {
    const api = fakeApi({
      startReview: async (_p, agentId) => [{ run_id: RUN_ID, agent_id: agentId, agent_name: 'General Reviewer' }],
      listReviews: async () => [{ ...doneReview, agent_id: AGENT_GEN }],
    });
    const out = await runAgentOnPr(deps(api), { ...base, agent: AGENT_GEN });
    expect(out.status).toBe('done');
  });

  it('returns running + run_id + hint at the wait limit and never cancels', async () => {
    const api = fakeApi({ listRuns: async () => [run({ status: 'running' })] });
    const d = deps(api, { waitMs: 6000, pollMs: 3000 });
    const out = await runAgentOnPr(d, args);
    expect(out).toMatchObject({ status: 'running', run_id: RUN_ID, waited_s: 6 });
    if (out.status === 'running') {
      expect(out.hint).toBe(
        `The review is still running on the server. Call get_findings in a minute with run_id="${RUN_ID}".`,
      );
    }
    expect(api.calls).not.toContain('listReviews');
    expect(Object.keys(api).filter((k) => /cancel/i.test(k))).toEqual([]);
  });

  it('does one extra poll when done but the review is missing, then succeeds', async () => {
    let n = 0;
    const api = fakeApi({ listReviews: async () => (++n === 1 ? [] : [doneReview]) });
    const d = deps(api);
    const out = await runAgentOnPr(d, args);
    expect(out.status).toBe('done');
    expect(api.calls.filter((c) => c === 'listReviews')).toHaveLength(2);
    expect(d.sleeps).toHaveLength(1);
  });

  it('errors when the review is still missing after the extra poll', async () => {
    const api = fakeApi({ listReviews: async () => [] });
    expect(await rejects(runAgentOnPr(deps(api), args))).toBe(
      `Run ${RUN_ID} finished but its review was not found. Call get_findings with run_id in a minute.`,
    );
    expect(api.calls.filter((c) => c === 'listReviews')).toHaveLength(2);
  });

  it('a run that vanishes from the history points to get_findings / a retry, not to run_id', async () => {
    const api = fakeApi({ listRuns: async () => [] });
    const msg = await rejects(runAgentOnPr(deps(api), args));
    expect(msg).toBe(
      `Run ${RUN_ID} disappeared from the run history of acme/payments-api#482 before it finished (it may have been deleted in the web UI). Call get_findings for this PR in a minute, or retry run_agent_on_pr.`,
    );
    expect(msg).not.toContain('Omit run_id');
  });

  it('failed run gives the failure text with the server error', async () => {
    const api = fakeApi({ listRuns: async () => [run({ status: 'failed', error: 'repo not cloned' })] });
    expect(await rejects(runAgentOnPr(deps(api), args))).toContain(`Run ${RUN_ID} failed: repo not cloned.`);
  });

  it('cancelled run gives the cancelled text', async () => {
    const api = fakeApi({ listRuns: async () => [run({ status: 'cancelled' })] });
    expect(await rejects(runAgentOnPr(deps(api), args))).toBe(
      `Run ${RUN_ID} was cancelled. Start a new one with run_agent_on_pr.`,
    );
  });

  it('unknown agent stops before starting a review', async () => {
    const api = fakeApi();
    expect(await rejects(runAgentOnPr(deps(api), { ...base, agent: 'zzz' }))).toContain('Call list_agents (available:');
    expect(api.calls).not.toContain('startReview');
  });

  it('PR 404 becomes the PR-not-found text', async () => {
    const api = fakeApi({
      pullByNumber: async () => {
        throw new ApiFailure('http', 'Pull request not found', 'http://x', 404);
      },
    });
    expect(await rejects(runAgentOnPr(deps(api), args))).toBe(
      'PR #482 not found in acme/payments-api (not on GitHub or not synced yet). Check the number, or open the repo in the web UI to sync pull requests.',
    );
  });

  it('empty startReview result is an error', async () => {
    const api = fakeApi({ startReview: async () => [] });
    expect(await rejects(runAgentOnPr(deps(api), args))).toContain('did not start a review run');
  });

  it('unconnected repo lists the available repos', async () => {
    expect(await rejects(runAgentOnPr(deps(fakeApi()), { ...args, repo: 'x/y' }))).toContain(
      'Available repos: acme/payments-api.',
    );
  });
});

describe('getFindings', () => {
  const r1 = review({
    id: 'old',
    created_at: '2026-01-01T00:00:00Z',
    agent_id: AGENT_GEN,
    run_id: null,
    findings: [finding({ title: 'old' })],
  });
  const r2 = review({
    id: 'new',
    created_at: '2026-02-01T00:00:00Z',
    agent_id: AGENT_SEC,
    run_id: RUN_ID,
    findings: [finding({ title: 'new', severity: 'CRITICAL' }), finding({ title: 'dismissed', dismissed_at: 'x' })],
  });
  const summaryRow = review({ id: 's', kind: 'summary', created_at: '2026-03-01T00:00:00Z' });

  it('defaults to the latest kind=review, excluding dismissed, with minimal API calls', async () => {
    const api = fakeApi({ listReviews: async () => [summaryRow, r2, r1] });
    const out = await getFindings(deps(api), base);
    expect(out.findings.map((f) => f.title)).toEqual(['new']);
    expect(out.total).toBe(1);
    expect(api.calls).toEqual(['listRepos', 'pullByNumber', 'listReviews']);
  });

  it('seed-like review without agent/run id reports agent null', async () => {
    const api = fakeApi({ listReviews: async () => [r1] });
    expect((await getFindings(deps(api), base)).run_id).toBeNull();
  });

  it('agent filter picks that agent\'s review', async () => {
    const api = fakeApi({ listReviews: async () => [r2, r1] });
    const out = await getFindings(deps(api), { ...base, agent: 'General Reviewer' });
    expect(out.findings.map((f) => f.title)).toEqual(['old']);
    expect(api.calls).toContain('listAgents');
  });

  it('run_id path returns that run\'s review when done', async () => {
    const api = fakeApi({ listReviews: async () => [r2, r1] });
    const out = await getFindings(deps(api), { ...base, run_id: RUN_ID });
    expect(out.run_id).toBe(RUN_ID);
    expect(api.calls).toContain('listRuns');
  });

  it.each([
    ['running', `Run ${RUN_ID} is still running. Call get_findings again in a minute.`],
    ['cancelled', `Run ${RUN_ID} was cancelled. Start a new one with run_agent_on_pr.`],
  ])('run_id with status %s errors', async (status, text) => {
    const api = fakeApi({ listRuns: async () => [run({ status })] });
    expect(await rejects(getFindings(deps(api), { ...base, run_id: RUN_ID }))).toBe(text);
  });

  it('run_id of a failed run shows the failure', async () => {
    const api = fakeApi({ listRuns: async () => [run({ status: 'failed', error: 'no key' })] });
    expect(await rejects(getFindings(deps(api), { ...base, run_id: RUN_ID }))).toContain('failed: no key.');
  });

  it('unknown run_id says to omit it', async () => {
    const api = fakeApi({ listRuns: async () => [] });
    expect(await rejects(getFindings(deps(api), { ...base, run_id: RUN_ID }))).toBe(
      `Run ${RUN_ID} not found for acme/payments-api#482. Omit run_id to get the latest review.`,
    );
  });

  it('done run whose review is absent gives reviewMissing', async () => {
    const api = fakeApi({ listReviews: async () => [r1] });
    expect(await rejects(getFindings(deps(api), { ...base, run_id: RUN_ID }))).toContain('finished but its review was not found');
  });

  it('empty path: no review points to run_agent_on_pr', async () => {
    const api = fakeApi({ listReviews: async () => [] });
    expect(await rejects(getFindings(deps(api), base))).toBe(
      'No finished review for acme/payments-api#482. Call run_agent_on_pr to start one.',
    );
    expect(api.calls).toContain('activeRuns');
  });

  it('empty path with an active run appends its run_id; agent name is included', async () => {
    const api = fakeApi({
      listReviews: async () => [],
      activeRuns: async () => [{ run_id: 'run-x', agent_id: AGENT_SEC, agent_name: 'Security Reviewer' }],
    });
    expect(await rejects(getFindings(deps(api), { ...base, agent: AGENT_SEC }))).toBe(
      'No finished review for acme/payments-api#482 by Security Reviewer. Call run_agent_on_pr to start one. A run is in progress (run_id run-x); call get_findings in a minute.',
    );
  });

  it('an active run of another agent is ignored when filtering by agent', async () => {
    const api = fakeApi({
      listReviews: async () => [],
      activeRuns: async () => [{ run_id: 'run-x', agent_id: AGENT_GEN, agent_name: 'General Reviewer' }],
    });
    expect(await rejects(getFindings(deps(api), { ...base, agent: AGENT_SEC }))).not.toContain('run-x');
  });

  it('applies severity, limit and response_format', async () => {
    const api = fakeApi({
      listReviews: async () => [
        review({
          findings: [finding({ severity: 'CRITICAL' }), finding({ severity: 'WARNING' }), finding({ severity: 'SUGGESTION' })],
        }),
      ],
    });
    const out = await getFindings(deps(api), { ...base, severity: 'WARNING', limit: 1, response_format: 'detailed' });
    expect(out.total).toBe(3);
    expect(out.returned).toBe(1);
    expect(out.findings[0]).toHaveProperty('rationale');
  });

  describe('all_runs', () => {
    const sec1 = review({
      id: 'sec1',
      created_at: '2026-01-01T00:00:00Z',
      agent_id: AGENT_SEC,
      agent_name: 'Security Reviewer',
      run_id: 'run-sec1',
      findings: [finding({ title: 'sec1-crit', severity: 'CRITICAL' }), finding({ title: 'sec1-sug', severity: 'SUGGESTION' })],
    });
    const gen = review({
      id: 'gen',
      created_at: '2026-02-01T00:00:00Z',
      agent_id: AGENT_GEN,
      agent_name: 'General Reviewer',
      run_id: 'run-gen',
      findings: [finding({ title: 'gen-warn', severity: 'WARNING' })],
    });
    const sec2 = review({
      id: 'sec2',
      created_at: '2026-03-01T00:00:00Z',
      agent_id: AGENT_SEC,
      agent_name: 'Security Reviewer',
      run_id: 'run-sec2',
      findings: [finding({ title: 'sec2-warn', severity: 'WARNING' })],
    });
    const rows = [sec1, summaryRow, sec2, gen];

    it('lists every review run newest first and leaves the top level as the latest review', async () => {
      const api = fakeApi({ listReviews: async () => rows });
      const out = await getFindings(deps(api), { ...base, all_runs: true });
      expect(out.runs?.map((r) => r.run_id)).toEqual(['run-sec2', 'run-gen', 'run-sec1']);
      expect(out.run_id).toBe('run-sec2');
      expect(out.findings.map((f) => f.title)).toEqual(['sec2-warn']);
      expect(api.calls).toEqual(['listRepos', 'pullByNumber', 'listReviews']);
    });

    it('without all_runs there is no runs[]', async () => {
      const api = fakeApi({ listReviews: async () => rows });
      expect((await getFindings(deps(api), base)).runs).toBeUndefined();
    });

    it('applies the agent filter to runs[] and to the top level', async () => {
      const api = fakeApi({ listReviews: async () => rows });
      const out = await getFindings(deps(api), { ...base, all_runs: true, agent: 'Security Reviewer' });
      expect(out.runs?.map((r) => r.run_id)).toEqual(['run-sec2', 'run-sec1']);
    });

    it('applies the severity filter to runs[]', async () => {
      const api = fakeApi({ listReviews: async () => rows });
      const out = await getFindings(deps(api), { ...base, all_runs: true, severity: 'WARNING' });
      const titles = Object.fromEntries((out.runs ?? []).map((r) => [r.run_id, r.findings.map((f) => f.title)]));
      expect(titles).toEqual({ 'run-sec2': ['sec2-warn'], 'run-gen': ['gen-warn'], 'run-sec1': ['sec1-crit'] });
    });

    it('all_runs together with run_id errors before any API call', async () => {
      const api = fakeApi({ listReviews: async () => rows });
      expect(await rejects(getFindings(deps(api), { ...base, all_runs: true, run_id: RUN_ID }))).toBe(
        'all_runs and run_id cannot be combined. Drop run_id to compare every run, or drop all_runs to read one run.',
      );
      expect(api.calls).toEqual([]);
    });
  });

  it('URL pr for another repo fails before any PR lookup', async () => {
    const api = fakeApi();
    expect(await rejects(getFindings(deps(api), { repo: 'acme/payments-api', pr: 'https://github.com/o/r/pull/3' }))).toContain(
      'pr URL points to o/r',
    );
    expect(api.calls).not.toContain('pullByNumber');
  });
});

describe('getConventions', () => {
  const list = {
    last_scan_at: 'ts',
    conventions: [
      { rule: 'A', status: 'accepted', category: 'c', evidence_path: 'a.ts', confidence: 0.4 },
      { rule: 'B', status: 'pending', category: 'c', evidence_path: 'b.ts', confidence: 0.9 },
      { rule: 'C', status: 'accepted', category: 'c', evidence_path: 'c.ts', confidence: 0.8 },
    ],
  };
  const api = () => fakeApi({ listConventions: async () => list });

  it('defaults to accepted', async () => {
    const out = await getConventions(deps(api()), { repo: 'acme/payments-api' });
    expect(out.status).toBe('accepted');
    expect(out.conventions.map((c) => c.rule)).toEqual(['C', 'A']);
    expect(out.repo).toBe('acme/payments-api');
  });

  it('all and status filters', async () => {
    expect((await getConventions(deps(api()), { repo: 'acme/payments-api', status: 'all' })).total).toBe(3);
    expect((await getConventions(deps(api()), { repo: 'acme/payments-api', status: 'pending' })).conventions[0]?.rule).toBe('B');
  });

  it('respects limit', async () => {
    const out = await getConventions(deps(api()), { repo: 'acme/payments-api', status: 'all', limit: 2 });
    expect(out).toMatchObject({ returned: 2, total: 3, truncated: true });
  });

  it('empty result resolves (not an error) with total 0 and a hint', async () => {
    const empty = fakeApi({ listConventions: async () => ({ conventions: [], last_scan_at: null }) });
    const out = await getConventions(deps(empty), { repo: 'acme/payments-api' });
    expect(out.total).toBe(0);
    expect(out.hint).toContain('No accepted conventions yet');
  });

  it('only the repo list and conventions are fetched', async () => {
    const a = api();
    await getConventions(deps(a), { repo: 'acme/payments-api' });
    expect(a.calls).toEqual(['listRepos', 'listConventions']);
  });
});




describe('getBlastRadius', () => {
  it('resolves the PR like get_findings and reads getBlast(pull.id) once', async () => {
    const api = fakeApi();
    const out = await getBlastRadius(deps(api), base);
    expect(api.calls).toEqual(['listRepos', 'pullByNumber', 'getBlast']);
    expect(out).toMatchObject({ repo: 'acme/payments-api', pr: 482, degraded: false });
  });

  it('passes the resolved PR id to the API', async () => {
    const seen: string[] = [];
    const api = fakeApi({
      getBlast: async (prId) => {
        seen.push(prId);
        return fakeApi().getBlast(prId);
      },
    });
    await getBlastRadius(deps(api), base);
    expect(seen).toEqual(['pr-1']);
  });

  it('an unknown PR is the prNotFound message and never reads the blast', async () => {
    const api = fakeApi({
      pullByNumber: async () => {
        throw new ApiFailure('http', 'Pull request not found', 'http://x', 404);
      },
    });
    expect(await rejects(getBlastRadius(deps(api), base))).toContain('PR #482 not found in acme/payments-api');
    expect(api.calls).not.toContain('getBlast');
  });

  it('a degraded index names resync in the hint', async () => {
    const api = fakeApi({
      getBlast: async () => ({
        changed_symbols: [],
        downstream: [],
        summary: 's',
        degraded: true,
        reason: 'no_data',
        indexed_sha: null,
        stats: { symbols: 0, callers: 0, endpoints: 0, crons: 0 },
        other_endpoints: [],
      }),
    });
    const out = await getBlastRadius(deps(api), base);
    expect(out.degraded).toBe(true);
    expect(out.hint).toMatch(/resync/i);
    expect(out.hint).toContain('no_data');
  });
});
