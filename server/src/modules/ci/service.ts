import {
  CiExportInput,
  CiResultArtifact,
  type CiExport,
  type CiInstallation,
  type CiRefreshResult,
  type CiRun,
  type GitHubClient,
  type RepoRef,
} from '@devdigest/shared';
import { z } from 'zod';
import { AppError, ConfigError, ExternalServiceError, NotFoundError } from '../../platform/errors.js';
import {
  AGENT_CI_RUNS_LIMIT,
  ARTIFACT_NAME,
  CI_BRANCH,
  CI_ERROR,
  CI_RUNS_LIMIT,
  COMMIT_MESSAGE,
  MAX_ARTIFACT_BYTES,
  PR_BODY,
  PR_TITLE,
  RESULT_FILE,
  RUNS_PER_INSTALLATION,
  WORKFLOW_FILE,
} from './constants.js';
import { artifactToRunRow, buildCiFiles, parseRepo } from './helpers.js';
import type {
  CiAgent,
  CiInstallationRecord,
  CiLinkedSkill,
  CiRunRecord,
  CiStore,
  NewCiRun,
  RunnerBundleSource,
} from './ports.js';
import { generateWorkflow, isValidYaml } from './workflow.js';

/** Narrow view of the agents module this service needs (never the Container). */
export interface CiAgentsPort {
  getById(workspaceId: string, id: string): Promise<CiAgent | undefined>;
  enabledLinkedSkills(agentId: string): Promise<CiLinkedSkill[]>;
}

export interface CiServiceDeps {
  store: CiStore;
  agents: CiAgentsPort;
  github: () => Promise<GitHubClient>;
  runnerBundle: RunnerBundleSource;
  now: () => Date;
}

const AgentIdQuery = z.string().uuid();

const toRef = (fullName: string): RepoRef => {
  const [owner, name] = fullName.split('/') as [string, string];
  return { owner, name };
};

const statusOf = (err: unknown): number | undefined =>
  (err as { status?: number } | null)?.status ?? (err as { statusCode?: number } | null)?.statusCode;

/**
 * Any GitHub failure that has no named code becomes ONE generic error: the upstream body
 * and message are never forwarded (they can carry repository details).
 */
async function guarded<T>(call: () => Promise<T>): Promise<T> {
  try {
    return await call();
  } catch (err) {
    if (err instanceof AppError) throw err;
    throw new ExternalServiceError('GitHub request failed');
  }
}

/**
 * CI export + ingest (SPEC-05). Builds the file set an agent ships to a repository, opens
 * the install PR through the `GitHubClient` port, records the installation, and ingests
 * the `devdigest-result` artifacts of past runs as `agent_runs` rows (`source='ci'`,
 * `pr_id` always null so no PR view ever sees them).
 */
export class CiService {
  constructor(private readonly deps: CiServiceDeps) {}

  async exportCi(workspaceId: string, agentId: string, body: unknown): Promise<CiExport> {
    const agent = await this.requireAgent(workspaceId, agentId);
    const parsed = CiExportInput.safeParse(body ?? {});
    if (!parsed.success) {
      throw new AppError('invalid_input', 'Invalid export request', 400, {
        fields: parsed.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
      });
    }
    const input = parsed.data;

    // 1. Checks that need no GitHub call, in this order (AC-18).
    if (input.target !== 'gha') {
      throw new AppError(CI_ERROR.UNSUPPORTED_TARGET, 'Only GitHub Actions is supported for now', 400);
    }
    if (agent.provider !== 'openrouter') {
      throw new AppError(CI_ERROR.UNSUPPORTED_PROVIDER, 'CI export supports OpenRouter agents only', 400);
    }
    if (input.workflow !== undefined && !isValidYaml(input.workflow)) {
      throw new AppError(CI_ERROR.INVALID_WORKFLOW, 'The workflow is not valid YAML', 400);
    }
    const runner = await this.deps.runnerBundle.read();
    if (runner === null) {
      throw new AppError(CI_ERROR.RUNNER_MISSING, 'The CI runner bundle is not built on this server', 503);
    }

    const skills = (await this.deps.agents.enabledLinkedSkills(agent.id)).map((l) => l.skill);
    const files = buildCiFiles({
      agent,
      skills,
      runner,
      workflow: input.workflow ?? generateWorkflow({ triggers: input.triggers, postAs: input.post_as }),
    });

    if (input.action === 'files') return { installation: null, files, pr_url: null };

    // 2. open_pr: the repository, then the one-agent-per-repository rule, then GitHub.
    if (input.repo === undefined) {
      throw new AppError(CI_ERROR.REPO_REQUIRED, 'A repository (owner/name) is required', 400);
    }
    const repo = parseRepo(input.repo);
    if (!repo) throw new AppError('invalid_input', 'Invalid repository', 400);

    const taken = await this.deps.store.findInstallationByRepo(workspaceId, repo.fullName);
    if (taken && taken.agentId !== agent.id) {
      throw new AppError(CI_ERROR.REPO_CONFLICT, 'Another agent is already installed in this repository', 409);
    }

    const github = await this.github();
    const ref = toRef(repo.fullName);
    const base = await this.defaultBranch(github, ref);
    // `null` = the token does not report scopes (fine-grained): let GitHub decide on write.
    const scopes = await guarded(() => github.tokenScopes());
    if (scopes !== null && !scopes.includes('workflow')) {
      throw new AppError(CI_ERROR.MISSING_WORKFLOW_SCOPE, 'The GitHub token needs the workflow scope', 403);
    }

    const openPr = await guarded(() => github.findOpenPr(ref, CI_BRANCH));
    await guarded(() =>
      github.commitFiles(ref, {
        branch: CI_BRANCH,
        base,
        message: COMMIT_MESSAGE,
        files: files.map((f) => ({ path: f.path, contents: f.contents })),
        resetToBase: !openPr,
      }),
    );
    const prUrl = openPr
      ? openPr.url
      : (await guarded(() => github.openPullRequest(ref, { title: PR_TITLE, head: CI_BRANCH, base, body: PR_BODY }))).url;

    const installation = await this.deps.store.upsertInstallation({
      workspaceId,
      agentId: agent.id,
      repo: repo.fullName,
      exportedVersion: agent.version,
      prUrl,
    });
    return { installation: this.toInstallation(installation), files, pr_url: prUrl };
  }

  async listInstallations(workspaceId: string, agentId: string): Promise<CiInstallation[]> {
    await this.requireAgent(workspaceId, agentId);
    const rows = await this.deps.store.listInstallations(workspaceId, agentId);
    return rows.map((r) => this.toInstallation(r));
  }

  /** `agentIdRaw` comes straight from the query string, so it is validated here (400, not 422). */
  async listRuns(workspaceId: string, agentIdRaw?: unknown): Promise<CiRun[]> {
    let agentId: string | undefined;
    if (agentIdRaw !== undefined) {
      const id = AgentIdQuery.safeParse(agentIdRaw);
      if (!id.success) throw new AppError('invalid_input', 'agent_id must be a valid id', 400);
      agentId = id.data;
      await this.requireAgent(workspaceId, agentId);
    }
    const rows = await this.deps.store.listCiRuns(workspaceId, {
      ...(agentId ? { agentId } : {}),
      limit: agentId ? AGENT_CI_RUNS_LIMIT : CI_RUNS_LIMIT,
    });
    return rows.map((r) => this.toRun(r));
  }

  async refreshRuns(workspaceId: string): Promise<CiRefreshResult> {
    const installations = await this.deps.store.listInstallations(workspaceId);
    const failed = new Set<string>();
    const rows: NewCiRun[] = [];

    let github: GitHubClient | undefined;
    for (const inst of installations) {
      try {
        github ??= await this.deps.github();
        const ref = toRef(inst.repo);
        const runs = (await github.listWorkflowRuns(ref, WORKFLOW_FILE, RUNS_PER_INSTALLATION)).slice(
          0,
          RUNS_PER_INSTALLATION,
        );
        const known = await this.deps.store.knownRunIds(
          workspaceId,
          runs.map((r) => r.id),
        );
        for (const run of runs) {
          if (known.has(run.id)) continue;
          try {
            const text = await github.readRunArtifact(ref, run.id, ARTIFACT_NAME, RESULT_FILE, MAX_ARTIFACT_BYTES);
            if (text === null) continue;
            const artifact = parseArtifact(text);
            if (!artifact) continue;
            rows.push(artifactToRunRow(artifact, run, inst, this.deps.now()));
          } catch {
            // One bad artifact never stops the others; the repository is still reported.
            failed.add(inst.repo);
          }
        }
      } catch {
        failed.add(inst.repo);
      }
    }

    const newRuns = await this.deps.store.insertCiRuns(rows);
    return { new_runs: newRuns, failed_repos: [...failed].sort() };
  }

  // ---- internals ----------------------------------------------------------

  private async requireAgent(workspaceId: string, agentId: string): Promise<CiAgent> {
    const agent = await this.deps.agents.getById(workspaceId, agentId);
    if (!agent) throw new NotFoundError('Agent not found');
    return agent;
  }

  private async github(): Promise<GitHubClient> {
    try {
      return await this.deps.github();
    } catch (err) {
      if (err instanceof ConfigError) {
        throw new AppError(CI_ERROR.GITHUB_TOKEN_MISSING, 'The GitHub token is not configured', 400);
      }
      throw new ExternalServiceError('GitHub request failed');
    }
  }

  private async defaultBranch(github: GitHubClient, ref: RepoRef): Promise<string> {
    try {
      return await github.getDefaultBranch(ref);
    } catch (err) {
      const status = statusOf(err);
      if (status === 404 || status === 403) {
        throw new AppError(CI_ERROR.REPO_NOT_ACCESSIBLE, 'The repository was not found or is not accessible', 400);
      }
      throw new ExternalServiceError('GitHub request failed');
    }
  }

  private toInstallation(r: CiInstallationRecord): CiInstallation {
    return {
      id: r.id,
      agent_id: r.agentId,
      repo: r.repo,
      target_type: r.targetType,
      installed_at: r.installedAt.toISOString(),
      status: r.status,
      exported_version: r.exportedVersion,
      pr_url: r.prUrl,
    };
  }

  private toRun(r: CiRunRecord): CiRun {
    return {
      id: r.id,
      ci_installation_id: null,
      pr_number: r.prNumber,
      ran_at: r.ranAt.toISOString(),
      status: r.status,
      findings_count: r.findingsCount,
      cost_usd: r.costUsd,
      github_url: r.runUrl,
      source: 'ci',
      agent: r.agentName,
      duration_s: r.durationMs === null ? null : r.durationMs / 1000,
      repo: r.repo,
      verdict: r.verdict,
      agent_id: r.agentId,
    };
  }
}

/** Untrusted text from a user's workflow: parse and validate at the edge; null = skip the run. */
function parseArtifact(text: string): CiResultArtifact | null {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return null;
  }
  const parsed = CiResultArtifact.safeParse(json);
  return parsed.success ? parsed.data : null;
}
