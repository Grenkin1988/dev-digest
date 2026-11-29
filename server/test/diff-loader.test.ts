import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdtemp, rm, mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { GitClient } from '@devdigest/shared';
import { SimpleGitClient } from '../src/adapters/git/simple-git.js';
import { MockGitClient } from '../src/adapters/mocks.js';
import { loadDiff } from '../src/modules/reviews/diff-loader.js';
import type { ReviewRepository, PullRow } from '../src/modules/reviews/repository.js';
import type { RepoRow } from '../src/db/rows.js';

/**
 * The review diff must be the PR's own change. The clone's LOCAL base branch
 * stays where it was at clone time (fetch never moves it), so diffing against
 * it would pull every commit merged since into the "PR" (PR #6: 492 files
 * instead of 134). loadDiff diffs `origin/<base>...<head>` after fetching.
 */

const run = (cwd: string, ...args: string[]) =>
  execFileSync('git', args, { cwd, stdio: 'pipe', env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } })
    .toString()
    .trim();

async function commitFile(dir: string, name: string, msg: string) {
  await writeFile(join(dir, name), `${name}\n`);
  run(dir, 'add', '.');
  run(dir, 'commit', '-q', '-m', msg);
  return run(dir, 'rev-parse', 'HEAD');
}

const REPO_ROW = { owner: 'acme', name: 'widgets' } as RepoRow;
const pullRow = (headSha: string) => ({ id: 'pr1', number: 1, base: 'main', headSha }) as PullRow;
const prFilesRepo = (paths: string[]) =>
  ({
    getPrFiles: async () =>
      paths.map((path) => ({ path, additions: 1, deletions: 0, patch: '@@ -0,0 +1 @@\n+x' })),
  }) as unknown as ReviewRepository;

describe('loadDiff against a real clone whose local main is stale', () => {
  let work: string;
  let upstream: string;
  let client: SimpleGitClient;
  let head: string;

  beforeAll(async () => {
    work = await mkdtemp(join(tmpdir(), 'dd-diff-loader-'));
    upstream = join(work, 'upstream');
    await mkdir(upstream);
    run(upstream, 'init', '-q', '-b', 'main');
    run(upstream, 'config', 'user.email', 't@example.com');
    run(upstream, 'config', 'user.name', 't');
    await commitFile(upstream, 'base.txt', 'init');

    client = new SimpleGitClient(join(work, 'clones'));
    await client.clone(REPO_ROW, upstream);

    // After the clone: other PRs merge into main, then this PR branches off it.
    await commitFile(upstream, 'merged-earlier.txt', 'an earlier PR, already merged');
    run(upstream, 'checkout', '-q', '-b', 'feature');
    head = await commitFile(upstream, 'feature.txt', 'this PR');
    run(upstream, 'update-ref', 'refs/pull/1/head', head); // what GitHub exposes
    run(upstream, 'checkout', '-q', 'main');
  });

  afterAll(async () => {
    await rm(work, { recursive: true, force: true });
  });

  it('fetches the PR head and diffs against origin/<base>: only the PR\'s own files', async () => {
    const res = await loadDiff({ git: client }, prFilesRepo([]), 'ws', pullRow(head), REPO_ROW);
    expect(res.source).toBe('git');
    expect(res.diff.files.map((f) => f.path)).toEqual(['feature.txt']);
  });

  it('the stale local main would have included already-merged work (the bug)', async () => {
    const stale = await client.diff(REPO_ROW, 'main', head);
    expect(stale.files.map((f) => f.path).sort()).toEqual(['feature.txt', 'merged-earlier.txt']);
  });
});

describe('loadDiff fallbacks', () => {
  it('falls back to GitHub patches with a note when git cannot diff', async () => {
    const git = new MockGitClient();
    git.diff = async () => {
      throw new Error("fatal: bad revision 'origin/main...abc'\nmore");
    };
    const res = await loadDiff({ git }, prFilesRepo(['src/a.ts']), 'ws', pullRow('abc'), REPO_ROW);
    expect(res.source).toBe('pr_files');
    expect(res.diff.files.map((f) => f.path)).toEqual(['src/a.ts']);
    expect(res.note).toBe("git diff failed: fatal: bad revision 'origin/main...abc'");
  });

  it('still diffs with git when only the fetch fails, and says so', async () => {
    const git: GitClient = new MockGitClient();
    git.fetchPullHead = async () => {
      throw new Error('offline');
    };
    const calls: string[] = [];
    const diff = git.diff.bind(git);
    git.diff = async (r, base, h) => {
      calls.push(`${base}...${h}`);
      return diff(r, base, h);
    };
    const res = await loadDiff({ git }, prFilesRepo([]), 'ws', pullRow('abc'), REPO_ROW);
    expect(res.source).toBe('git');
    expect(calls).toEqual(['origin/main...abc']);
    expect(res.note).toBe('fetching PR head failed: offline');
  });
});
