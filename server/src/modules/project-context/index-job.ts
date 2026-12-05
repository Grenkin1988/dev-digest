import type { ProjectContextDeps, ProjectRepoRef } from './deps.js';
import { EMBED_BATCH_SIZE } from './constants.js';
import {
  chunkMarkdown,
  decodeUtf8,
  defaultBranchRef,
  makeDocMatcher,
  selectDocs,
  type DocMatcher,
  type SelectedDoc,
} from './helpers.js';
import type { DocChunkInput } from './repository.js';

/** Payload of the `project-context.reindex` job. */
export interface ReindexPayload {
  workspaceId: string;
  repoId: string;
}

export function parseReindexPayload(payload: unknown): ReindexPayload | null {
  const p = payload as Partial<ReindexPayload> | null;
  return p && typeof p.workspaceId === 'string' && typeof p.repoId === 'string'
    ? { workspaceId: p.workspaceId, repoId: p.repoId }
    : null;
}

/**
 * The repository's docs at `ref`: resolve the ref, list the tree, keep what the
 * project-doc rules allow. `null` when the clone or the ref is unavailable.
 */
export async function loadDocsAtRef(
  deps: ProjectContextDeps,
  matcher: DocMatcher,
  repo: ProjectRepoRef,
  ref: string,
): Promise<{ sha: string; docs: SelectedDoc[] } | null> {
  const sha = await deps.docs.resolveRef(repo.ref, ref);
  if (!sha) return null;
  try {
    const tree = await deps.docs.listTree(repo.ref, sha);
    return { sha, docs: selectDocs(tree, matcher, deps.config.maxDocBytes) };
  } catch {
    return null;
  }
}

/**
 * Manual re-index (Refresh): chunk the docs at `origin/<default_branch>`, embed them
 * when the embedder is available, and replace the repository's doc chunks. Any error
 * is recorded on the index state and swallowed, so the job runner does not retry and
 * the previous chunks stay (AC-45). Embeddings off or failing is not an error (AC-44).
 */
export async function runReindexJob(deps: ProjectContextDeps, payload: ReindexPayload): Promise<void> {
  const { workspaceId, repoId } = payload;
  try {
    const repo = await deps.repoRef(workspaceId, repoId);
    if (!repo) throw new Error('Repository not found');
    const loaded = await loadDocsAtRef(
      deps,
      makeDocMatcher(deps.config.searchGlob),
      repo,
      defaultBranchRef(repo.defaultBranch),
    );
    if (!loaded) throw new Error("This repository isn't cloned or synced yet.");

    const readable = loaded.docs.filter((d) => !d.tooLarge);
    const blobs = await deps.docs.readBlobs(
      repo.ref,
      readable.map((d) => ({ path: d.path, oid: d.oid })),
    );
    const chunks: DocChunkInput[] = [];
    let files = 0;
    for (const doc of readable) {
      const bytes = blobs.get(doc.path);
      const text = bytes ? decodeUtf8(bytes) : null;
      if (text === null) continue;
      files++;
      for (const content of chunkMarkdown(text)) {
        chunks.push({
          path: doc.path,
          content,
          source: doc.type === 'specs' ? 'spec' : 'docs',
          embedding: null,
        });
      }
    }

    const embeddingsOff = !(await embedAll(deps, chunks));
    await deps.repo.replaceDocChunks(workspaceId, repoId, chunks);
    await deps.repo.finishIndex(workspaceId, repoId, {
      filesIndexed: files,
      chunksIndexed: chunks.length,
      embeddingsOff,
    });
  } catch (err) {
    await deps.repo
      .failIndex(workspaceId, repoId, err instanceof Error ? err.message : 'Indexing failed')
      .catch(() => undefined);
  }
}

/** Fill `embedding` on every chunk. `false` when embeddings are off or any batch failed (chunks keep `null`). */
async function embedAll(deps: ProjectContextDeps, chunks: DocChunkInput[]): Promise<boolean> {
  if (chunks.length === 0) return true;
  try {
    const embedder = await deps.embedder();
    const vectors: number[][] = [];
    for (let i = 0; i < chunks.length; i += EMBED_BATCH_SIZE) {
      const batch = chunks.slice(i, i + EMBED_BATCH_SIZE);
      const out = await embedder.embed(batch.map((c) => c.content));
      if (out.length !== batch.length) return false;
      vectors.push(...out);
    }
    chunks.forEach((c, i) => {
      c.embedding = vectors[i] ?? null;
    });
    return true;
  } catch {
    return false;
  }
}
