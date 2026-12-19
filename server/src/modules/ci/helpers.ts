import { stringify } from 'yaml';
import { AgentManifest, type CiFile, type CiResultArtifact, type WorkflowRunMeta } from '@devdigest/shared';
import {
  AGENT_DIR,
  GITHUB_RUN_URL_PREFIX,
  MEMORY_PATH,
  RUNNER_PATH,
  SKILL_DIR,
  SLUG_MAX_LENGTH,
  WORKFLOW_PATH,
} from './constants.js';
import type { CiAgent, CiInstallationRecord, CiLinkedSkill, NewCiRun } from './ports.js';

/** Same shape as the `CiExportInput.repo` contract regex (GitHub owner/name rules). */
const REPO_PATTERN = /^[A-Za-z0-9][A-Za-z0-9-]{0,38}\/[A-Za-z0-9._-]{1,100}$/;

export interface ParsedRepo {
  owner: string;
  name: string;
  /** Lowercase `owner/name`, the key used for the one-agent-per-repo rule. */
  fullName: string;
}

/** Validate and lowercase an `owner/name`; null when it is not a plain GitHub repository name. */
export function parseRepo(input: string): ParsedRepo | null {
  if (!REPO_PATTERN.test(input)) return null;
  const lower = input.toLowerCase();
  const [owner, name] = lower.split('/') as [string, string];
  // The regex allows dots, so `.` and `..` would pass; they must never reach an API path.
  if (name === '.' || name === '..') return null;
  return { owner, name, fullName: lower };
}

/** File-name slug: NFKD, no combining marks, lowercase, `[^a-z0-9]+` to `-`, trimmed, 60 chars. */
export function slugify(text: string, fallback: string): string {
  const slug = text
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, SLUG_MAX_LENGTH)
    .replace(/-+$/g, '');
  return slug || fallback;
}

/** Slugs for `names` in order; a repeat gets `-2`, `-3`, ... and never collides with another. */
export function uniqueSlugs(names: readonly string[], fallback: string): string[] {
  const used = new Set<string>();
  // Names that already end in a number must keep their slug, so reserve every base first.
  const bases = names.map((n) => slugify(n, fallback));
  const taken = new Set(bases);
  const seen = new Set<string>();
  return bases.map((base) => {
    if (!seen.has(base)) {
      seen.add(base);
      used.add(base);
      return base;
    }
    let n = 2;
    while (used.has(`${base}-${n}`) || taken.has(`${base}-${n}`)) n += 1;
    const slug = `${base}-${n}`;
    used.add(slug);
    return slug;
  });
}

/** The `.devdigest/agents/<slug>.yaml` text, validated through the contract the runner reads. */
export function buildManifestYaml(agent: CiAgent, skillSlugs: readonly string[]): string {
  const manifest = AgentManifest.parse({
    name: agent.name,
    provider: agent.provider,
    model: agent.model,
    system_prompt: agent.systemPrompt,
    skills: [...skillSlugs],
    strategy: agent.strategy,
    ci_fail_on: agent.ciFailOn,
    agent_id: agent.id,
  });
  return stringify(manifest);
}

export interface BuildCiFilesInput {
  agent: CiAgent;
  /** Enabled linked skills in link order. */
  skills: readonly CiLinkedSkill['skill'][];
  runner: string;
  workflow: string;
}

/** The ordered file set of an export. Only the workflow is editable. */
export function buildCiFiles(input: BuildCiFilesInput): CiFile[] {
  const skillSlugs = uniqueSlugs(
    input.skills.map((s) => s.name),
    'skill',
  );
  const agentSlug = slugify(input.agent.name, 'agent');
  return [
    {
      path: `${AGENT_DIR}${agentSlug}.yaml`,
      contents: buildManifestYaml(input.agent, skillSlugs),
      editable: false,
    },
    ...input.skills.map((s, i) => ({
      path: `${SKILL_DIR}${skillSlugs[i]}.md`,
      contents: s.body,
      editable: false,
    })),
    { path: MEMORY_PATH, contents: '', editable: false },
    { path: RUNNER_PATH, contents: input.runner, editable: false },
    { path: WORKFLOW_PATH, contents: input.workflow, editable: true },
  ];
}

/** True for a link the UI may render: only GitHub itself. */
export function isGithubRunUrl(url: string): boolean {
  return url.startsWith(GITHUB_RUN_URL_PREFIX);
}

/**
 * The `agent_runs` row for one valid artifact. Agent and repository come from the
 * installation, never from the artifact (its text is written by a workflow in the user's
 * repo); only numbers, the verdict enum and the GitHub-supplied run URL are kept.
 */
export function artifactToRunRow(
  artifact: CiResultArtifact,
  run: WorkflowRunMeta,
  installation: CiInstallationRecord,
  now: Date,
): NewCiRun {
  const started = new Date(run.startedAt);
  return {
    workspaceId: installation.workspaceId,
    agentId: installation.agentId,
    repo: installation.repo,
    prNumber: artifact.pr_number ?? run.prNumber,
    githubRunId: run.id,
    runUrl: isGithubRunUrl(run.url) ? run.url : null,
    verdict: artifact.verdict ?? null,
    findingsCount: artifact.findings_count,
    costUsd: artifact.cost_usd,
    durationMs: artifact.duration_ms ?? null,
    ranAt: Number.isNaN(started.getTime()) ? now : started,
    status: 'done',
    source: 'ci',
    prId: null,
  };
}
