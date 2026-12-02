/**
 * Pure argument resolution: turns the model's flat `repo` / `pr` / `agent` values
 * into validated references. Every id that later goes into a URL path is checked
 * here first (skill `security`, A05).
 */
import { messages, ToolError } from './errors.js';
import type { AgentInfo, RepoRef } from './types.js';

/** Same charset as the server's repo-ref check (server/src/modules/repos/helpers.ts:40, isValidRepoRef). */
const REPO_SEGMENT = /^[A-Za-z0-9_.-]+$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Anchored, no nested quantifiers (ReDoS-safe). */
const PR_URL = /^https?:\/\/github\.com\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)\/pull\/(\d+)(?:[/?#].*)?$/i;
const PR_NUMBER = /^#?(\d{1,9})$/;

export interface ParsedRepo {
  owner: string;
  name: string;
  fullName: string;
}

export interface ParsedPr {
  number: number;
  /** "owner/name" when the PR was given as a GitHub URL. */
  urlRepo?: string;
}

export const isUuid = (value: string): boolean => UUID.test(value);

export function parseRepo(input: string): ParsedRepo {
  const value = input.trim();
  const parts = value.split('/');
  const [owner, name] = parts;
  if (parts.length !== 2 || !owner || !name || !REPO_SEGMENT.test(owner) || !REPO_SEGMENT.test(name)) {
    throw new ToolError(messages.badRepo(input));
  }
  return { owner, name, fullName: `${owner}/${name}` };
}

export function parsePr(input: number | string): ParsedPr {
  if (typeof input === 'number') {
    if (!Number.isSafeInteger(input) || input <= 0) throw new ToolError(messages.badPr(String(input)));
    return { number: input };
  }
  const value = input.trim();
  const num = PR_NUMBER.exec(value);
  if (num?.[1]) {
    const n = Number(num[1]);
    if (n > 0) return { number: n };
  }
  const url = PR_URL.exec(value);
  if (url?.[1] && url[2] && url[3]) {
    const n = Number(url[3]);
    if (Number.isSafeInteger(n) && n > 0) return { number: n, urlRepo: `${url[1]}/${url[2]}` };
  }
  throw new ToolError(messages.badPr(input));
}

/** A PR URL must point at the same repo as `repo` (case-insensitive, like GitHub). */
export function checkPrRepo(pr: ParsedPr, repo: ParsedRepo): void {
  if (pr.urlRepo && pr.urlRepo.toLowerCase() !== repo.fullName.toLowerCase()) {
    throw new ToolError(messages.prUrlMismatch(pr.urlRepo, repo.fullName));
  }
}

export function matchRepo(repos: readonly RepoRef[], repo: ParsedRepo): RepoRef {
  const wanted = repo.fullName.toLowerCase();
  const found = repos.find((r) => r.full_name.toLowerCase() === wanted);
  if (!found) throw new ToolError(messages.repoNotConnected(repo.fullName, repos.map((r) => r.full_name)));
  return found;
}

/** Id first, then a trimmed case-insensitive exact name. Names are not unique (agents.name has no unique index). */
export function matchAgent(agents: readonly AgentInfo[], input: string): AgentInfo {
  const value = input.trim();
  if (isUuid(value)) {
    const byId = agents.find((a) => a.id.toLowerCase() === value.toLowerCase());
    if (byId) return byId;
  }
  const wanted = value.toLowerCase();
  const byName = agents.filter((a) => a.name.trim().toLowerCase() === wanted);
  if (byName.length === 1 && byName[0]) return byName[0];
  if (byName.length > 1) throw new ToolError(messages.agentAmbiguous(value, byName));
  throw new ToolError(messages.agentNotFound(value, agents.map((a) => a.name)));
}
