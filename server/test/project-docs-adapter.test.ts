import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdtemp, rm, mkdir, writeFile, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { GitProjectDocSource } from '../src/adapters/git/project-docs.js';
import { decodeUtf8, makeDocMatcher, selectDocs } from '../src/modules/project-context/helpers.js';
import { DEFAULT_PROJECT_CONTEXT_GLOB } from '../src/platform/config.js';

/**
 * GitProjectDocSource over a throw-away local repo: reads git objects at a ref (never the
 * working tree), refuses unsafe refs before spawning git, and lists sizes the cap relies on.
 */
const repo = { owner: 'acme', name: 'widgets' };
const run = (cwd: string, ...args: string[]) =>
  execFileSync('git', args, { cwd, stdio: 'pipe', env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } })
    .toString()
    .trim();

let work: string;
let source: GitProjectDocSource;
let sha: string;
let symlinkCommitted = true;

beforeAll(async () => {
  work = await mkdtemp(join(tmpdir(), 'dd-project-docs-'));
  run(work, 'init', '-q', '-b', 'main');
  run(work, 'config', 'user.email', 't@example.com');
  run(work, 'config', 'user.name', 't');
  run(work, 'config', 'core.autocrlf', 'false');
  await mkdir(join(work, 'docs'));
  await mkdir(join(work, 'specs'));
  await writeFile(join(work, 'docs', 'plan.md'), '# Plan\ncommitted text\n');
  await writeFile(join(work, 'specs', 'a.md'), '# Spec\n');
  await writeFile(join(work, 'docs', 'at-cap.md'), 'x'.repeat(102_400));
  await writeFile(join(work, 'docs', 'over-cap.md'), 'x'.repeat(102_401));
  await writeFile(join(work, 'docs', 'binary.md'), Buffer.from([0x68, 0xff, 0xfe, 0x69]));
  try {
    await symlink('plan.md', join(work, 'docs', 'link.md'));
  } catch {
    symlinkCommitted = false; // Windows without symlink privilege
  }
  run(work, 'add', '.');
  run(work, 'commit', '-q', '-m', 'init');
  sha = run(work, 'rev-parse', 'HEAD');
  run(work, 'update-ref', 'refs/remotes/origin/main', sha);
  // the working tree differs from the commit: the reader must return the committed bytes
  await writeFile(join(work, 'docs', 'plan.md'), 'UNCOMMITTED EDIT\n');
  source = new GitProjectDocSource(() => work);
});

afterAll(async () => {
  await rm(work, { recursive: true, force: true });
});

describe('GitProjectDocSource.resolveRef (AC-7, AC-29, AC-63)', () => {
  it('resolves origin/<branch> to the commit sha', async () => {
    expect(await source.resolveRef(repo, 'origin/main')).toBe(sha);
  });

  it.each(['--output=x', '-h', 'a..b', 'a b', 'origin/main;ls', ''])('refuses unsafe ref %j without throwing', async (ref) => {
    expect(await source.resolveRef(repo, ref)).toBeNull();
  });

  it('returns null for an unknown ref', async () => {
    expect(await source.resolveRef(repo, 'origin/nope')).toBeNull();
  });

  it('returns null when the clone directory does not exist', async () => {
    const missing = new GitProjectDocSource(() => join(work, 'no-such-clone'));
    expect(await missing.resolveRef(repo, 'origin/main')).toBeNull();
  });
});

describe('GitProjectDocSource.listTree and readBlobs', () => {
  it('rejects a non-hex sha and non-hex blob ids before spawning git', async () => {
    await expect(source.listTree(repo, '--exec=x')).rejects.toThrow();
    await expect(source.readBlobs(repo, [{ path: 'docs/plan.md', oid: 'HEAD' }])).rejects.toThrow();
  });

  it('lists blobs with sizes; the doc rules keep exactly the listable docs (AC-2, AC-64, AC-66)', async () => {
    const tree = await source.listTree(repo, sha);
    const sizes = Object.fromEntries(tree.map((e) => [e.path, e.size]));
    expect(sizes['docs/at-cap.md']).toBe(102_400);
    expect(sizes['docs/over-cap.md']).toBe(102_401);

    const docs = selectDocs(tree, makeDocMatcher(DEFAULT_PROJECT_CONTEXT_GLOB), 102_400);
    const byPath = new Map(docs.map((d) => [d.path, d]));
    expect(byPath.get('docs/at-cap.md')?.tooLarge).toBe(false);
    expect(byPath.get('docs/over-cap.md')?.tooLarge).toBe(true);
    if (symlinkCommitted) {
      const mode = tree.find((e) => e.path === 'docs/link.md')?.mode;
      expect(mode).toBe('120000');
      expect(byPath.has('docs/link.md')).toBe(false);
    }
    expect(byPath.has('specs/a.md')).toBe(true);
  });

  it('reads committed bytes (not the working tree) in one pass and omits unknown blobs', async () => {
    const tree = await source.listTree(repo, sha);
    const find = (p: string) => tree.find((e) => e.path === p)!;
    const blobs = await source.readBlobs(repo, [
      { path: 'docs/plan.md', oid: find('docs/plan.md').oid },
      { path: 'specs/a.md', oid: find('specs/a.md').oid },
      { path: 'docs/ghost.md', oid: '0'.repeat(40) },
    ]);
    expect(blobs.get('docs/plan.md')?.toString('utf8')).toBe('# Plan\ncommitted text\n');
    expect(blobs.get('specs/a.md')?.toString('utf8')).toBe('# Spec\n');
    expect(blobs.has('docs/ghost.md')).toBe(false);
  });

  it('returns raw bytes so non-UTF-8 docs can be detected (AC-32)', async () => {
    const tree = await source.listTree(repo, sha);
    const bin = tree.find((e) => e.path === 'docs/binary.md')!;
    const blobs = await source.readBlobs(repo, [{ path: bin.path, oid: bin.oid }]);
    expect(decodeUtf8(blobs.get(bin.path)!)).toBeNull();
  });

  it('empty entry list reads nothing', async () => {
    expect((await source.readBlobs(repo, [])).size).toBe(0);
  });
});
