import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import type { RepoRef } from '@devdigest/shared';
import type { ProjectDocSource, DocTreeEntry } from '../../modules/project-context/ports.js';
import { isSafeRefName } from '../../modules/project-context/helpers.js';

export const PROJECT_DOCS_GIT_TIMEOUT_MS = 10_000;

const SHA_PATTERN = /^[0-9a-f]{40}([0-9a-f]{24})?$/;
const OID_PATTERN = SHA_PATTERN;

class GitCommandError extends Error {}

/**
 * Run `git <args>` in `cwd` with an argument array and NO shell. Resolves with
 * stdout bytes; rejects on a non-zero exit, a spawn error or the timeout.
 */
function runGit(cwd: string, args: string[], input?: string): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const child = spawn('git', args, { cwd, shell: false, stdio: ['pipe', 'pipe', 'pipe'] });
    const out: Buffer[] = [];
    let stderr = '';
    let settled = false;
    const done = (fn: () => void) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      fn();
    };
    const timer = setTimeout(() => {
      child.kill();
      done(() => reject(new GitCommandError('git timed out')));
    }, PROJECT_DOCS_GIT_TIMEOUT_MS);
    child.stdout.on('data', (b: Buffer) => out.push(b));
    child.stderr.on('data', (b: Buffer) => {
      if (stderr.length < 2000) stderr += b.toString('utf8');
    });
    child.on('error', (err) => done(() => reject(new GitCommandError(err.message))));
    child.on('close', (code) =>
      done(() =>
        code === 0
          ? resolve(Buffer.concat(out))
          : reject(new GitCommandError(`git ${args[0]} failed (${code}): ${stderr.trim()}`)),
      ),
    );
    child.stdin.on('error', () => undefined);
    child.stdin.end(input ?? '');
  });
}

/**
 * `ProjectDocSource` over the local clone. Reads only git objects (`rev-parse`,
 * `ls-tree`, `cat-file --batch`): never the working tree, never the network. The
 * ref is validated before it reaches git, and shas/blob ids must be hex.
 */
export class GitProjectDocSource implements ProjectDocSource {
  constructor(private readonly clonePathFor: (repo: RepoRef) => string) {}

  async resolveRef(repo: RepoRef, ref: string): Promise<string | null> {
    if (!isSafeRefName(ref)) return null;
    const cwd = this.clonePathFor(repo);
    if (!existsSync(cwd)) return null;
    try {
      const sha = (await runGit(cwd, ['rev-parse', '--verify', '--quiet', `${ref}^{commit}`])).toString('utf8').trim();
      return SHA_PATTERN.test(sha) ? sha : null;
    } catch {
      return null;
    }
  }

  async listTree(repo: RepoRef, sha: string): Promise<DocTreeEntry[]> {
    if (!SHA_PATTERN.test(sha)) throw new GitCommandError('Invalid commit sha');
    const raw = await runGit(this.clonePathFor(repo), ['ls-tree', '-r', '-l', '-z', '--full-tree', sha]);
    const entries: DocTreeEntry[] = [];
    for (const record of raw.toString('utf8').split('\0')) {
      const tab = record.indexOf('\t');
      if (tab < 0) continue;
      // `<mode> <type> <oid> <size>\t<path>`; the size column is space-padded. Only blobs
      // carry a size ('-' for others), so submodules and trees drop out here.
      const [mode, type, oid, size] = record.slice(0, tab).split(/\s+/);
      if (type !== 'blob' || !mode || !oid || !size) continue;
      const bytes = Number(size);
      if (!Number.isFinite(bytes)) continue;
      entries.push({ path: record.slice(tab + 1), mode, size: bytes, oid });
    }
    return entries;
  }

  async readBlobs(
    repo: RepoRef,
    entries: { path: string; oid: string }[],
  ): Promise<Map<string, Buffer>> {
    const result = new Map<string, Buffer>();
    if (entries.length === 0) return result;
    if (entries.some((e) => !OID_PATTERN.test(e.oid))) throw new GitCommandError('Invalid blob id');
    const stdout = await runGit(
      this.clonePathFor(repo),
      ['cat-file', '--batch'],
      `${entries.map((e) => e.oid).join('\n')}\n`,
    );
    // Response per request, in order: `<oid> blob <size>\n<bytes>\n`, or `<oid> missing\n`.
    let pos = 0;
    for (const entry of entries) {
      const eol = stdout.indexOf(0x0a, pos);
      if (eol < 0) break;
      const header = stdout.toString('utf8', pos, eol).split(' ');
      pos = eol + 1;
      if (header[1] !== 'blob') continue;
      const size = Number(header[2]);
      if (!Number.isInteger(size) || pos + size > stdout.length) break;
      result.set(entry.path, stdout.subarray(pos, pos + size));
      pos += size + 1;
    }
    return result;
  }
}
