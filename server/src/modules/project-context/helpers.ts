import picomatch from 'picomatch';
import type { AttachedDoc, ProjectDocTrace, ProjectDocType } from '@devdigest/shared';
import { estimateTokens } from '../_shared/helpers.js';
import {
  CHUNK_MAX_TOKENS,
  DOC_EXTENSION,
  DOC_TYPE_FOLDERS,
  EXCLUDED_SEGMENTS,
  SAFE_REF_PATTERN,
} from './constants.js';

/**
 * Pure rules of the Project Context folder (SPEC-01): which paths are project
 * docs, how they are listed, resolved, packed into the prompt budget and chunked.
 * No I/O. The same `isProjectDocPath` predicate runs at listing, preview, save and
 * run time, so a listed doc is always readable (AC-64).
 */

// ---- Path rules (AC-1, AC-2, AC-3, AC-5, AC-65) -------------------------------

const UNSAFE_PATH_CHARS = /["<>\\\u0000-\u001f\u007f]/;

/** A git entry as listed by the doc source (`git ls-tree -r -l`). */
export interface DocTreeEntry {
  path: string;
  /** Git file mode, e.g. `100644`; `120000` is a symlink. */
  mode: string;
  /** Blob size in bytes. */
  size: number;
  /** Blob id. */
  oid: string;
}

export interface SelectedDoc extends DocTreeEntry {
  type: ProjectDocType;
  /** Blob size over the per-doc cap (AC-6, AC-66). */
  tooLarge: boolean;
}

export type DocMatcher = (path: string) => boolean;

/** Compile the configured search glob. Dotfiles/dot-folders never match (AC-2). */
export function makeDocMatcher(glob: string): DocMatcher {
  return picomatch(glob, { dot: false });
}

/**
 * Repo-relative, `/`-separated path that can be a doc at all: no `..`, no absolute
 * path, no empty segment, no `"<>\` or control character (AC-5), no `node_modules`,
 * `.git` or dot-segment (AC-2), and a `.md` file name (AC-2).
 */
export function isSafeDocPath(path: string): boolean {
  if (path.length === 0 || path.startsWith('/') || UNSAFE_PATH_CHARS.test(path)) return false;
  const segments = path.split('/');
  for (const seg of segments) {
    if (seg === '' || seg === '.' || seg === '..' || seg.startsWith('.')) return false;
    if ((EXCLUDED_SEGMENTS as readonly string[]).includes(seg)) return false;
  }
  const name = segments[segments.length - 1] ?? '';
  return name.length > DOC_EXTENSION.length && name.endsWith(DOC_EXTENSION);
}

/** Type = nearest ancestor folder named `specs` or `docs`; `null` = not a doc (AC-3, AC-65). */
export function docTypeOf(path: string): ProjectDocType | null {
  const folders = path.split('/').slice(0, -1);
  for (let i = folders.length - 1; i >= 0; i--) {
    const name = folders[i];
    if ((DOC_TYPE_FOLDERS as readonly string[]).includes(name ?? '')) return name as ProjectDocType;
  }
  return null;
}

/** The single predicate: safe path + configured glob + a typed ancestor folder. */
export function isProjectDocPath(path: string, matcher: DocMatcher): boolean {
  return isSafeDocPath(path) && matcher(path) && docTypeOf(path) !== null;
}

const REGULAR_FILE_MODES = new Set(['100644', '100755']);

/** Docs of a tree: regular files only (symlinks and submodules dropped), sorted by path (AC-1, AC-2, AC-4). */
export function selectDocs(tree: DocTreeEntry[], matcher: DocMatcher, maxBytes: number): SelectedDoc[] {
  const docs: SelectedDoc[] = [];
  for (const entry of tree) {
    if (!REGULAR_FILE_MODES.has(entry.mode)) continue;
    if (!isProjectDocPath(entry.path, matcher)) continue;
    const type = docTypeOf(entry.path);
    if (!type) continue;
    docs.push({ ...entry, type, tooLarge: entry.size > maxBytes });
  }
  return docs.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
}

/** Ref name safe to hand to git: no leading `-`, no `..`, no whitespace/control characters. */
export function isSafeRefName(ref: string): boolean {
  return SAFE_REF_PATTERN.test(ref) && !ref.includes('..') && !ref.endsWith('/') && !ref.endsWith('.lock');
}

/** The ref a repository's docs are listed at (AC-1). */
export function defaultBranchRef(defaultBranch: string): string {
  return `origin/${defaultBranch}`;
}

/** Strict UTF-8 decode; `null` when the bytes are not valid UTF-8 (AC-32). */
export function decodeUtf8(bytes: Uint8Array): string | null {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return null;
  }
}

/** `ceil(bytes / 4)` for a doc whose text was not read (too large). */
export function tokensFromBytes(bytes: number): number {
  return Math.ceil(bytes / 4);
}

// ---- Listing (AC-4, AC-62) ----------------------------------------------------

export interface ListView<T> {
  items: T[];
  truncated: boolean;
  /** Matches before the cap. */
  total: number;
}

/** Case-insensitive substring filter on the path, then the cap (docs arrive sorted by path). */
export function listView<T extends { path: string }>(
  docs: T[],
  opts: { q?: string | undefined; cap: number },
): ListView<T> {
  const q = opts.q?.trim().toLowerCase() ?? '';
  const matched = q ? docs.filter((d) => d.path.toLowerCase().includes(q)) : docs;
  return {
    items: matched.slice(0, opts.cap),
    truncated: matched.length > opts.cap,
    total: matched.length,
  };
}

/** Attached paths in stored order, flagged `missing` when absent from the tree (AC-24, AC-61). */
export function toAttachedDocs(
  paths: string[],
  byPath: Map<string, SelectedDoc>,
  tokensOf: (doc: SelectedDoc) => number,
): AttachedDoc[] {
  return paths.map((path) => {
    const doc = byPath.get(path);
    if (!doc) return { path, missing: true };
    return {
      path,
      missing: false,
      type: doc.type,
      tokens: tokensOf(doc),
      too_large: doc.tooLarge,
    };
  });
}

// ---- Save validation (AC-13) --------------------------------------------------

export interface SaveValidation {
  /** Not a listable doc of the repository at save time. */
  invalid: string[];
  duplicate: string[];
  tooLarge: string[];
}

export function validateSave(
  paths: string[],
  docsByPath: Map<string, { size: number }>,
  maxBytes: number,
): SaveValidation {
  const seen = new Set<string>();
  const out: SaveValidation = { invalid: [], duplicate: [], tooLarge: [] };
  for (const path of paths) {
    if (seen.has(path)) {
      if (!out.duplicate.includes(path)) out.duplicate.push(path);
      continue;
    }
    seen.add(path);
    const doc = docsByPath.get(path);
    if (!doc) out.invalid.push(path);
    else if (doc.size > maxBytes) out.tooLarge.push(path);
  }
  return out;
}

/** Every offending path of a validation, once each, in encounter order. */
export function offendingPaths(v: SaveValidation): string[] {
  return [...new Set([...v.invalid, ...v.duplicate, ...v.tooLarge])];
}

// ---- Effective list for a run (AC-28) -----------------------------------------

export interface DocOrigin {
  kind: 'agent' | 'skill';
  skill_name?: string;
}

export interface ResolvedDoc {
  path: string;
  origin: DocOrigin;
}

/** The agent's paths first, then each enabled linked skill's in link order; first occurrence wins. */
export function resolveEffectiveDocs(
  agentPaths: string[],
  skills: { name: string; paths: string[] }[],
): ResolvedDoc[] {
  const seen = new Set<string>();
  const out: ResolvedDoc[] = [];
  const add = (path: string, origin: DocOrigin) => {
    if (seen.has(path)) return;
    seen.add(path);
    out.push({ path, origin });
  };
  for (const p of agentPaths) add(p, { kind: 'agent' });
  for (const s of skills) for (const p of s.paths) add(p, { kind: 'skill', skill_name: s.name });
  return out;
}

// ---- Packing into the prompt budget (AC-32, AC-33, AC-35, AC-54) --------------

export type DocReadOutcome =
  | { kind: 'ok'; content: string; tokens: number }
  | { kind: 'missing' }
  | { kind: 'too_large'; tokens: number }
  | { kind: 'not_utf8' }
  | { kind: 'invalid_path' };

export interface DocRead extends ResolvedDoc {
  outcome: DocReadOutcome;
}

export interface PackedContext {
  injected: { path: string; content: string }[];
  trace: ProjectDocTrace[];
  /** `project context: …` run-log line; empty when nothing was resolved. */
  logLine: string;
  /** Sum of the injected docs' estimates. */
  tokens: number;
}

/**
 * Walk the resolved docs in order. A readable doc that would push the total over
 * `budget` is skipped as `over_budget`, and so is every later readable doc (a doc
 * is never cut in the middle). Docs that cannot be read keep their own reason.
 */
export function packProjectContext(
  reads: DocRead[],
  budget: number,
  changedFiles: ReadonlySet<string>,
): PackedContext {
  const injected: { path: string; content: string }[] = [];
  const trace: ProjectDocTrace[] = [];
  let total = 0;
  let overBudget = false;
  for (const read of reads) {
    const changed = changedFiles.has(read.path);
    const base = { path: read.path, origin: read.origin, changed_in_pr: changed };
    const o = read.outcome;
    if (o.kind === 'ok') {
      if (overBudget || total + o.tokens > budget) {
        overBudget = true;
        trace.push({ ...base, tokens: o.tokens, status: 'over_budget' });
      } else {
        total += o.tokens;
        injected.push({ path: read.path, content: o.content });
        trace.push({ ...base, tokens: o.tokens, status: 'injected' });
      }
    } else {
      trace.push({
        ...base,
        tokens: o.kind === 'too_large' ? o.tokens : 0,
        status: o.kind,
      });
    }
  }
  return { injected, trace, logLine: formatLogLine(trace, total), tokens: total };
}

function formatLogLine(trace: ProjectDocTrace[], total: number): string {
  if (trace.length === 0) return '';
  const label = (t: ProjectDocTrace) => (t.changed_in_pr ? `${t.path} (changed in PR)` : t.path);
  const injected = trace.filter((t) => t.status === 'injected');
  const skipped = trace.filter((t) => t.status !== 'injected');
  let line = `project context: ${injected.length} doc(s) (~${total} tok) — ${
    injected.length > 0 ? injected.map(label).join(', ') : 'none'
  }`;
  if (skipped.length > 0) {
    line += `; skipped: ${skipped.map((t) => `${label(t)} (${t.status})`).join(', ')}`;
  }
  return line;
}

// ---- Chunking for the doc index (AC-57) ---------------------------------------

/**
 * Split markdown at headings. A section over `maxTokens` is split at paragraph
 * boundaries, and a paragraph over the limit at the limit. Chunks never overlap
 * and none exceeds `maxTokens` (estimated as `ceil(characters / 4)`).
 */
export function chunkMarkdown(text: string, maxTokens = CHUNK_MAX_TOKENS): string[] {
  const maxChars = maxTokens * 4;
  const chunks: string[] = [];
  for (const section of splitSections(text)) {
    const body = section.trim();
    if (!body) continue;
    if (estimateTokens(body) <= maxTokens) {
      chunks.push(body);
      continue;
    }
    let current = '';
    const flush = () => {
      if (current) chunks.push(current);
      current = '';
    };
    for (const para of body.split(/\n{2,}/)) {
      const p = para.trim();
      if (!p) continue;
      if (p.length > maxChars) {
        flush();
        for (let i = 0; i < p.length; i += maxChars) chunks.push(p.slice(i, i + maxChars));
        continue;
      }
      const joined = current ? `${current}\n\n${p}` : p;
      if (joined.length > maxChars) {
        flush();
        current = p;
      } else {
        current = joined;
      }
    }
    flush();
  }
  return chunks;
}

/** Sections start at an ATX heading line outside a fenced code block. */
function splitSections(text: string): string[] {
  const sections: string[] = [];
  let current: string[] = [];
  let fence: string | null = null;
  for (const line of text.split(/\r?\n/)) {
    const fenceMatch = /^\s{0,3}(`{3,}|~{3,})/.exec(line);
    if (fenceMatch) {
      const marker = fenceMatch[1]!.charAt(0);
      if (fence === null) fence = marker;
      else if (fence === marker) fence = null;
    }
    if (fence === null && !fenceMatch && /^#{1,6}\s/.test(line) && current.length > 0) {
      sections.push(current.join('\n'));
      current = [];
    }
    current.push(line);
  }
  if (current.length > 0) sections.push(current.join('\n'));
  return sections;
}

// ---- Small LRU (blob id -> token estimate) ------------------------------------

/** Insertion-ordered LRU map; pure in-memory. */
export class LruMap<K, V> {
  private readonly map = new Map<K, V>();
  constructor(private readonly max: number) {}

  get(key: K): V | undefined {
    const hit = this.map.get(key);
    if (hit === undefined) return undefined;
    this.map.delete(key);
    this.map.set(key, hit);
    return hit;
  }

  set(key: K, value: V): void {
    this.map.delete(key);
    this.map.set(key, value);
    if (this.map.size > this.max) {
      const oldest = this.map.keys().next();
      if (!oldest.done) this.map.delete(oldest.value);
    }
  }
}
