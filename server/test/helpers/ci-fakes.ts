import { MockGitHubClient, FakeRunnerBundle } from '../../src/adapters/mocks.js';
import { CiService, type CiServiceDeps } from '../../src/modules/ci/service.js';
import type {
  CiAgent,
  CiInstallationRecord,
  CiLinkedSkill,
  CiRunRecord,
  CiStore,
  NewCiRun,
  UpsertInstallation,
} from '../../src/modules/ci/ports.js';

export const WS = '11111111-1111-4111-8111-111111111111';
export const OTHER_WS = '22222222-2222-4222-8222-222222222222';
export const AGENT_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
export const AGENT2_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
export const NOW = new Date('2026-12-19T12:00:00Z');

export const makeAgent = (over: Partial<CiAgent> = {}): CiAgent => ({
  id: AGENT_ID,
  name: 'Reviewer',
  provider: 'openrouter',
  model: 'anthropic/claude-sonnet-4',
  systemPrompt: 'Review the diff.',
  strategy: 'auto',
  ciFailOn: 'critical',
  version: 2,
  ...over,
});

/** In-memory `CiStore`: the SQL is covered by `ci-store.it.test.ts`. */
export class InMemoryCiStore implements CiStore {
  installations: CiInstallationRecord[] = [];
  runs: (NewCiRun & { id: string })[] = [];
  /** Agent names by id, for the list's left join; a missing id models a deleted agent. */
  names = new Map<string, string>([[AGENT_ID, 'Reviewer']]);
  private seq = 0;

  async listInstallations(ws: string, agentId?: string): Promise<CiInstallationRecord[]> {
    return this.installations.filter((i) => i.workspaceId === ws && (!agentId || i.agentId === agentId));
  }

  async findInstallationByRepo(ws: string, repo: string): Promise<CiInstallationRecord | undefined> {
    return this.installations.find((i) => i.workspaceId === ws && i.repo.toLowerCase() === repo.toLowerCase());
  }

  async upsertInstallation(input: UpsertInstallation): Promise<CiInstallationRecord> {
    const existing = this.installations.find((i) => i.agentId === input.agentId && i.repo === input.repo);
    if (existing) {
      existing.exportedVersion = input.exportedVersion;
      existing.prUrl = input.prUrl;
      return existing;
    }
    const row: CiInstallationRecord = {
      id: `inst-${++this.seq}`,
      workspaceId: input.workspaceId,
      agentId: input.agentId,
      repo: input.repo,
      targetType: 'gha',
      status: 'pr_open',
      exportedVersion: input.exportedVersion,
      prUrl: input.prUrl,
      installedAt: NOW,
    };
    this.installations.push(row);
    return row;
  }

  async knownRunIds(ws: string, ids: number[]): Promise<Set<number>> {
    return new Set(this.runs.filter((r) => r.workspaceId === ws && ids.includes(r.githubRunId)).map((r) => r.githubRunId));
  }

  async insertCiRuns(rows: NewCiRun[]): Promise<number> {
    let added = 0;
    for (const r of rows) {
      if (this.runs.some((x) => x.githubRunId === r.githubRunId)) continue;
      this.runs.push({ ...r, id: `run-${++this.seq}` });
      added += 1;
    }
    return added;
  }

  async listCiRuns(ws: string, opts: { agentId?: string; limit: number }): Promise<CiRunRecord[]> {
    return this.runs
      .filter((r) => r.workspaceId === ws && r.source === 'ci' && (!opts.agentId || r.agentId === opts.agentId))
      .sort((a, b) => b.ranAt.getTime() - a.ranAt.getTime())
      .slice(0, opts.limit)
      .map((r) => ({
        id: r.id,
        agentId: this.names.has(r.agentId) ? r.agentId : null,
        agentName: this.names.get(r.agentId) ?? null,
        repo: r.repo,
        prNumber: r.prNumber,
        githubRunId: r.githubRunId,
        runUrl: r.runUrl,
        verdict: r.verdict,
        findingsCount: r.findingsCount,
        costUsd: r.costUsd,
        durationMs: r.durationMs,
        ranAt: r.ranAt,
        status: r.status,
      }));
  }
}

export interface CiEnv {
  service: CiService;
  store: InMemoryCiStore;
  github: MockGitHubClient;
  bundle: FakeRunnerBundle;
  agents: Map<string, CiAgent>;
  skills: Map<string, CiLinkedSkill[]>;
  /** Replace `github()` (e.g. to throw a ConfigError for a missing token). */
  setGithub: (fn: () => Promise<MockGitHubClient>) => void;
}

export function makeCiEnv(over: { bundle?: string | null } = {}): CiEnv {
  const store = new InMemoryCiStore();
  const github = new MockGitHubClient();
  const bundle = new FakeRunnerBundle(over.bundle === undefined ? '// runner' : over.bundle);
  const agents = new Map<string, CiAgent>([[AGENT_ID, makeAgent()]]);
  const skills = new Map<string, CiLinkedSkill[]>();
  let getGithub: () => Promise<MockGitHubClient> = async () => github;
  const deps: CiServiceDeps = {
    store,
    agents: {
      getById: async (ws, id) => (ws === WS ? agents.get(id) : undefined),
      enabledLinkedSkills: async (id) => skills.get(id) ?? [],
    },
    github: () => getGithub(),
    runnerBundle: bundle,
    now: () => NOW,
  };
  return {
    service: new CiService(deps),
    store,
    github,
    bundle,
    agents,
    skills,
    setGithub: (fn) => {
      getGithub = fn;
    },
  };
}
