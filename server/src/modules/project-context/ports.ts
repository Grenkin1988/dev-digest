import type { RepoRef } from '@devdigest/shared';
import type { DocTreeEntry } from './helpers.js';

export type { DocTreeEntry };

/**
 * Module-local port: read a repository's docs from its clone at a git ref. Its own
 * path rules (the helpers) apply; it is not the intent module's `RepoFileAtRef`
 * (AC-63). Implementations never read the working tree.
 */
export interface ProjectDocSource {
  /** Resolve a ref (e.g. `origin/main`) to a commit sha; `null` when there is no clone or the ref is unknown. */
  resolveRef(repo: RepoRef, ref: string): Promise<string | null>;
  /** Regular files and other tree entries of a commit, recursively, with blob sizes. Throws when git fails. */
  listTree(repo: RepoRef, sha: string): Promise<DocTreeEntry[]>;
  /** Blob bytes by path, read in one pass. Entries git cannot find are absent from the map. */
  readBlobs(repo: RepoRef, entries: { path: string; oid: string }[]): Promise<Map<string, Buffer>>;
}
