import type {
  AgentProjectContext,
  IndexStatus,
  ProjectDoc,
  ProjectDocList,
  ProjectDocPreview,
  ProjectDocTrace,
  SkillProjectContext,
} from '@devdigest/shared';
import { AppError, NotFoundError } from '../../platform/errors.js';
import { estimateTokens } from '../_shared/helpers.js';
import type { ProjectContextDeps, ProjectRepoRef } from './deps.js';
import { LIST_CAP, MAX_ATTACHED_DOCS, REINDEX_JOB_KIND, INDEX_STALE_MS, TOKEN_CACHE_MAX } from './constants.js';
import {
  LruMap,
  decodeUtf8,
  defaultBranchRef,
  isProjectDocPath,
  listView,
  makeDocMatcher,
  offendingPaths,
  packProjectContext,
  resolveEffectiveDocs,
  toAttachedDocs,
  tokensFromBytes,
  validateSave,
  type DocRead,
  type DocMatcher,
  type SelectedDoc,
} from './helpers.js';
import { loadDocsAtRef, parseReindexPayload, runReindexJob } from './index-job.js';

const NOT_CLONED = "This repository isn't cloned or synced yet.";

/** What a review run gets from the project-context module. */
export interface ProjectContextRun {
  specs: { path: string; content: string }[];
  trace: ProjectDocTrace[];
  /** `project context: …` run-log line; empty when the agent has no attached docs. */
  logLine: string;
}

export interface ResolveForRunInput {
  workspaceId: string;
  agentId: string;
  repoId: string;
  /** Ref the docs are read at: `origin/<pull.base>`, the base the review diff uses (AC-29). */
  baseRef: string;
  /** Paths changed in the PR, already loaded for the run (AC-54). */
  changedFiles: string[];
}

type Tree = { docs: SelectedDoc[] } | null;

/**
 * Application service of the Project Context folder: lists and previews a repo's
 * docs, stores ordered attachments per agent/skill, resolves the docs a review run
 * injects, and runs the manual doc index. Narrow deps only; no Drizzle, no Fastify.
 */
export class ProjectContextService {
  private readonly matcher: DocMatcher;
  /** Token estimate per blob id, so a repeat listing reads only changed docs. */
  private readonly tokenCache = new LruMap<string, number>(TOKEN_CACHE_MAX);

  constructor(private readonly deps: ProjectContextDeps) {
    this.matcher = makeDocMatcher(deps.config.searchGlob);
  }

  /** Register the `project-context.reindex` job handler (called once by the routes plugin). */
  registerJobHandlers(): void {
    this.deps.jobs.register(REINDEX_JOB_KIND, async (payload) => {
      const parsed = parseReindexPayload(payload);
      if (parsed) await runReindexJob(this.deps, parsed);
    });
  }

  // ---- Doc list and preview ---------------------------------------------------

  async listDocs(workspaceId: string, repoId: string, q?: string): Promise<ProjectDocList> {
    const repo = await this.requireRepo(workspaceId, repoId);
    const tree = await this.loadTree(repo);
    if (!tree) return { state: 'not_available', reason: NOT_CLONED };
    const view = listView(tree.docs, { q, cap: LIST_CAP });
    const [usage, tokens] = await Promise.all([
      this.deps.repo.usageCounts(workspaceId, repoId),
      this.tokensFor(repo, view.items),
    ]);
    const docs: ProjectDoc[] = view.items.map((d) => ({
      path: d.path,
      type: d.type,
      tokens: tokens.get(d.path) ?? tokensFromBytes(d.size),
      too_large: d.tooLarge,
      used_by: usage.get(d.path) ?? { agents: 0, skills: 0 },
    }));
    return {
      state: 'available',
      docs,
      truncated: view.truncated,
      total: view.total,
      search_roots: [this.deps.config.searchGlob],
    };
  }

  async previewDoc(workspaceId: string, repoId: string, path: string): Promise<ProjectDocPreview> {
    const repo = await this.requireRepo(workspaceId, repoId);
    if (!isProjectDocPath(path, this.matcher)) {
      throw new AppError('invalid_doc_path', 'Not a project doc of this repository', 400, { paths: [path] });
    }
    const tree = await this.loadTree(repo);
    if (!tree) throw new NotFoundError(NOT_CLONED);
    const doc = tree.docs.find((d) => d.path === path);
    if (!doc) throw new NotFoundError('Doc not found at the default branch');
    if (doc.tooLarge) {
      throw new AppError('doc_too_large', 'Doc is too large to preview', 413, { paths: [path] });
    }
    const bytes = (await this.deps.docs.readBlobs(repo.ref, [{ path, oid: doc.oid }])).get(path);
    if (!bytes) throw new NotFoundError('Doc not found at the default branch');
    const content = decodeUtf8(bytes);
    if (content === null) {
      throw new AppError('doc_not_utf8', 'Doc is not valid UTF-8 text', 415, { paths: [path] });
    }
    return { path, content };
  }

  // ---- Attachments -----------------------------------------------------------

  async getAgentContext(workspaceId: string, agentId: string, repoId: string): Promise<AgentProjectContext> {
    const repo = await this.requireRepo(workspaceId, repoId);
    await this.requireAgent(workspaceId, agentId);
    const attachedPaths = await this.deps.repo.agentDocs(workspaceId, agentId, repoId);
    const skills = await this.deps.enabledLinkedSkills(agentId);
    const skillPaths = await this.deps.repo.skillDocsFor(
      workspaceId,
      skills.map((s) => s.id),
      repoId,
    );
    const own = new Set(attachedPaths);
    const inheritedPaths = skills
      .map((s) => ({
        skill_id: s.id,
        skill_name: s.name,
        paths: (skillPaths.get(s.id) ?? []).filter((p) => !own.has(p)),
      }))
      .filter((s) => s.paths.length > 0);

    const tree = await this.loadTree(repo);
    if (!tree) {
      const plain = (paths: string[]) => paths.map((path) => ({ path, missing: false }));
      return {
        state: 'not_available',
        attached: plain(attachedPaths),
        inherited: inheritedPaths.map((s) => ({ skill_id: s.skill_id, skill_name: s.skill_name, docs: plain(s.paths) })),
      };
    }
    const byPath = new Map(tree.docs.map((d) => [d.path, d]));
    const tokens = await this.tokensFor(
      repo,
      [...attachedPaths, ...inheritedPaths.flatMap((s) => s.paths)]
        .map((p) => byPath.get(p))
        .filter((d): d is SelectedDoc => d !== undefined),
    );
    const tokensOf = (d: SelectedDoc) => tokens.get(d.path) ?? tokensFromBytes(d.size);
    return {
      state: 'available',
      attached: toAttachedDocs(attachedPaths, byPath, tokensOf),
      inherited: inheritedPaths.map((s) => ({
        skill_id: s.skill_id,
        skill_name: s.skill_name,
        docs: toAttachedDocs(s.paths, byPath, tokensOf),
      })),
    };
  }

  async setAgentContext(
    workspaceId: string,
    agentId: string,
    repoId: string,
    paths: string[],
  ): Promise<AgentProjectContext> {
    const repo = await this.requireRepo(workspaceId, repoId);
    await this.requireAgent(workspaceId, agentId);
    await this.validateAttachment(repo, paths);
    // No agent-version bump: attachments are not part of the version snapshot (AC-16).
    await this.deps.repo.replaceAgentDocs(workspaceId, agentId, repoId, paths);
    return this.getAgentContext(workspaceId, agentId, repoId);
  }

  async getSkillContext(workspaceId: string, skillId: string, repoId: string): Promise<SkillProjectContext> {
    const repo = await this.requireRepo(workspaceId, repoId);
    await this.requireSkill(workspaceId, skillId);
    const paths = await this.deps.repo.skillDocs(workspaceId, skillId, repoId);
    const tree = await this.loadTree(repo);
    if (!tree) {
      return { state: 'not_available', attached: paths.map((path) => ({ path, missing: false })) };
    }
    const byPath = new Map(tree.docs.map((d) => [d.path, d]));
    const tokens = await this.tokensFor(
      repo,
      paths.map((p) => byPath.get(p)).filter((d): d is SelectedDoc => d !== undefined),
    );
    return {
      state: 'available',
      attached: toAttachedDocs(paths, byPath, (d) => tokens.get(d.path) ?? tokensFromBytes(d.size)),
    };
  }

  async setSkillContext(
    workspaceId: string,
    skillId: string,
    repoId: string,
    paths: string[],
  ): Promise<SkillProjectContext> {
    const repo = await this.requireRepo(workspaceId, repoId);
    await this.requireSkill(workspaceId, skillId);
    await this.validateAttachment(repo, paths);
    await this.deps.repo.replaceSkillDocs(workspaceId, skillId, repoId, paths);
    return this.getSkillContext(workspaceId, skillId, repoId);
  }

  // ---- Review run ------------------------------------------------------------

  /**
   * The docs a run injects: the agent's attachments, then its enabled skills', first
   * occurrence wins (AC-28), each read at `baseRef` (AC-29). Runs outside any repo-intel
   * gate. Throws when the clone or ref cannot be read: the executor logs one line and
   * continues without project context (AC-34). It makes no LLM/embedding call and
   * enqueues no job (AC-31, AC-49).
   */
  async resolveForRun(input: ResolveForRunInput): Promise<ProjectContextRun> {
    const { workspaceId, agentId, repoId } = input;
    const agentPaths = await this.deps.repo.agentDocs(workspaceId, agentId, repoId);
    const skills = await this.deps.enabledLinkedSkills(agentId);
    const skillPaths = await this.deps.repo.skillDocsFor(
      workspaceId,
      skills.map((s) => s.id),
      repoId,
    );
    const resolved = resolveEffectiveDocs(
      agentPaths,
      skills.map((s) => ({ name: s.name, paths: skillPaths.get(s.id) ?? [] })),
    );
    if (resolved.length === 0) return { specs: [], trace: [], logLine: '' };

    const repo = await this.requireRepo(workspaceId, repoId);
    const loaded = await loadDocsAtRef(this.deps, this.matcher, repo, input.baseRef);
    if (!loaded) throw new Error(`cannot read ${input.baseRef} in the clone`);
    const byPath = new Map(loaded.docs.map((d) => [d.path, d]));

    const readable = resolved
      .map((r) => byPath.get(r.path))
      .filter((d): d is SelectedDoc => d !== undefined && !d.tooLarge);
    const blobs = await this.deps.docs.readBlobs(
      repo.ref,
      readable.map((d) => ({ path: d.path, oid: d.oid })),
    );

    const reads: DocRead[] = resolved.map((r): DocRead => {
      const doc = byPath.get(r.path);
      if (!doc) {
        return { ...r, outcome: { kind: isProjectDocPath(r.path, this.matcher) ? 'missing' : 'invalid_path' } };
      }
      if (doc.tooLarge) return { ...r, outcome: { kind: 'too_large', tokens: tokensFromBytes(doc.size) } };
      const bytes = blobs.get(r.path);
      if (!bytes) return { ...r, outcome: { kind: 'missing' } };
      const content = decodeUtf8(bytes);
      if (content === null) return { ...r, outcome: { kind: 'not_utf8' } };
      return { ...r, outcome: { kind: 'ok', content, tokens: estimateTokens(content) } };
    });

    const packed = packProjectContext(reads, this.deps.config.budgetTokens, new Set(input.changedFiles));
    return { specs: packed.injected, trace: packed.trace, logLine: packed.logLine };
  }

  /**
   * The docs the PR brief reads (SPEC-02 AC-18): the union of the docs attached to every
   * enabled agent and to that agent's enabled skills, in agent order then link order, the
   * first occurrence of a path wins (SI6). Read at `baseRef`. Unreadable, too-large and
   * non-UTF-8 docs are skipped. Returns `[]` without touching the clone when nothing is
   * attached; throws when the clone or ref cannot be read.
   */
  async resolveDocsForBrief(input: {
    workspaceId: string;
    repoId: string;
    baseRef: string;
  }): Promise<{ path: string; content: string }[]> {
    const { workspaceId, repoId } = input;
    const union: string[] = [];
    const seen = new Set<string>();
    for (const agentId of await this.deps.enabledAgentIds(workspaceId)) {
      const agentPaths = await this.deps.repo.agentDocs(workspaceId, agentId, repoId);
      const skills = await this.deps.enabledLinkedSkills(agentId);
      const skillPaths = await this.deps.repo.skillDocsFor(
        workspaceId,
        skills.map((s) => s.id),
        repoId,
      );
      const resolved = resolveEffectiveDocs(
        agentPaths,
        skills.map((s) => ({ name: s.name, paths: skillPaths.get(s.id) ?? [] })),
      );
      for (const r of resolved) {
        if (seen.has(r.path)) continue;
        seen.add(r.path);
        union.push(r.path);
      }
    }
    if (union.length === 0) return [];

    const repo = await this.requireRepo(workspaceId, repoId);
    const loaded = await loadDocsAtRef(this.deps, this.matcher, repo, input.baseRef);
    if (!loaded) throw new Error(`cannot read ${input.baseRef} in the clone`);
    const byPath = new Map(loaded.docs.map((d) => [d.path, d]));
    const readable = union
      .map((p) => byPath.get(p))
      .filter((d): d is SelectedDoc => d !== undefined && !d.tooLarge);
    const blobs = await this.deps.docs.readBlobs(
      repo.ref,
      readable.map((d) => ({ path: d.path, oid: d.oid })),
    );
    const out: { path: string; content: string }[] = [];
    for (const d of readable) {
      const bytes = blobs.get(d.path);
      const content = bytes ? decodeUtf8(bytes) : null;
      if (content !== null) out.push({ path: d.path, content });
    }
    return out;
  }

  // ---- Doc index -------------------------------------------------------------

  async getIndexStatus(workspaceId: string, repoId: string): Promise<IndexStatus> {
    await this.requireRepo(workspaceId, repoId);
    return this.statusOf(workspaceId, repoId);
  }

  /**
   * Refresh: claim the run and enqueue the job. While one is running (and not stale)
   * nothing is started and the running status comes back (AC-46). The route is the
   * only trigger (AC-55).
   */
  async requestReindex(workspaceId: string, repoId: string): Promise<IndexStatus> {
    await this.requireRepo(workspaceId, repoId);
    const staleBefore = new Date(this.deps.now() - INDEX_STALE_MS);
    const started = await this.deps.repo.tryStartIndex(workspaceId, repoId, staleBefore);
    if (started) {
      try {
        await this.deps.jobs.enqueue(workspaceId, REINDEX_JOB_KIND, { workspaceId, repoId });
      } catch (err) {
        await this.deps.repo.failIndex(
          workspaceId,
          repoId,
          err instanceof Error ? err.message : 'Could not start indexing',
        );
      }
    }
    return this.statusOf(workspaceId, repoId);
  }

  // ---- Internals -------------------------------------------------------------

  private async statusOf(workspaceId: string, repoId: string): Promise<IndexStatus> {
    const row = await this.deps.repo.getIndexState(workspaceId, repoId);
    if (!row) return { status: 'never', pct: 0 };
    if (row.status === 'running') return { status: 'running', pct: 0 };
    if (row.status === 'error') return { status: 'error', pct: 0, message: row.error ?? 'Indexing failed' };
    return {
      status: 'done',
      pct: 100,
      chunks_indexed: row.chunksIndexed,
      files_indexed: row.filesIndexed,
      last_indexed_at: row.finishedAt?.toISOString() ?? null,
      embeddings_off: row.embeddingsOff,
    };
  }

  private async requireRepo(workspaceId: string, repoId: string): Promise<ProjectRepoRef> {
    const repo = await this.deps.repoRef(workspaceId, repoId);
    if (!repo) throw new NotFoundError('Repo not found');
    return repo;
  }

  private async requireAgent(workspaceId: string, agentId: string): Promise<void> {
    if (!(await this.deps.agentInWorkspace(workspaceId, agentId))) throw new NotFoundError('Agent not found');
  }

  private async requireSkill(workspaceId: string, skillId: string): Promise<void> {
    if (!(await this.deps.skillInWorkspace(workspaceId, skillId))) throw new NotFoundError('Skill not found');
  }

  /** The repo's docs at `origin/<default_branch>`; `null` when there is no clone or ref (AC-7). */
  private async loadTree(repo: ProjectRepoRef): Promise<Tree> {
    const loaded = await loadDocsAtRef(this.deps, this.matcher, repo, defaultBranchRef(repo.defaultBranch));
    return loaded ? { docs: loaded.docs } : null;
  }

  /** Validate a save against the full tree: >50 paths, invalid, duplicate or too-large paths → 400 (AC-13, AC-59). */
  private async validateAttachment(repo: ProjectRepoRef, paths: string[]): Promise<void> {
    if (paths.length > MAX_ATTACHED_DOCS) {
      throw new AppError('too_many_doc_paths', `At most ${MAX_ATTACHED_DOCS} docs can be attached`, 400, {
        paths: paths.slice(MAX_ATTACHED_DOCS),
      });
    }
    const tree = await this.loadTree(repo);
    if (!tree) throw new AppError('context_not_available', NOT_CLONED, 409);
    const byPath = new Map(tree.docs.map((d) => [d.path, d]));
    const offending = offendingPaths(validateSave(paths, byPath, this.deps.config.maxDocBytes));
    if (offending.length > 0) {
      throw new AppError('invalid_doc_paths', 'Some paths cannot be attached', 400, { paths: offending });
    }
  }

  /** Token estimates (`ceil(chars / 4)`) by path; reads only blobs not seen before, never too-large ones. */
  private async tokensFor(repo: ProjectRepoRef, docs: SelectedDoc[]): Promise<Map<string, number>> {
    const out = new Map<string, number>();
    const missing: SelectedDoc[] = [];
    for (const d of docs) {
      if (d.tooLarge) {
        out.set(d.path, tokensFromBytes(d.size));
        continue;
      }
      const cached = this.tokenCache.get(d.oid);
      if (cached !== undefined) out.set(d.path, cached);
      else missing.push(d);
    }
    if (missing.length === 0) return out;
    const blobs = await this.deps.docs.readBlobs(
      repo.ref,
      missing.map((d) => ({ path: d.path, oid: d.oid })),
    );
    for (const d of missing) {
      const bytes = blobs.get(d.path);
      const text = bytes ? decodeUtf8(bytes) : null;
      const tokens = text === null ? tokensFromBytes(d.size) : estimateTokens(text);
      this.tokenCache.set(d.oid, tokens);
      out.set(d.path, tokens);
    }
    return out;
  }
}
