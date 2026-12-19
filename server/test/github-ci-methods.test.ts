import { describe, it, expect } from 'vitest';
import { Octokit } from 'octokit';
import { strToU8, zipSync } from 'fflate';
import { OctokitGitHubClient } from '../src/adapters/github/octokit.js';

/**
 * SPEC-06 GitHub adapter methods, against real Octokit with a fake `fetch` (no network).
 * Requests are recorded so a test can assert what was sent, not only what came back.
 */
const API = 'https://api.github.com';
const REPO = { owner: 'o', name: 'r' };

interface Seen {
  method: string;
  path: string;
  query: URLSearchParams;
  body: Record<string, unknown> | undefined;
}
type Handler = (seen: Seen) => Response;

function json(body: unknown, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json', ...headers } });
}

function clientWith(routes: Record<string, Handler>) {
  const seen: Seen[] = [];
  const fetch = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const req = typeof input === 'string' || input instanceof URL ? undefined : input;
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input : input.url);
    const method = (init?.method ?? req?.method ?? 'GET').toUpperCase();
    const raw = init?.body ?? undefined;
    const entry: Seen = {
      method,
      // Octokit percent-encodes `/` inside a ref; compare the decoded path.
      path: decodeURIComponent(url.pathname),
      query: url.searchParams,
      body: typeof raw === 'string' ? (JSON.parse(raw) as Record<string, unknown>) : undefined,
    };
    seen.push(entry);
    const handler = routes[`${method} ${entry.path}`];
    return handler ? handler(entry) : new Response('not found', { status: 404 });
  };
  const client = new OctokitGitHubClient('test-token');
  (client as unknown as { octokit: Octokit }).octokit = new Octokit({ baseUrl: API, request: { fetch } });
  return { client, seen };
}

describe('commitFiles resetToBase (AC-16, AC-17)', () => {
  const gitRoutes = (branchExists: boolean): Record<string, Handler> => ({
    'GET /repos/o/r/git/ref/heads/devdigest/ci': () =>
      branchExists ? json({ object: { sha: 'branch-head' } }) : new Response('{}', { status: 404 }),
    'GET /repos/o/r/git/ref/heads/main': () => json({ object: { sha: 'base-head' } }),
    'GET /repos/o/r/git/commits/branch-head': () => json({ tree: { sha: 'branch-tree' } }),
    'GET /repos/o/r/git/commits/base-head': () => json({ tree: { sha: 'base-tree' } }),
    'POST /repos/o/r/git/trees': () => json({ sha: 'new-tree' }),
    'POST /repos/o/r/git/commits': () => json({ sha: 'new-commit' }),
    'PATCH /repos/o/r/git/refs/heads/devdigest/ci': () => json({}),
    'POST /repos/o/r/git/refs': () => json({}),
  });
  const payload = { branch: 'devdigest/ci', base: 'main', message: 'm', files: [{ path: 'a.txt', contents: 'x' }] };
  const bodyOf = (seen: Seen[], method: string, path: string) => seen.find((s) => s.method === method && s.path === path)?.body;

  it('uses the base head as the parent and force-updates an existing branch', async () => {
    const { client, seen } = clientWith(gitRoutes(true));
    await client.commitFiles(REPO, { ...payload, resetToBase: true });

    expect(bodyOf(seen, 'POST', '/repos/o/r/git/trees')).toMatchObject({ base_tree: 'base-tree' });
    expect(bodyOf(seen, 'POST', '/repos/o/r/git/commits')).toMatchObject({ parents: ['base-head'] });
    expect(bodyOf(seen, 'PATCH', '/repos/o/r/git/refs/heads/devdigest/ci')).toMatchObject({ sha: 'new-commit', force: true });
  });

  it('keeps building on the branch head when resetToBase is off', async () => {
    const { client, seen } = clientWith(gitRoutes(true));
    await client.commitFiles(REPO, payload);

    expect(bodyOf(seen, 'POST', '/repos/o/r/git/commits')).toMatchObject({ parents: ['branch-head'] });
  });

  it('creates the branch from the base head when it does not exist', async () => {
    const { client, seen } = clientWith(gitRoutes(false));
    await client.commitFiles(REPO, payload);

    expect(bodyOf(seen, 'POST', '/repos/o/r/git/commits')).toMatchObject({ parents: ['base-head'] });
    expect(bodyOf(seen, 'POST', '/repos/o/r/git/refs')).toMatchObject({ ref: 'refs/heads/devdigest/ci', sha: 'new-commit' });
    expect(seen.some((s) => s.method === 'PATCH')).toBe(false);
  });
});

describe('getDefaultBranch', () => {
  it('reads default_branch from the repository', async () => {
    const { client } = clientWith({ 'GET /repos/o/r': () => json({ default_branch: 'trunk' }) });
    await expect(client.getDefaultBranch(REPO)).resolves.toBe('trunk');
  });

  it('surfaces a 404 with its status so the service can name it', async () => {
    const { client } = clientWith({});
    await expect(client.getDefaultBranch(REPO)).rejects.toMatchObject({ status: 404 });
  });
});

describe('tokenScopes', () => {
  it('splits and trims the x-oauth-scopes header', async () => {
    const { client } = clientWith({ 'GET /user': () => json({ login: 'u' }, { 'x-oauth-scopes': 'repo, workflow ,read:org' }) });
    await expect(client.tokenScopes()).resolves.toEqual(['repo', 'workflow', 'read:org']);
  });

  it('returns null, not an empty list, when GitHub sends no scopes header', async () => {
    const { client } = clientWith({ 'GET /user': () => json({ login: 'u' }) });
    await expect(client.tokenScopes()).resolves.toBeNull();
  });
});

describe('listWorkflowRuns', () => {
  it('asks for `limit` runs of the workflow file and maps them', async () => {
    const { client, seen } = clientWith({
      'GET /repos/o/r/actions/workflows/devdigest-review.yml/runs': () =>
        json({
          total_count: 3,
          workflow_runs: [
            { id: 3, html_url: 'https://github.com/o/r/actions/runs/3', run_started_at: '2026-12-03T00:00:00Z', created_at: '2026-12-02T00:00:00Z', pull_requests: [{ number: 12 }] },
            { id: 2, html_url: 'https://github.com/o/r/actions/runs/2', run_started_at: null, created_at: '2026-12-01T00:00:00Z', pull_requests: [] },
          ],
        }),
    });

    const runs = await client.listWorkflowRuns(REPO, 'devdigest-review.yml', 30);

    expect(seen[0]!.query.get('per_page')).toBe('30');
    expect(runs).toEqual([
      { id: 3, url: 'https://github.com/o/r/actions/runs/3', startedAt: '2026-12-03T00:00:00Z', prNumber: 12 },
      { id: 2, url: 'https://github.com/o/r/actions/runs/2', startedAt: '2026-12-01T00:00:00Z', prNumber: null },
    ]);
  });
});

describe('readRunArtifact', () => {
  const NAME = 'devdigest-result';
  const FILE = 'devdigest-result.json';
  const MAX = 1000;
  const listing = (artifact: Record<string, unknown> | null): Handler => () =>
    json({ total_count: artifact ? 1 : 0, artifacts: artifact ? [artifact] : [] });
  const zip = (files: Record<string, string>): Handler => () =>
    new Response(zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, strToU8(v)]))), {
      status: 200,
      headers: { 'content-type': 'application/zip' },
    });
  const art = (over: Record<string, unknown> = {}) => ({ id: 9, name: NAME, expired: false, size_in_bytes: 200, ...over });

  it('returns the file text from a real zip', async () => {
    const { client } = clientWith({
      'GET /repos/o/r/actions/runs/5/artifacts': listing(art()),
      'GET /repos/o/r/actions/artifacts/9/zip': zip({ [FILE]: '{"findings_count":1}' }),
    });
    await expect(client.readRunArtifact(REPO, 5, NAME, FILE, MAX)).resolves.toBe('{"findings_count":1}');
  });

  it('returns null when the run has no such artifact', async () => {
    const { client } = clientWith({ 'GET /repos/o/r/actions/runs/5/artifacts': listing(null) });
    await expect(client.readRunArtifact(REPO, 5, NAME, FILE, MAX)).resolves.toBeNull();
  });

  it('returns null for an expired artifact without downloading it', async () => {
    const { client, seen } = clientWith({ 'GET /repos/o/r/actions/runs/5/artifacts': listing(art({ expired: true })) });
    await expect(client.readRunArtifact(REPO, 5, NAME, FILE, MAX)).resolves.toBeNull();
    expect(seen.some((s) => s.path.endsWith('/zip'))).toBe(false);
  });

  it('returns null for an artifact over the size cap without downloading it', async () => {
    const { client, seen } = clientWith({ 'GET /repos/o/r/actions/runs/5/artifacts': listing(art({ size_in_bytes: MAX + 1 })) });
    await expect(client.readRunArtifact(REPO, 5, NAME, FILE, MAX)).resolves.toBeNull();
    expect(seen.some((s) => s.path.endsWith('/zip'))).toBe(false);
  });

  it('returns null when the zip holds another file name only', async () => {
    const { client } = clientWith({
      'GET /repos/o/r/actions/runs/5/artifacts': listing(art()),
      'GET /repos/o/r/actions/artifacts/9/zip': zip({ 'other.json': '{}' }),
    });
    await expect(client.readRunArtifact(REPO, 5, NAME, FILE, MAX)).resolves.toBeNull();
  });

  it('refuses a file whose inflated size is over the cap (zip bomb)', async () => {
    // Small compressed size, huge declared/original size: must not be inflated.
    const { client } = clientWith({
      'GET /repos/o/r/actions/runs/5/artifacts': listing(art()),
      'GET /repos/o/r/actions/artifacts/9/zip': zip({ [FILE]: 'a'.repeat(MAX + 500) }),
    });
    await expect(client.readRunArtifact(REPO, 5, NAME, FILE, MAX)).resolves.toBeNull();
  });
});
