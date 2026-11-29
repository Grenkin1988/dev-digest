import { describe, it, expect } from 'vitest';
import { Octokit } from 'octokit';
import { OctokitGitHubClient } from '../src/adapters/github/octokit.js';

/**
 * A PR with more than 100 files must not be truncated to GitHub's first page:
 * the reviewer's git diff sees every file, so findings on files past page 1
 * would otherwise have no place in the Files changed tab.
 * Real Octokit + a fake `fetch` that pages via the `Link` header (no network).
 */
const API = 'https://api.github.com';
const PAGE_SIZE = 100;

function json(body: unknown, link?: string): Response {
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (link) headers.link = link;
  return new Response(JSON.stringify(body), { status: 200, headers });
}

function fileRow(i: number) {
  return { filename: `src/f${i}.ts`, additions: 1, deletions: 0, patch: '@@ -0,0 +1 @@\n+x' };
}

function commentRow(i: number) {
  return {
    id: i,
    path: `src/f${i}.ts`,
    line: 1,
    side: 'RIGHT',
    body: `c${i}`,
    user: { login: 'u' },
    created_at: '2026-01-01T00:00:00Z',
    html_url: `https://github.com/o/r/pull/1#c${i}`,
  };
}

/** Serves `total` rows of `make` over pages of PAGE_SIZE, linking to the next page. */
function paged(url: URL, total: number, make: (i: number) => unknown): Response {
  const page = Number(url.searchParams.get('page') ?? '1');
  const start = (page - 1) * PAGE_SIZE;
  const rows = Array.from({ length: Math.max(0, Math.min(PAGE_SIZE, total - start)) }, (_, k) =>
    make(start + k),
  );
  const hasNext = start + PAGE_SIZE < total;
  const next = new URL(url);
  next.searchParams.set('page', String(page + 1));
  return json(rows, hasNext ? `<${next.toString()}>; rel="next"` : undefined);
}

function clientWith(totalFiles: number, totalCommits: number, totalComments: number) {
  const fetch = async (input: string | URL | Request): Promise<Response> => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input : input.url);
    const p = url.pathname;
    if (p === '/repos/o/r/pulls/1') {
      return json({
        number: 1,
        title: 't',
        user: { login: 'u' },
        head: { ref: 'h', sha: 'sha' },
        base: { ref: 'main' },
        additions: totalFiles,
        deletions: 0,
        changed_files: totalFiles,
        state: 'open',
        merged_at: null,
        created_at: '2026-01-01T00:00:00Z',
        updated_at: '2026-01-01T00:00:00Z',
        body: null,
      });
    }
    if (p === '/repos/o/r/pulls/1/files') return paged(url, totalFiles, fileRow);
    if (p === '/repos/o/r/pulls/1/commits') {
      return paged(url, totalCommits, (i) => ({
        sha: `s${i}`,
        commit: { message: 'm', author: { name: 'a', date: '2026-01-01T00:00:00Z' } },
        author: null,
      }));
    }
    if (p === '/repos/o/r/pulls/1/comments') return paged(url, totalComments, commentRow);
    return new Response('not found', { status: 404 });
  };
  const client = new OctokitGitHubClient('test-token');
  // Swap in an Octokit whose transport is the fake fetch (the constructor only takes a token).
  (client as unknown as { octokit: Octokit }).octokit = new Octokit({
    baseUrl: API,
    request: { fetch },
  });
  return client;
}

describe('OctokitGitHubClient pagination', () => {
  it('getPullRequest returns every changed file and commit, not just the first page', async () => {
    const gh = clientWith(250, 130, 0);
    const detail = await gh.getPullRequest({ owner: 'o', name: 'r' }, 1);
    expect(detail.files).toHaveLength(250);
    expect(detail.files[249]!.path).toBe('src/f249.ts');
    expect(detail.commits).toHaveLength(130);
  });

  it('listReviewComments returns comments beyond the first page', async () => {
    const gh = clientWith(1, 1, 101);
    const comments = await gh.listReviewComments({ owner: 'o', name: 'r' }, 1);
    expect(comments).toHaveLength(101);
  });
});
