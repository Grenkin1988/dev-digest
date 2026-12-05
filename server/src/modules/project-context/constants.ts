/** Project Context folder (SPEC-01): fixed rules. Tunable values live in `AppConfig.projectContext`. */

/** Most entries a doc-list response holds (AC-4). Attached docs are never cut by it (AC-61). */
export const LIST_CAP = 500;

/** Most paths one (agent|skill, repository) attachment list may hold (AC-59). */
export const MAX_ATTACHED_DOCS = 50;

/** No indexed chunk is larger than this many estimated tokens (AC-57). */
export const CHUNK_MAX_TOKENS = 800;

/** Folder names that give a doc its type, nearest ancestor first (AC-3). */
export const DOC_TYPE_FOLDERS = ['specs', 'docs'] as const;

/** Job kind for the manual doc re-index (Refresh button). */
export const REINDEX_JOB_KIND = 'project-context.reindex';

/** A `running` index-state row older than this is treated as a crashed run (AC-46 stays true for live runs). */
export const INDEX_STALE_MS = 10 * 60 * 1000;

/** Chunks sent to the embedder per call. */
export const EMBED_BATCH_SIZE = 64;

/** Rows per batched `code_chunks` insert. */
export const CHUNK_INSERT_BATCH = 200;

/** Blob token estimates kept in memory (keyed by blob id) so a listing re-reads only changed docs. */
export const TOKEN_CACHE_MAX = 2000;

/** Docs and the source-file extension a project doc must have (AC-2). */
export const DOC_EXTENSION = '.md';

/** Path segments that are never project docs, whatever the glob says (AC-2). */
export const EXCLUDED_SEGMENTS = ['node_modules', '.git'] as const;

/** Git ref names we pass to `git rev-parse`: no leading `-`, no `..`, no whitespace/control/glob characters. */
export const SAFE_REF_PATTERN = /^[A-Za-z0-9_][A-Za-z0-9_./@+-]*$/;
