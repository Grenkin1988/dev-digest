import type { GitClient } from '@devdigest/shared';
import type { UnifiedDiff } from '@devdigest/shared';
import { parseUnifiedDiff } from '../../adapters/git/diff-parser.js';
import { withTimeout } from '../../platform/resilience.js';
import type { RepoRow } from '../../db/rows.js';
import type { ReviewRepository, PullRow } from './repository.js';

/** Upper bound for refreshing the clone before a review (best-effort). */
const FETCH_TIMEOUT_MS = 30_000;

export interface LoadedDiff {
  diff: UnifiedDiff;
  /** `git` = real `git diff` on the clone; `pr_files` = rebuilt from GitHub's patches. */
  source: 'git' | 'pr_files';
  /** Why git was not used, or why the fetch failed (for the run log). */
  note?: string;
}

/**
 * Load the unified diff for a PR.
 *
 * Prefers `git diff origin/<base>...<head sha>` on the clone, after a
 * best-effort fetch of the PR head and the base branch. The base is the
 * REMOTE-tracking ref on purpose: the clone's local `<base>` branch stays where
 * it was at clone time (fetch never moves it), so diffing against it pulls every
 * commit merged since then into the "PR".
 * Falls back to the persisted pr_files patches (GitHub's view of the PR) when
 * git can't produce the diff, e.g. no clone yet, offline, or in tests.
 */
export async function loadDiff(
  deps: { git: GitClient },
  repo: ReviewRepository,
  _workspaceId: string,
  pull: PullRow,
  repoRow: RepoRow,
): Promise<LoadedDiff> {
  const ref = { owner: repoRow.owner, name: repoRow.name };
  let fetchNote: string | undefined;
  try {
    await withTimeout(deps.git.fetchPullHead(ref, pull.number), FETCH_TIMEOUT_MS);
  } catch (err) {
    fetchNote = `fetching PR head failed: ${(err as Error).message}`;
  }
  try {
    const diff = await deps.git.diff(ref, `origin/${pull.base}`, pull.headSha);
    if (diff.files.length > 0) return { diff, source: 'git', ...(fetchNote ? { note: fetchNote } : {}) };
    fetchNote = fetchNote ?? 'git diff was empty';
  } catch (err) {
    fetchNote = [fetchNote, `git diff failed: ${(err as Error).message.split('\n')[0]}`]
      .filter(Boolean)
      .join('; ');
  }
  return { diff: await diffFromPrFiles(repo, pull.id), source: 'pr_files', note: fetchNote };
}

/** Reconstruct a UnifiedDiff from persisted pr_files patches. */
export async function diffFromPrFiles(repo: ReviewRepository, prId: string): Promise<UnifiedDiff> {
  const files = await repo.getPrFiles(prId);
  const parts: string[] = [];
  for (const f of files) {
    if (!f.patch) continue;
    parts.push(`diff --git a/${f.path} b/${f.path}`);
    parts.push(`--- a/${f.path}`);
    parts.push(`+++ b/${f.path}`);
    parts.push(f.patch);
  }
  return parseUnifiedDiff(parts.join('\n'));
}
