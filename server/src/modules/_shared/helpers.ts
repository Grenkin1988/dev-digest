import type { MissingContext } from '@devdigest/shared';
import {
  DOC_PATH_PATTERN,
  ERROR_SUMMARY_MAX,
  MAX_DOCS,
  MAX_ISSUES,
  MAX_RECORDED_REFS,
} from './constants.js';

/**
 * Pure helpers shared by modules that turn a PR into LLM input (intent, brief,
 * project-context, reviews): no I/O, no clock, no env. Nothing here returns
 * body / issue / doc text in a form meant for logs.
 */

/** Rough token estimate (≈4 chars/token) for logs; the UI uses the same rule. */
export function estimateTokens(text: string): number {
  return Math.ceil(text.length / 4);
}

// ---- text caps -------------------------------------------------------------

export function capText(text: string, max: number): { text: string; truncated: boolean } {
  return text.length > max ? { text: text.slice(0, max), truncated: true } : { text, truncated: false };
}

// ---- references ------------------------------------------------------------

/** Strip query string and fragment (they can carry tokens) before storing or logging. */
export function redactRef(ref: string): string {
  try {
    const u = new URL(ref);
    return `${u.origin}${u.pathname}`;
  } catch {
    return ref.replace(/[?#].*$/s, '');
  }
}

/** Normalized, no `..`, not absolute, and under docs/ or specs/ as markdown. */
export function isAllowlistedDocPath(path: string): boolean {
  if (path.startsWith('/') || path.includes('\\') || path.includes('\0')) return false;
  if (path.split('/').some((seg) => seg === '..' || seg === '.' || seg === '')) return false;
  return DOC_PATH_PATTERN.test(path);
}

export interface IssueRef {
  owner: string;
  name: string;
  number: number;
}

export interface ExtractedReferences {
  /** Same- or cross-repo GitHub issues/PRs to fetch via the API (max MAX_ISSUES). */
  issues: IssueRef[];
  /** Allowlisted repo-relative docs to read at the PR head (max MAX_DOCS). */
  docs: string[];
  /** References that are recorded but never fetched. */
  missing: MissingContext[];
}

const CLOSING_REF = /\b(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?)\s+(?:([\w.-]+)\/([\w.-]+))?#(\d+)\b/gi;
const QUALIFIED_REF = /(?<![\w/.-])([\w.-]+)\/([\w.-]+)#(\d+)\b/g;
const BARE_REF = /(?<![\w&/#])#(\d+)\b/g;
const URL_REF = /https?:\/\/[^\s)<>\]"'`]+/g;
const MD_LINK_REL = /\]\((?![a-z][a-z0-9+.-]*:)(?!\/\/)([^)\s#?]+\.md)(?:[#?][^)\s]*)?\)/gi;
const BARE_DOC = /(?<![\w./-])((?:[\w.-]+\/)?(?:docs|specs)\/[\w./-]+\.md)\b/g;

/**
 * Pull issue and doc references out of the PR title/body. Order: closing
 * keywords first, then the rest; de-duplicated. Nothing here is fetched: URLs
 * on any host other than same-repo github.com issue/PR/blob links are only
 * recorded as `host_not_allowlisted` (no SSRF surface).
 */
export function extractReferences(
  title: string,
  body: string | null | undefined,
  repo: { owner: string; name: string },
  selfNumber?: number,
): ExtractedReferences {
  const text = `${title}\n${body ?? ''}`;
  const issues: IssueRef[] = [];
  const seenIssues = new Set<string>();
  const docs: string[] = [];
  const seenDocs = new Set<string>();
  const missing: MissingContext[] = [];
  const seenMissing = new Set<string>();

  const addIssue = (owner: string, name: string, n: number) => {
    if (!Number.isSafeInteger(n) || n <= 0 || (n === selfNumber && sameRepo(owner, name, repo))) return;
    // The PR body is author-controlled and issues are fetched with the reviewer's token, then sent
    // to the LLM: never follow a ref outside the PR's own repo, not even a sibling repo of the same
    // owner the author may not be able to see (confused deputy). The contract has no dedicated
    // reason, so it is recorded as a not-allowlisted path.
    if (!sameRepo(owner, name, repo)) {
      addMissing(`${owner}/${name}#${n}`, 'path_not_allowlisted');
      return;
    }
    const key = `${owner.toLowerCase()}/${name.toLowerCase()}#${n}`;
    if (seenIssues.has(key)) return;
    seenIssues.add(key);
    if (issues.length < MAX_ISSUES) issues.push({ owner, name, number: n });
  };
  const addDoc = (path: string) => {
    const norm = path.replace(/^\.\//, '');
    if (seenDocs.has(norm)) return;
    seenDocs.add(norm);
    if (isAllowlistedDocPath(norm)) {
      if (docs.length < MAX_DOCS) docs.push(norm);
    } else {
      addMissing(norm, 'path_not_allowlisted');
    }
  };
  const addMissing = (ref: string, reason: MissingContext['reason']) => {
    const key = `${reason}:${ref}`;
    if (seenMissing.has(key) || missing.length >= MAX_RECORDED_REFS) return;
    seenMissing.add(key);
    missing.push({ ref, reason });
  };

  for (const m of text.matchAll(CLOSING_REF)) {
    addIssue(m[1] ?? repo.owner, m[2] ?? repo.name, Number(m[3]));
  }
  for (const m of text.matchAll(QUALIFIED_REF)) addIssue(m[1]!, m[2]!, Number(m[3]));
  for (const m of text.matchAll(BARE_REF)) addIssue(repo.owner, repo.name, Number(m[1]));

  for (const m of text.matchAll(URL_REF)) {
    const raw = m[0].replace(/[.,;:!?]+$/, '');
    let url: URL;
    try {
      url = new URL(raw);
    } catch {
      continue;
    }
    const segs = url.pathname.split('/').filter((s) => s.length > 0);
    const isGithub = url.protocol === 'https:' && url.hostname === 'github.com';
    if (isGithub && segs.length >= 4 && (segs[2] === 'issues' || segs[2] === 'pull') && /^\d+$/.test(segs[3]!)) {
      addIssue(segs[0]!, segs[1]!, Number(segs[3]));
      continue;
    }
    if (isGithub && segs.length >= 5 && segs[2] === 'blob' && sameRepo(segs[0]!, segs[1]!, repo)) {
      addDoc(segs.slice(4).join('/'));
      continue;
    }
    addMissing(redactRef(raw), 'host_not_allowlisted');
  }

  for (const m of text.matchAll(MD_LINK_REL)) addDoc(m[1]!);
  for (const m of text.matchAll(BARE_DOC)) addDoc(m[1]!);

  return { issues, docs, missing };
}

function sameRepo(owner: string, name: string, repo: { owner: string; name: string }): boolean {
  return owner.toLowerCase() === repo.owner.toLowerCase() && name.toLowerCase() === repo.name.toLowerCase();
}

// ---- staleness -------------------------------------------------------------

/** An intent without a recorded head SHA cannot be verified, so it counts as stale. */
export function isStale(derivedHeadSha: string | null | undefined, currentHeadSha: string): boolean {
  return !derivedHeadSha || derivedHeadSha !== currentHeadSha;
}

// ---- failure classification -------------------------------------------------

/**
 * A log-safe summary of an error: its first line only, capped at
 * `ERROR_SUMMARY_MAX` chars. Provider/schema errors may embed raw model output
 * or request fragments, which the Intent Layer never logs in full.
 */
export function safeErrorSummary(err: unknown): string {
  const raw = err instanceof Error ? err.message : '';
  const firstLine = raw.split(/\r?\n/, 1)[0]?.trim() ?? '';
  if (!firstLine) return 'unknown error';
  return firstLine.length > ERROR_SUMMARY_MAX ? `${firstLine.slice(0, ERROR_SUMMARY_MAX)}…` : firstLine;
}

/** Map a GitHub client error to a `missing_context` reason (message text is never stored). */
export function issueFailureReason(err: unknown): MissingContext['reason'] {
  const status = (err as { status?: unknown } | null)?.status;
  if (status === 404 || status === 410) return 'not_found';
  const msg = err instanceof Error ? err.message : '';
  if (/timed? ?out|timeout/i.test(msg)) return 'timeout';
  return 'unreachable';
}

/** Display ref of an issue: `#N` in the PR's own repo, `owner/repo#N` otherwise. */
export function issueDisplayRef(i: { owner: string; name: string; number: number }, repo: { owner: string; name: string }): string {
  return sameRepo(i.owner, i.name, repo) ? `#${i.number}` : `${i.owner}/${i.name}#${i.number}`;
}

// ---- prompt block ----------------------------------------------------------

/** One skill rendered for the `## Skills / rules` prompt section. */
export function formatSkillBlock(skill: { name: string; description: string; body: string }): string {
  const parts = [`### Skill: ${skill.name}`];
  if (skill.description.trim()) parts.push(skill.description.trim());
  parts.push(skill.body.trim());
  return parts.join('\n\n');
}
