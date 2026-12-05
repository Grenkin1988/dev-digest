import type { Embedder } from '@devdigest/shared';
import type { JobHandler, JobQueue } from '../../src/platform/jobs.js';
import type { ProjectContextDeps, ProjectRepoRef } from '../../src/modules/project-context/deps.js';
import type {
  DocChunkInput,
  DocIndexStateRow,
  DocUsage,
  ProjectContextRepository,
} from '../../src/modules/project-context/repository.js';
import { MockProjectDocSource, type MockProjectDocOptions } from '../../src/adapters/mocks.js';

/** In-memory stand-in for `ProjectContextRepository` (the real one is covered by the it test). */
export class FakeProjectContextRepo {
  agent = new Map<string, string[]>(); // `${agentId}|${repoId}` -> paths
  skill = new Map<string, string[]>();
  index: DocIndexStateRow | undefined;
  chunks: DocChunkInput[] = [];
  calls = { replaceAgentDocs: 0, replaceSkillDocs: 0, replaceDocChunks: 0 };
  usage = new Map<string, DocUsage>();

  async agentDocs(_ws: string, agentId: string, repoId: string) {
    return [...(this.agent.get(`${agentId}|${repoId}`) ?? [])];
  }
  async replaceAgentDocs(_ws: string, agentId: string, repoId: string, paths: string[]) {
    this.calls.replaceAgentDocs++;
    this.agent.set(`${agentId}|${repoId}`, [...paths]);
  }
  async skillDocs(_ws: string, skillId: string, repoId: string) {
    return [...(this.skill.get(`${skillId}|${repoId}`) ?? [])];
  }
  async replaceSkillDocs(_ws: string, skillId: string, repoId: string, paths: string[]) {
    this.calls.replaceSkillDocs++;
    this.skill.set(`${skillId}|${repoId}`, [...paths]);
  }
  async skillDocsFor(_ws: string, skillIds: string[], repoId: string) {
    const out = new Map<string, string[]>();
    for (const id of skillIds) {
      const p = this.skill.get(`${id}|${repoId}`);
      if (p) out.set(id, [...p]);
    }
    return out;
  }
  async usageCounts() {
    return this.usage;
  }
  async getIndexState() {
    return this.index;
  }
  async tryStartIndex(_ws: string, _repoId: string, staleBefore: Date) {
    if (this.index?.status === 'running' && this.index.startedAt >= staleBefore) return false;
    this.index = {
      status: 'running',
      filesIndexed: 0,
      chunksIndexed: 0,
      embeddingsOff: false,
      error: null,
      startedAt: new Date(),
      finishedAt: null,
    };
    return true;
  }
  async finishIndex(
    _ws: string,
    _repoId: string,
    r: { filesIndexed: number; chunksIndexed: number; embeddingsOff: boolean },
  ) {
    this.index = { ...this.index!, status: 'done', ...r, error: null, finishedAt: new Date() };
  }
  async failIndex(_ws: string, _repoId: string, message: string) {
    this.index = { ...this.index!, status: 'error', error: message, finishedAt: new Date() };
  }
  async replaceDocChunks(_ws: string, _repoId: string, chunks: DocChunkInput[]) {
    this.calls.replaceDocChunks++;
    this.chunks = chunks.map((c) => ({ ...c }));
  }
}

/** A job queue that records enqueues and can run the registered handler on demand. */
export class FakeJobs implements JobQueue {
  handlers = new Map<string, JobHandler>();
  enqueued: { workspaceId: string; kind: string; payload: unknown }[] = [];
  failEnqueue = false;
  register(kind: string, handler: JobHandler) {
    this.handlers.set(kind, handler);
  }
  async enqueue(workspaceId: string, kind: string, payload: unknown) {
    if (this.failEnqueue) throw new Error('queue down');
    this.enqueued.push({ workspaceId, kind, payload });
    return { id: 'job-1', done: Promise.resolve() };
  }
  async runAll() {
    for (const j of this.enqueued) await this.handlers.get(j.kind)!(j.payload, { jobId: 'job-1' });
  }
}

export const WS = 'w-test';
export const REPO_ID = '11111111-1111-4111-8111-111111111111';
export const AGENT_ID = '22222222-2222-4222-8222-222222222222';
export const SKILL_ID = '33333333-3333-4333-8333-333333333333';

export interface Harness {
  deps: ProjectContextDeps;
  repo: FakeProjectContextRepo;
  docs: MockProjectDocSource;
  jobs: FakeJobs;
  skills: { id: string; name: string }[];
  embedder: { impl: () => Promise<Embedder> };
}

/** Deps over in-memory fakes. Workspace `w-test` owns REPO_ID, AGENT_ID and SKILL_ID only. */
export function makeHarness(docOpts: MockProjectDocOptions = {}, config?: Partial<ProjectContextDeps['config']>): Harness {
  const repo = new FakeProjectContextRepo();
  const docs = new MockProjectDocSource(docOpts);
  const jobs = new FakeJobs();
  const skills: { id: string; name: string }[] = [];
  const embedder = { impl: async (): Promise<Embedder> => { throw new Error('embeddings disabled'); } };
  const repoRef: ProjectRepoRef = { ref: { owner: 'acme', name: 'widgets' }, defaultBranch: 'main' };
  const deps: ProjectContextDeps = {
    repo: repo as unknown as ProjectContextRepository,
    docs,
    config: { searchGlob: '**/{specs,docs}/**/*.md', budgetTokens: 8000, maxDocBytes: 102_400, ...config },
    jobs,
    repoRef: async (ws, id) => (ws === WS && id === REPO_ID ? repoRef : undefined),
    agentInWorkspace: async (ws, id) => ws === WS && id === AGENT_ID,
    skillInWorkspace: async (ws, id) => ws === WS && id === SKILL_ID,
    enabledAgentIds: async (ws) => (ws === WS ? [AGENT_ID] : []),
    enabledLinkedSkills: async () => skills,
    embedder: () => embedder.impl(),
    now: () => Date.now(),
  };
  return { deps, repo, docs, jobs, skills, embedder };
}
