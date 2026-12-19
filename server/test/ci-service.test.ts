import { describe, expect, it } from 'vitest';
import { CiExport, CiRefreshResult, CiRun } from '@devdigest/shared';
import { ConfigError } from '../src/platform/errors.js';
import { AGENT2_ID, AGENT_ID, NOW, OTHER_WS, WS, makeAgent, makeCiEnv } from './helpers/ci-fakes.js';

const REPO = 'acme/widgets';
const open = (over: Record<string, unknown> = {}) => ({ action: 'open_pr', repo: REPO, ...over });
const gh404 = () => Object.assign(new Error('secret upstream body'), { status: 404 });

const artifact = (over: Record<string, unknown> = {}) =>
  JSON.stringify({ findings_count: 3, cost_usd: 0.1, duration_ms: 4000, agent: 'Reviewer', verdict: 'comment', ...over });

const runMeta = (id: number, over: Record<string, unknown> = {}) => ({
  id,
  url: `https://github.com/acme/widgets/actions/runs/${id}`,
  startedAt: new Date(NOW.getTime() - id * 1000).toISOString(),
  prNumber: 7,
  ...over,
});

describe('exportCi action "files" (AC-7, AC-19)', () => {
  it('returns the file set with no GitHub call, no commit and no installation', async () => {
    const env = makeCiEnv();
    let githubAsked = false;
    env.setGithub(async () => {
      githubAsked = true;
      return env.github;
    });
    env.skills.set(AGENT_ID, [{ skill: { name: 'Lint', body: 'be tidy' } }]);

    const out = CiExport.parse(await env.service.exportCi(WS, AGENT_ID, { action: 'files' }));

    expect(out.installation).toBeNull();
    expect(out.pr_url).toBeNull();
    expect(out.files.map((f) => f.path)).toEqual([
      '.devdigest/agents/reviewer.yaml',
      '.devdigest/skills/lint.md',
      '.devdigest/memory.jsonl',
      '.devdigest/runner/index.js',
      '.github/workflows/devdigest-review.yml',
    ]);
    expect(out.files.find((f) => f.path.endsWith('index.js'))).toMatchObject({ contents: '// runner', editable: false });
    expect(githubAsked).toBe(false);
    expect(env.github.ciCalls).toEqual([]);
    expect(env.github.committed).toEqual([]);
    expect(env.store.installations).toEqual([]);
  });

  it('keeps a hand-edited workflow text', async () => {
    const env = makeCiEnv();
    const out = await env.service.exportCi(WS, AGENT_ID, { action: 'files', workflow: 'name: mine\non: push\n' });
    expect(out.files.at(-1)?.contents).toBe('name: mine\non: push\n');
  });

  it('generates the workflow from triggers and post_as when none is given', async () => {
    const env = makeCiEnv();
    const out = await env.service.exportCi(WS, AGENT_ID, { action: 'files', triggers: ['opened', 'synchronize', 'reopened'], post_as: 'none' });
    const wf = out.files.at(-1)!.contents;
    expect(wf).toContain('types: [opened, synchronize, reopened]');
    expect(wf).toContain('DEVDIGEST_POST_AS: none');
  });

  it('answers 404 for an agent outside the workspace', async () => {
    const env = makeCiEnv();
    await expect(env.service.exportCi(OTHER_WS, AGENT_ID, { action: 'files' })).rejects.toMatchObject({ statusCode: 404 });
  });

  it('answers 400 for a body that breaks the contract (bad repo, bad trigger)', async () => {
    const env = makeCiEnv();
    await expect(env.service.exportCi(WS, AGENT_ID, { action: 'files', repo: 'not a repo' })).rejects.toMatchObject({ statusCode: 400 });
    await expect(env.service.exportCi(WS, AGENT_ID, { action: 'files', triggers: ['closed'] })).rejects.toMatchObject({ statusCode: 400 });
  });
});

describe('exportCi named failures create no commit and no installation (AC-18)', () => {
  const expectUntouched = (env: ReturnType<typeof makeCiEnv>) => {
    expect(env.github.committed).toEqual([]);
    expect(env.github.openedPrs).toEqual([]);
    expect(env.store.installations).toEqual([]);
  };

  it.each([
    ['an invalid workflow', { workflow: 'a: [unclosed' }, undefined, 'ci_invalid_workflow', 400],
    ['an unsupported target', { target: 'circle' }, undefined, 'ci_unsupported_target', 400],
    ['an unsupported provider', {}, { provider: 'anthropic' as const }, 'ci_unsupported_provider', 400],
  ])('%s is refused before any GitHub call', async (_name, body, agentOver, code, status) => {
    const env = makeCiEnv();
    if (agentOver) env.agents.set(AGENT_ID, makeAgent(agentOver));
    let githubAsked = false;
    env.setGithub(async () => {
      githubAsked = true;
      return env.github;
    });
    await expect(env.service.exportCi(WS, AGENT_ID, open(body))).rejects.toMatchObject({ code, statusCode: status });
    expect(githubAsked).toBe(false);
    expect(env.github.ciCalls).toEqual([]);
    expectUntouched(env);
  });

  it('a missing runner bundle is a 503 before any GitHub call', async () => {
    const env = makeCiEnv({ bundle: null });
    await expect(env.service.exportCi(WS, AGENT_ID, open())).rejects.toMatchObject({ code: 'ci_runner_missing', statusCode: 503 });
    expect(env.github.ciCalls).toEqual([]);
    expectUntouched(env);
  });

  it('a missing runner bundle also fails the files action', async () => {
    const env = makeCiEnv({ bundle: null });
    await expect(env.service.exportCi(WS, AGENT_ID, { action: 'files' })).rejects.toMatchObject({ code: 'ci_runner_missing' });
  });

  it('open_pr without a repository is a 400', async () => {
    const env = makeCiEnv();
    await expect(env.service.exportCi(WS, AGENT_ID, { action: 'open_pr' })).rejects.toMatchObject({ code: 'ci_repo_required', statusCode: 400 });
    expectUntouched(env);
  });

  it('another agent in the same repository is a 409, whatever the letter case', async () => {
    const env = makeCiEnv();
    env.agents.set(AGENT2_ID, makeAgent({ id: AGENT2_ID, name: 'Other' }));
    await env.store.upsertInstallation({ workspaceId: WS, agentId: AGENT2_ID, repo: REPO, exportedVersion: 1, prUrl: null });
    await expect(env.service.exportCi(WS, AGENT_ID, open({ repo: 'Acme/Widgets' }))).rejects.toMatchObject({ code: 'ci_repo_conflict', statusCode: 409 });
    expect(env.github.ciCalls).toEqual([]);
    expect(env.github.committed).toEqual([]);
    expect(env.store.installations).toHaveLength(1);
  });

  it('a missing GitHub token is a 400 with its own code', async () => {
    const env = makeCiEnv();
    env.setGithub(async () => {
      throw new ConfigError('GITHUB_TOKEN is not configured');
    });
    await expect(env.service.exportCi(WS, AGENT_ID, open())).rejects.toMatchObject({ code: 'ci_github_token_missing', statusCode: 400 });
    expectUntouched(env);
  });

  it.each([404, 403])('GitHub answering %i for the repository is "not accessible" (400)', async (status) => {
    const env = makeCiEnv();
    env.github.defaultBranchError = Object.assign(new Error('boom'), { status });
    await expect(env.service.exportCi(WS, AGENT_ID, open())).rejects.toMatchObject({ code: 'ci_repo_not_accessible', statusCode: 400 });
    expectUntouched(env);
  });

  it('a token that lacks the workflow scope is a 403', async () => {
    const env = makeCiEnv();
    env.github.scopes = ['repo'];
    await expect(env.service.exportCi(WS, AGENT_ID, open())).rejects.toMatchObject({ code: 'ci_missing_workflow_scope', statusCode: 403 });
    expectUntouched(env);
  });

  it('a token whose scopes GitHub does not report (fine-grained) is let through', async () => {
    const env = makeCiEnv();
    env.github.scopes = null;
    const out = await env.service.exportCi(WS, AGENT_ID, open());
    expect(out.installation).not.toBeNull();
  });

  it('any other GitHub failure becomes one generic 502 that never carries the raw body', async () => {
    const env = makeCiEnv();
    env.github.defaultBranchError = Object.assign(new Error('secret upstream body'), { status: 500 });
    const err = await env.service.exportCi(WS, AGENT_ID, open()).catch((e: unknown) => e);
    expect(err).toMatchObject({ code: 'external_service_error', statusCode: 502, message: 'GitHub request failed' });
    expect(JSON.stringify(err)).not.toContain('secret upstream body');
    expect((err as { details?: unknown }).details).toBeUndefined();
    expectUntouched(env);
  });

  it('checks the target before the provider, and the provider before the workflow YAML', async () => {
    const env = makeCiEnv();
    env.agents.set(AGENT_ID, makeAgent({ provider: 'openai' }));
    await expect(env.service.exportCi(WS, AGENT_ID, open({ target: 'jenkins', workflow: 'a: [' }))).rejects.toMatchObject({ code: 'ci_unsupported_target' });
    await expect(env.service.exportCi(WS, AGENT_ID, open({ workflow: 'a: [' }))).rejects.toMatchObject({ code: 'ci_unsupported_provider' });
  });
});

describe('exportCi open_pr', () => {
  it('commits ONE commit to devdigest/ci from the default branch, opens a PR and records the installation (AC-15)', async () => {
    const env = makeCiEnv();
    env.github.defaultBranch = 'trunk';
    const wf = 'name: hand edited\non: pull_request\n';

    const out = CiExport.parse(await env.service.exportCi(WS, AGENT_ID, open({ workflow: wf, repo: 'Acme/Widgets' })));

    expect(env.github.committed).toHaveLength(1);
    expect(env.github.committed[0]).toMatchObject({ branch: 'devdigest/ci', base: 'trunk' });
    // The workflow in the commit is exactly the one the user saw.
    const committed = env.github.committed[0]!.files.find((f) => f.path === '.github/workflows/devdigest-review.yml');
    expect(committed?.contents).toBe(wf);
    expect(env.github.committed[0]!.files.map((f) => f.path)).toContain('.devdigest/runner/index.js');
    expect(env.github.openedPrs).toEqual([
      expect.objectContaining({ title: 'Add DevDigest CI review', head: 'devdigest/ci', base: 'trunk' }),
    ]);
    expect(out.pr_url).toBe('https://github.com/mock/mock/pull/1');
    expect(out.installation).toMatchObject({
      agent_id: AGENT_ID,
      repo: 'acme/widgets',
      target_type: 'gha',
      status: 'pr_open',
      exported_version: 2,
      pr_url: 'https://github.com/mock/mock/pull/1',
    });
    expect(env.store.installations).toHaveLength(1);
  });

  it('calls GitHub in the documented order, with the scope check before any write', async () => {
    const env = makeCiEnv();
    await env.service.exportCi(WS, AGENT_ID, open());
    expect(env.github.ciCalls.map((c) => c.method)).toEqual(['getDefaultBranch', 'tokenScopes']);
    expect(env.github.committed).toHaveLength(1);
  });

  it('adds one commit, reuses the open PR and updates the installation row (AC-16)', async () => {
    const env = makeCiEnv();
    await env.service.exportCi(WS, AGENT_ID, open());
    env.agents.set(AGENT_ID, makeAgent({ version: 5 }));

    const out = await env.service.exportCi(WS, AGENT_ID, open());

    expect(env.github.committed).toHaveLength(2);
    // An open PR exists, so the branch is built on, not reset.
    expect(env.github.committed[1]!.resetToBase).toBe(false);
    expect(env.github.openedPrs).toHaveLength(1);
    expect(env.store.installations).toHaveLength(1);
    expect(out.installation?.exported_version).toBe(5);
    expect(out.pr_url).toBe('https://github.com/mock/mock/pull/1');
  });

  it('resets the branch to the default head and opens a new PR when none is open (AC-17)', async () => {
    const env = makeCiEnv();

    await env.service.exportCi(WS, AGENT_ID, open());

    expect(env.github.committed[0]!.resetToBase).toBe(true);
    expect(env.github.openedPrs).toHaveLength(1);
  });

  it('records nothing when opening the PR fails after the commit (Q32)', async () => {
    const env = makeCiEnv();
    env.github.openPullRequest = async () => {
      throw gh404();
    };
    await expect(env.service.exportCi(WS, AGENT_ID, open())).rejects.toMatchObject({ code: 'external_service_error', message: 'GitHub request failed' });
    expect(env.github.committed).toHaveLength(1);
    expect(env.store.installations).toEqual([]);
  });

  it('lets the same agent export again to the same repository (no 409 against itself)', async () => {
    const env = makeCiEnv();
    await env.service.exportCi(WS, AGENT_ID, open());
    await expect(env.service.exportCi(WS, AGENT_ID, open())).resolves.toBeDefined();
  });
});

describe('listInstallations', () => {
  it('lists the agent installations as contract DTOs', async () => {
    const env = makeCiEnv();
    await env.service.exportCi(WS, AGENT_ID, open());
    const list = await env.service.listInstallations(WS, AGENT_ID);
    expect(list).toEqual([
      expect.objectContaining({ agent_id: AGENT_ID, repo: 'acme/widgets', status: 'pr_open', exported_version: 2, installed_at: NOW.toISOString() }),
    ]);
  });

  it('is 404 for an unknown agent', async () => {
    const env = makeCiEnv();
    await expect(env.service.listInstallations(WS, AGENT2_ID)).rejects.toMatchObject({ statusCode: 404 });
  });
});

describe('refreshRuns ingest (AC-20..22)', () => {
  const install = async (env: ReturnType<typeof makeCiEnv>, repo = REPO, agentId = AGENT_ID) => {
    await env.store.upsertInstallation({ workspaceId: WS, agentId, repo, exportedVersion: 1, prUrl: null });
  };

  it('reads the 30 newest runs of the workflow file and stores each valid artifact once', async () => {
    const env = makeCiEnv();
    await install(env);
    env.github.workflowRuns[REPO] = Array.from({ length: 31 }, (_, i) => runMeta(i + 1));
    for (let i = 1; i <= 31; i++) env.github.artifacts[`${REPO}#${i}`] = artifact();

    const res = CiRefreshResult.parse(await env.service.refreshRuns(WS));

    const list = env.github.ciCalls.find((c) => c.method === 'listWorkflowRuns')!;
    expect(list.args.slice(1)).toEqual(['devdigest-review.yml', 30]);
    expect(env.github.ciCalls.filter((c) => c.method === 'readRunArtifact')).toHaveLength(30);
    expect(res).toEqual({ new_runs: 30, failed_repos: [] });
    expect(env.store.runs).toHaveLength(30);
  });

  it('reads the artifact named devdigest-result, file devdigest-result.json, capped at 1 MB', async () => {
    const env = makeCiEnv();
    await install(env);
    env.github.workflowRuns[REPO] = [runMeta(1)];
    env.github.artifacts[`${REPO}#1`] = artifact();
    await env.service.refreshRuns(WS);
    const read = env.github.ciCalls.find((c) => c.method === 'readRunArtifact')!;
    expect(read.args.slice(1)).toEqual([1, 'devdigest-result', 'devdigest-result.json', 1_000_000]);
  });

  it('stores pr_id null, source ci, status done and the installation agent and repo', async () => {
    const env = makeCiEnv();
    await install(env);
    env.github.workflowRuns[REPO] = [runMeta(9)];
    env.github.artifacts[`${REPO}#9`] = artifact({ verdict: 'request_changes', agent_id: 'forged', repo: 'evil/x' });
    await env.service.refreshRuns(WS);
    expect(env.store.runs[0]).toMatchObject({
      prId: null,
      source: 'ci',
      status: 'done',
      agentId: AGENT_ID,
      repo: REPO,
      githubRunId: 9,
      verdict: 'request_changes',
      findingsCount: 3,
      prNumber: 7,
    });
  });

  it('skips runs without an artifact and runs whose artifact breaks the contract or is not JSON', async () => {
    const env = makeCiEnv();
    await install(env);
    env.github.workflowRuns[REPO] = [runMeta(1), runMeta(2), runMeta(3), runMeta(4)];
    env.github.artifacts[`${REPO}#1`] = artifact();
    env.github.artifacts[`${REPO}#2`] = '{ not json';
    env.github.artifacts[`${REPO}#3`] = JSON.stringify({ findings_count: 'many' });
    // run 4: no artifact at all
    const res = await env.service.refreshRuns(WS);
    expect(res.new_runs).toBe(1);
    expect(env.store.runs.map((r) => r.githubRunId)).toEqual([1]);
  });

  it('is idempotent: a second refresh inserts nothing and does not re-read stored runs (AC-21)', async () => {
    const env = makeCiEnv();
    await install(env);
    env.github.workflowRuns[REPO] = [runMeta(1), runMeta(2)];
    env.github.artifacts[`${REPO}#1`] = artifact();
    env.github.artifacts[`${REPO}#2`] = artifact();
    await env.service.refreshRuns(WS);
    const reads = env.github.ciCalls.filter((c) => c.method === 'readRunArtifact').length;

    const second = await env.service.refreshRuns(WS);

    expect(second.new_runs).toBe(0);
    expect(env.store.runs).toHaveLength(2);
    expect(env.github.ciCalls.filter((c) => c.method === 'readRunArtifact')).toHaveLength(reads);
  });

  it('one repository failing still ingests the others and names the failed one (AC-22)', async () => {
    const env = makeCiEnv();
    env.agents.set(AGENT2_ID, makeAgent({ id: AGENT2_ID }));
    await install(env, 'acme/broken');
    await install(env, 'acme/fine', AGENT2_ID);
    env.github.listRunsErrors['acme/broken'] = Object.assign(new Error('rate limit'), { status: 403 });
    env.github.workflowRuns['acme/fine'] = [runMeta(5)];
    env.github.artifacts['acme/fine#5'] = artifact();

    const res = await env.service.refreshRuns(WS);

    expect(res).toEqual({ new_runs: 1, failed_repos: ['acme/broken'] });
    expect(env.store.runs.map((r) => r.githubRunId)).toEqual([5]);
  });

  it('an artifact read error skips that run, keeps the others and flags the repository', async () => {
    const env = makeCiEnv();
    await install(env);
    env.github.workflowRuns[REPO] = [runMeta(1), runMeta(2)];
    env.github.artifacts[`${REPO}#2`] = artifact();
    env.github.artifactErrors[`${REPO}#1`] = new Error('expired');

    const res = await env.service.refreshRuns(WS);

    expect(res).toEqual({ new_runs: 1, failed_repos: [REPO] });
  });

  it('only walks the installations of the caller workspace', async () => {
    const env = makeCiEnv();
    await env.store.upsertInstallation({ workspaceId: OTHER_WS, agentId: AGENT2_ID, repo: 'other/repo', exportedVersion: 1, prUrl: null });
    const res = await env.service.refreshRuns(WS);
    expect(res).toEqual({ new_runs: 0, failed_repos: [] });
    expect(env.github.ciCalls).toEqual([]);
  });

  it('keeps a non-github run url out of the stored row', async () => {
    const env = makeCiEnv();
    await install(env);
    env.github.workflowRuns[REPO] = [runMeta(1, { url: 'https://evil.example/run' })];
    env.github.artifacts[`${REPO}#1`] = artifact();
    await env.service.refreshRuns(WS);
    expect(env.store.runs[0]!.runUrl).toBeNull();
  });
});

describe('listRuns (AC-24, AC-1)', () => {
  const seed = async (env: ReturnType<typeof makeCiEnv>, n: number, agentId = AGENT_ID) => {
    const rows = Array.from({ length: n }, (_, i) => ({
      workspaceId: WS,
      agentId,
      repo: REPO,
      prNumber: i,
      githubRunId: (agentId === AGENT_ID ? 0 : 10_000) + i + 1,
      runUrl: null,
      verdict: null,
      findingsCount: 0,
      costUsd: null,
      durationMs: null,
      ranAt: new Date(NOW.getTime() - i * 1000),
      status: 'done' as const,
      source: 'ci' as const,
      prId: null,
    }));
    await env.store.insertCiRuns(rows);
  };

  it('returns the newest 50 without an agent filter', async () => {
    const env = makeCiEnv();
    await seed(env, 51);
    const list = await env.service.listRuns(WS);
    expect(list).toHaveLength(50);
    expect(list[0]!.ran_at).toBe(NOW.toISOString());
  });

  it('returns the newest 20 for an agent', async () => {
    const env = makeCiEnv();
    await seed(env, 21);
    expect(await env.service.listRuns(WS, AGENT_ID)).toHaveLength(20);
  });

  it('only returns the runs of the asked agent', async () => {
    const env = makeCiEnv();
    env.agents.set(AGENT2_ID, makeAgent({ id: AGENT2_ID }));
    env.store.names.set(AGENT2_ID, 'Second');
    await seed(env, 3);
    await seed(env, 2, AGENT2_ID);
    const list = await env.service.listRuns(WS, AGENT2_ID);
    expect(list).toHaveLength(2);
    expect(new Set(list.map((r) => r.agent))).toEqual(new Set(['Second']));
  });

  it('maps rows to the CiRun contract, with a null agent for a deleted one and cost kept null', async () => {
    const env = makeCiEnv();
    await seed(env, 1, 'cccccccc-cccc-4ccc-8ccc-cccccccccccc');
    const [run] = (await env.service.listRuns(WS)).map((r) => CiRun.parse(r));
    expect(run).toMatchObject({ agent: null, agent_id: null, cost_usd: null, source: 'ci', repo: REPO, ci_installation_id: null });
  });

  it('rejects a malformed agent_id with 400 and an unknown agent with 404', async () => {
    const env = makeCiEnv();
    await expect(env.service.listRuns(WS, 'x')).rejects.toMatchObject({ statusCode: 400 });
    await expect(env.service.listRuns(WS, 42)).rejects.toMatchObject({ statusCode: 400 });
    await expect(env.service.listRuns(WS, AGENT2_ID)).rejects.toMatchObject({ statusCode: 404 });
  });
});
