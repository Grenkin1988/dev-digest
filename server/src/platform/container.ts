import type {
  AuthProvider,
  SecretsProvider,
  GitHubClient,
  GitClient,
  CodeIndex,
  Embedder,
  LLMProvider,
} from '@devdigest/shared';
import type { AppConfig } from './config.js';
import type { Db } from '../db/client.js';
import { JobRunner } from './jobs.js';
import { runBus, type RunBus } from './sse.js';
import { LocalSecretsProvider } from '../adapters/secrets/local.js';
import { LocalNoAuthProvider } from '../adapters/auth/local.js';
import { OctokitGitHubClient } from '../adapters/github/octokit.js';
import { SimpleGitClient } from '../adapters/git/simple-git.js';
import { GitFileAtRefReader } from '../adapters/git/file-at-ref.js';
import { RipgrepCodeIndex } from '../adapters/codeindex/ripgrep.js';
import { OpenAIProvider } from '../adapters/llm/openai.js';
import { AnthropicProvider } from '../adapters/llm/anthropic.js';
import { OpenAIEmbedder } from '../adapters/embedder/openai.js';
import { OpenRouterProvider } from '@devdigest/reviewer-core';
import { estimateCost } from '../adapters/llm/pricing.js';
import { PriceBook } from './price-book.js';
import { ConfigError } from './errors.js';
import { AgentsRepository } from '../modules/agents/repository.js';
import { SkillsRepository } from '../modules/skills/repository.js';
import { SkillsService } from '../modules/skills/service.js';
import { ConventionsRepository } from '../modules/conventions/repository.js';
import { ConventionsService } from '../modules/conventions/service.js';
import { resolveFeatureModel } from '../modules/settings/feature-models.js';
import { IntentRepository } from '../modules/intent/repository.js';
import { IntentService } from '../modules/intent/service.js';
import type { RepoFileAtRef } from '../modules/intent/ports.js';
import { GitProjectDocSource } from '../adapters/git/project-docs.js';
import type { ProjectDocSource } from '../modules/project-context/ports.js';
import { ProjectContextRepository } from '../modules/project-context/repository.js';
import { ProjectContextService } from '../modules/project-context/service.js';
import { SmartDiffService } from '../modules/smart-diff/service.js';
import { BlastService } from '../modules/blast/service.js';
import { BriefRepository } from '../modules/brief/repository.js';
import { BriefService } from '../modules/brief/service.js';
import { ReviewRepository } from '../modules/reviews/repository.js';
import type { RepoIntel } from '../modules/repo-intel/types.js';
import { RepoIntelService } from '../modules/repo-intel/service.js';
import { RepoIntelRepository } from '../modules/repo-intel/repository.js';
import { RepoRepository } from '../modules/repos/repository.js';
import { RepoService } from '../modules/repos/service.js';
import { AgentsService } from '../modules/agents/service.js';
import { ReviewService } from '../modules/reviews/service.js';
import { MultiAgentRepository } from '../modules/multi-agent/repository.js';
import { MultiAgentService } from '../modules/multi-agent/service.js';
import { PullsRepository } from '../modules/pulls/repository.js';
import { PullsService, type PullsLogger } from '../modules/pulls/service.js';
import { SettingsRepository } from '../modules/settings/repository.js';
import { SettingsService } from '../modules/settings/service.js';
import { runCost, type CostEstimator } from '../modules/reviews/cost.js';
import { parseUnifiedDiff } from '../adapters/git/diff-parser.js';
import { REVIEW_STRATEGY } from '../modules/reviews/constants.js';
import { EvalRepository } from '../modules/eval/repository.js';
import { EvalService } from '../modules/eval/service.js';
import { type DepGraph, DepCruiseGraph } from '../adapters/depgraph/index.js';
import { type Tokenizer, TiktokenTokenizer } from '../adapters/tokenizer/index.js';
import { CiRepository } from '../modules/ci/repository.js';
import { CiService } from '../modules/ci/service.js';
import type { RunnerBundleSource } from '../modules/ci/ports.js';
import { FsRunnerBundle } from '../adapters/ci-runner/fs-bundle.js';

/** Pino-compatible logger the Container hands to services (`info` is optional for test doubles). */
export interface ContainerLogger extends PullsLogger {
  info?: (obj: unknown, msg?: string) => void;
}

/**
 * DI container. One per app instance. Holds config, db, the JobRunner,
 * the SSE bus, and lazily-constructed adapters resolved through SecretsProvider.
 *
 * Tests construct a container with `overrides` to inject mock adapters; the
 * Services depend on these interfaces, not the concrete classes.
 */

export interface ContainerOverrides {
  secrets?: SecretsProvider;
  auth?: AuthProvider;
  github?: GitHubClient;
  git?: GitClient;
  /** Read-a-file-at-a-commit port (intent module) — tests inject a hermetic double. */
  repoFiles?: RepoFileAtRef;
  /** Project-context doc reader (git objects at a ref) — tests inject an in-memory double. */
  projectDocs?: ProjectDocSource;
  /** Project-context service — route tests inject one built over in-memory deps (no DB). */
  projectContextService?: ProjectContextService;
  codeIndex?: CodeIndex;
  embedder?: Embedder;
  /** Pre-built providers by id (skip key lookup). */
  llm?: Partial<Record<'openai' | 'anthropic' | 'openrouter', LLMProvider>>;
  /** repo-intel facade (T1.1+) — tests inject mock RepoIntel implementations. */
  repoIntel?: RepoIntel;
  /** Intent service — route tests inject one built over in-memory deps (no DB). */
  intentService?: IntentService;
  /** Smart-diff service — route tests inject one built over in-memory deps (no DB). */
  smartDiffService?: SmartDiffService;
  /** Blast-radius service — route tests inject one built over in-memory deps (no DB). */
  blastService?: BlastService;
  /** PR brief service — route tests inject one built over in-memory deps (no DB). */
  briefService?: BriefService;
  /** Eval pipeline service — route tests inject one built over an in-memory store (no DB). */
  evalService?: EvalService;
  /** Multi-agent reads — route tests inject one built over in-memory deps (no DB). */
  multiAgentService?: MultiAgentService;
  /** CI export + runs service — route tests inject one built over an in-memory store (no DB). */
  ciService?: CiService;
  /** The built CI runner bundle source — tests inject an in-memory double (no filesystem). */
  runnerBundle?: RunnerBundleSource;
  /** repo-intel T3 adapters — only the indexer pipeline reads these. */
  depgraph?: DepGraph;
  tokenizer?: Tokenizer;
}

export class Container {
  readonly config: AppConfig;
  readonly db: Db;
  readonly secrets: SecretsProvider;
  readonly auth: AuthProvider;
  readonly jobs: JobRunner;
  readonly runBus: RunBus;

  private _git?: GitClient;
  private _repoFiles?: RepoFileAtRef;
  private _projectDocs?: ProjectDocSource;
  private _github?: GitHubClient;
  private _codeIndex?: CodeIndex;
  private _embedder?: Embedder;
  private llmCache = new Map<string, LLMProvider>();

  // Shared repositories for cross-cutting entities (agents, reviews/pulls,
  // runs). Constructed here, in the composition root, so consuming modules use
  // `container.agentsRepo` instead of reaching into another module's folder.
  private _agentsRepo?: AgentsRepository;
  private _skillsRepo?: SkillsRepository;
  private _reviewRepo?: ReviewRepository;
  private _repoRepo?: RepoRepository;
  private _repoIntel?: RepoIntel;
  private _repoIntelService?: RepoIntelService;
  private _depgraph?: DepGraph;
  private _tokenizer?: Tokenizer;
  private _priceBook?: PriceBook;

  // Application services — built ONCE here (the composition root) with narrow
  // dependencies; routes, job handlers and boot code read them from here.
  private _reposService?: RepoService;
  private _agentsService?: AgentsService;
  private _skillsService?: SkillsService;
  private _conventionsService?: ConventionsService;
  private _intentService?: IntentService;
  private _smartDiffService?: SmartDiffService;
  private _blastService?: BlastService;
  private _multiAgentService?: MultiAgentService;
  private _briefService?: BriefService;
  private _evalRepo?: EvalRepository;
  private _evalService?: EvalService;
  private _ciService?: CiService;
  private _projectContextService?: ProjectContextService;
  private _reviewService?: ReviewService;
  private _pullsService?: PullsService;
  private _settingsService?: SettingsService;

  /** App logger (Fastify's pino); a no-op until `buildApp` attaches one. */
  readonly log: ContainerLogger;

  constructor(
    config: AppConfig,
    db: Db,
    private overrides: ContainerOverrides = {},
    log?: ContainerLogger,
  ) {
    this.config = config;
    this.db = db;
    this.secrets = overrides.secrets ?? new LocalSecretsProvider(config.secretsPath);
    this.auth = overrides.auth ?? new LocalNoAuthProvider(db);
    this.runBus = runBus;
    this.jobs = new JobRunner(db);
    this.log = log ?? { warn: () => {} };
  }

  /** Live OpenRouter prices with the static table as fallback; never calls a model. */
  readonly estimateCost: CostEstimator = (model, tokensIn, tokensOut) =>
    this.priceBook.estimate(model, tokensIn, tokensOut);

  get repoRepo(): RepoRepository {
    return (this._repoRepo ??= new RepoRepository(this.db));
  }

  get reposService(): RepoService {
    return (this._reposService ??= new RepoService({
      repo: this.repoRepo,
      jobs: this.jobs,
      git: this.git,
    }));
  }

  get agentsService(): AgentsService {
    return (this._agentsService ??= new AgentsService({
      repo: this.agentsRepo,
      llm: (provider) => this.llm(provider),
      deleteEvalData: (ws, agentId) => this.evalRepo.deleteOwnerData(ws, { kind: 'agent', id: agentId }),
    }));
  }

  get evalRepo(): EvalRepository {
    return (this._evalRepo ??= new EvalRepository(this.db));
  }

  get evalService(): EvalService {
    if (this.overrides.evalService) return this.overrides.evalService;
    return (this._evalService ??= new EvalService({
      store: this.evalRepo,
      getAgent: (ws, id) => this.agentsRepo.getById(ws, id),
      getSkill: (ws, id) => this.skillsRepo.getById(ws, id),
      listAgents: (ws) => this.agentsRepo.list(ws),
      enabledSkills: async (agentId) => (await this.agentsRepo.enabledLinkedSkills(agentId)).map((l) => l.skill),
      findingSource: async (ws, findingId) => {
        const ctx = await this.reviewRepo.findingContext(findingId);
        if (!ctx || ctx.pull.workspaceId !== ws) return undefined;
        const { finding, review, pull } = ctx;
        const files = await new PullsRepository(this.db).listFiles(pull.id);
        return {
          workspaceId: pull.workspaceId,
          finding: {
            id: finding.id,
            file: finding.file,
            startLine: finding.startLine,
            endLine: finding.endLine,
            severity: finding.severity,
            category: finding.category,
            title: finding.title,
            state: finding.acceptedAt ? 'accepted' : finding.dismissedAt ? 'dismissed' : 'open',
          },
          agentId: review.agentId,
          pull: { title: pull.title, body: pull.body },
          files: files.map((f) => ({ path: f.path, patch: f.patch })),
        };
      },
      llm: (provider) => this.llm(provider),
      estimate: this.estimateCost,
      parseDiff: parseUnifiedDiff,
      now: () => new Date(),
      // Fire-and-forget after the 202; a JobRunner would retry a throwing handler.
      schedule: (fn) => {
        void fn().catch((err: unknown) => this.log.warn({ err }, 'eval run crashed'));
      },
      log: {
        info: (obj, msg) => this.log.info?.(obj, msg),
        warn: (obj, msg) => this.log.warn(obj, msg),
      },
      defaultStrategy: REVIEW_STRATEGY,
    }));
  }

  get ciService(): CiService {
    if (this.overrides.ciService) return this.overrides.ciService;
    return (this._ciService ??= new CiService({
      store: new CiRepository(this.db),
      agents: {
        getById: (ws, id) => this.agentsRepo.getById(ws, id),
        enabledLinkedSkills: (agentId) => this.agentsRepo.enabledLinkedSkills(agentId),
      },
      github: () => this.github(),
      runnerBundle: this.overrides.runnerBundle ?? new FsRunnerBundle(this.config.runnerBundlePath),
      now: () => new Date(),
    }));
  }

  get skillsService(): SkillsService {
    return (this._skillsService ??= new SkillsService({
      repo: this.skillsRepo,
      deleteEvalData: (ws, skillId) => this.evalRepo.deleteOwnerData(ws, { kind: 'skill', id: skillId }),
    }));
  }

  get conventionsService(): ConventionsService {
    return (this._conventionsService ??= new ConventionsService({
      repo: new ConventionsRepository(this.db),
      getRepo: (ws, id) => this.repoRepo.getById(ws, id),
      samples: (repoId, n) => this.repoIntel.getConventionSamples(repoId, n),
      readFile: (ref, path) => this.git.readFile(ref, path),
      model: (ws) => resolveFeatureModel(this, ws, 'conventions'),
      llm: (provider) => this.llm(provider),
    }));
  }

  get intentService(): IntentService {
    if (this.overrides.intentService) return this.overrides.intentService;
    return (this._intentService ??= new IntentService({
      repo: new IntentRepository(this.db),
      getPullRef: async (ws, prId) => {
        const pr = await this.reviewRepo.getPull(ws, prId);
        if (!pr) return undefined;
        const repo = await this.reviewRepo.getRepo(pr.repoId);
        if (!repo) return undefined;
        return {
          id: pr.id,
          number: pr.number,
          headSha: pr.headSha,
          repo: { id: repo.id, owner: repo.owner, name: repo.name },
        };
      },
      pullDetail: (ws, prId) => this.pullsService.detail(ws, prId),
      github: () => this.github(),
      fetchPullHead: (repo, n) => this.git.fetchPullHead(repo, n),
      repoFiles: this.repoFiles,
      model: (ws) => resolveFeatureModel(this, ws, 'review_intent'),
      llm: (provider) => this.llm(provider),
      now: () => Date.now(),
      log: {
        info: (obj, msg) => this.log.info?.(obj, msg),
        warn: (obj, msg) => this.log.warn(obj, msg),
      },
    }));
  }

  get smartDiffService(): SmartDiffService {
    if (this.overrides.smartDiffService) return this.overrides.smartDiffService;
    return (this._smartDiffService ??= new SmartDiffService({
      pullFiles: async (ws, id) => (await this.pullsService.detail(ws, id)).files,
      reviewsForPull: (ws, id) => this.reviewService.reviewsForPull(ws, id),
    }));
  }

  get multiAgentService(): MultiAgentService {
    if (this.overrides.multiAgentService) return this.overrides.multiAgentService;
    return (this._multiAgentService ??= new MultiAgentService({
      repo: new MultiAgentRepository(this.db),
      runCost: (run) => runCost(run, this.estimateCost),
    }));
  }

  get blastService(): BlastService {
    if (this.overrides.blastService) return this.overrides.blastService;
    return (this._blastService ??= new BlastService({
      pullRepoId: async (ws, id) => (await this.reviewRepo.getPull(ws, id))?.repoId,
      pullFiles: async (ws, id) => (await this.pullsService.detail(ws, id)).files,
      blastRadius: (repoId, files) => this.repoIntel.getBlastRadius(repoId, files),
      indexState: (repoId) => this.repoIntel.getIndexState(repoId),
      repoIntelEnabled: this.config.repoIntelEnabled,
      now: () => Date.now(),
      log: { info: (obj, msg) => this.log.info?.(obj, msg) },
    }));
  }

  get briefService(): BriefService {
    if (this.overrides.briefService) return this.overrides.briefService;
    return (this._briefService ??= new BriefService({
      repo: new BriefRepository(this.db),
      getPullRef: async (ws, prId) => {
        const pr = await this.reviewRepo.getPull(ws, prId);
        if (!pr) return undefined;
        const repo = await this.reviewRepo.getRepo(pr.repoId);
        if (!repo) return undefined;
        return {
          id: pr.id,
          number: pr.number,
          headSha: pr.headSha,
          repo: { id: repo.id, owner: repo.owner, name: repo.name },
        };
      },
      pullDetail: (ws, prId) => this.pullsService.detail(ws, prId),
      storedIntent: (prId) => new IntentRepository(this.db).getForPull(prId),
      blast: (ws, prId) => this.blastService.get(ws, prId),
      smartDiff: (ws, prId) => this.smartDiffService.get(ws, prId),
      docs: (input) => this.projectContextService.resolveDocsForBrief(input),
      github: () => this.github(),
      model: (ws) => resolveFeatureModel(this, ws, 'risk_brief'),
      llm: (provider) => this.llm(provider),
      now: () => Date.now(),
      log: {
        info: (obj, msg) => this.log.info?.(obj, msg),
        warn: (obj, msg) => this.log.warn(obj, msg),
      },
    }));
  }

  get projectContextService(): ProjectContextService {
    if (this.overrides.projectContextService) return this.overrides.projectContextService;
    return (this._projectContextService ??= new ProjectContextService({
      repo: new ProjectContextRepository(this.db),
      docs: this.projectDocs,
      config: this.config.projectContext,
      jobs: this.jobs,
      repoRef: async (ws, repoId) => {
        const repo = await this.repoRepo.getById(ws, repoId);
        return repo
          ? { ref: { owner: repo.owner, name: repo.name }, defaultBranch: repo.defaultBranch }
          : undefined;
      },
      agentInWorkspace: async (ws, id) => Boolean(await this.agentsRepo.getById(ws, id)),
      skillInWorkspace: async (ws, id) => Boolean(await this.skillsRepo.getById(ws, id)),
      enabledAgentIds: async (ws) => (await this.agentsRepo.listEnabled(ws)).map((a) => a.id),
      enabledLinkedSkills: async (agentId) =>
        (await this.agentsRepo.enabledLinkedSkills(agentId)).map((l) => ({ id: l.skill.id, name: l.skill.name })),
      embedder: () => this.embedder(),
      now: () => Date.now(),
    }));
  }

  get reviewService(): ReviewService {
    return (this._reviewService ??= new ReviewService({
      repo: this.reviewRepo,
      agents: this.agentsRepo,
      runBus: this.runBus,
      git: this.git,
      llm: (provider) => this.llm(provider),
      repoIntel: this.repoIntel,
      estimate: this.estimateCost,
      intent: (ws, prId) => this.intentService.forReview(ws, prId),
      projectContext: (input) => this.projectContextService.resolveForRun(input),
    }));
  }

  get pullsService(): PullsService {
    return (this._pullsService ??= new PullsService({
      repo: new PullsRepository(this.db),
      usageForPulls: (prIds, estimate) => this.reviewRepo.usageForPulls(prIds, estimate),
      github: () => this.github(),
      estimate: this.estimateCost,
      log: this.log,
    }));
  }

  get settingsService(): SettingsService {
    return (this._settingsService ??= new SettingsService({
      repo: new SettingsRepository(this.db),
      secrets: this.secrets,
      github: () => this.github(),
      githubWithToken: (token) => this.githubWithToken(token),
      llm: (provider) => this.llm(provider),
      llmWithKey: (provider, key) => this.llmWithKey(provider, key),
      invalidateSecretCaches: () => this.invalidateSecretCaches(),
    }));
  }

  get git(): GitClient {
    if (this.overrides.git) return this.overrides.git;
    this._git ??= new SimpleGitClient(this.config.cloneDir, {
      getToken: () => this.secrets.get('GITHUB_TOKEN'),
    });
    return this._git;
  }

  /** `git show <sha>:<path>` against the clone (intent module's module-local port). */
  get repoFiles(): RepoFileAtRef {
    if (this.overrides.repoFiles) return this.overrides.repoFiles;
    this._repoFiles ??= new GitFileAtRefReader((repo) => this.git.clonePathFor(repo));
    return this._repoFiles;
  }

  /** Reads project docs from git objects of the clone (project-context module's port). */
  get projectDocs(): ProjectDocSource {
    if (this.overrides.projectDocs) return this.overrides.projectDocs;
    this._projectDocs ??= new GitProjectDocSource((repo) => this.git.clonePathFor(repo));
    return this._projectDocs;
  }

  get agentsRepo(): AgentsRepository {
    return (this._agentsRepo ??= new AgentsRepository(this.db));
  }

  get skillsRepo(): SkillsRepository {
    return (this._skillsRepo ??= new SkillsRepository(this.db));
  }

  get reviewRepo(): ReviewRepository {
    return (this._reviewRepo ??= new ReviewRepository(this.db));
  }

  get codeIndex(): CodeIndex {
    if (this.overrides.codeIndex) return this.overrides.codeIndex;
    this._codeIndex ??= new RipgrepCodeIndex(this.git);
    return this._codeIndex;
  }

  /**
   * The repo-intel facade (T1.1). All higher-level features (reviews,
   * blast/onboarding migrations, phantom-gate) code against this interface.
   * Tests inject a mock via `ContainerOverrides.repoIntel`.
   */
  get repoIntel(): RepoIntel {
    if (this.overrides.repoIntel) return this.overrides.repoIntel;
    return (this._repoIntel ??= this.repoIntelService);
  }

  /**
   * The concrete repo-intel service. Always real (even when tests override the
   * `repoIntel` facade), because its indexer owns the INDEX / REFRESH / RESYNC
   * job handlers that `repos` enqueues.
   */
  get repoIntelService(): RepoIntelService {
    return (this._repoIntelService ??= new RepoIntelService({
      repo: new RepoIntelRepository(this.db),
      git: this.git,
      codeIndex: this.codeIndex,
      depgraph: this.depgraph,
      tokenizer: this.tokenizer,
      jobs: this.jobs,
      enabled: this.config.repoIntelEnabled,
    }));
  }

  /** Import-graph builder (dependency-cruiser). T3 indexer pipeline only. */
  get depgraph(): DepGraph {
    if (this.overrides.depgraph) return this.overrides.depgraph;
    this._depgraph ??= new DepCruiseGraph();
    return this._depgraph;
  }

  /** Token counter (js-tiktoken) for the repo-map budget search. */
  get tokenizer(): Tokenizer {
    if (this.overrides.tokenizer) return this.overrides.tokenizer;
    this._tokenizer ??= new TiktokenTokenizer();
    return this._tokenizer;
  }

  /**
   * Live OpenRouter pricing for cost attribution. The lister builds a bare
   * OpenRouter provider just for `/models` (no estimator needed) and degrades to
   * `[]` when no key is configured; the static `estimateCost` table is the
   * fallback for OpenAI/Anthropic and a cold/cold-failed cache.
   */
  get priceBook(): PriceBook {
    this._priceBook ??= new PriceBook(async () => {
      try {
        const key = await this.secrets.get('OPENROUTER_API_KEY');
        if (!key) return [];
        return await new OpenRouterProvider(key).listModels();
      } catch {
        return [];
      }
    }, estimateCost);
    return this._priceBook;
  }

  async github(): Promise<GitHubClient> {
    if (this.overrides.github) return this.overrides.github;
    if (this._github) return this._github;
    const token = await this.secrets.get('GITHUB_TOKEN');
    if (!token) throw new ConfigError('GITHUB_TOKEN is not configured');
    this._github = new OctokitGitHubClient(token);
    return this._github;
  }

  /** Resolve an LLM provider by id; constructs from the secret key, cached. */
  async llm(id: 'openai' | 'anthropic' | 'openrouter'): Promise<LLMProvider> {
    const injected = this.overrides.llm?.[id];
    if (injected) return injected;
    const cached = this.llmCache.get(id);
    if (cached) return cached;
    const provider = await this.buildLlm(id);
    this.llmCache.set(id, provider);
    return provider;
  }

  /**
   * S11 (security hardening) — a provider built from a CANDIDATE key,
   * neither read from nor written to the secrets store and not cached. Used
   * by "Test connection" so a typo is verified before it can overwrite a
   * working key.
   */
  async llmWithKey(id: 'openai' | 'anthropic' | 'openrouter', key: string): Promise<LLMProvider> {
    const injected = this.overrides.llm?.[id];
    if (injected) return injected;
    return this.buildLlm(id, key);
  }

  /** S11 — a GitHub client for a candidate token, not persisted or cached. */
  githubWithToken(token: string): GitHubClient {
    return this.overrides.github ?? new OctokitGitHubClient(token);
  }

  private async buildLlm(
    id: 'openai' | 'anthropic' | 'openrouter',
    keyOverride?: string,
  ): Promise<LLMProvider> {
    if (id === 'openai') {
      const key = keyOverride ?? (await this.secrets.get('OPENAI_API_KEY'));
      if (!key) throw new ConfigError('OPENAI_API_KEY is not configured');
      return new OpenAIProvider(key);
    }
    if (id === 'openrouter') {
      // Single OpenRouter provider lives in reviewer-core (shared with the CI
      // runner); inject the PriceBook so cost attribution uses LIVE OpenRouter
      // prices (with the static table as a fallback) rather than a hardcoded one.
      const key = keyOverride ?? (await this.secrets.get('OPENROUTER_API_KEY'));
      if (!key) throw new ConfigError('OPENROUTER_API_KEY is not configured');
      return new OpenRouterProvider(key, {
        estimateCost: (model, tokensIn, tokensOut) =>
          this.priceBook.estimate(model, tokensIn, tokensOut),
      });
    }
    const key = keyOverride ?? (await this.secrets.get('ANTHROPIC_API_KEY'));
    if (!key) throw new ConfigError('ANTHROPIC_API_KEY is not configured');
    return new AnthropicProvider(key);
  }

  async embedder(): Promise<Embedder> {
    // Injected embedders (tests) always win. Otherwise embeddings are gated by
    // config: when disabled we throw BEFORE constructing the OpenAI client, so
    // the app makes ZERO OpenAI requests. All callers wrap this in try/catch and
    // degrade gracefully (memory/RAG simply returns no hits).
    if (this.overrides.embedder) return this.overrides.embedder;
    if (!this.config.embeddingsEnabled) {
      throw new ConfigError('Embeddings are disabled (set EMBEDDINGS_ENABLED=true to enable memory/RAG)');
    }
    if (this._embedder) return this._embedder;
    const openai = await this.llm('openai');
    this._embedder = new OpenAIEmbedder(openai);
    return this._embedder;
  }

  /**
   * Drop cached provider clients so the next resolve picks up changed secrets.
   * Call after persisting a new API key/PAT via SecretsProvider.set.
   */
  invalidateSecretCaches(): void {
    this.llmCache.clear();
    this._github = undefined;
    this._embedder = undefined;
  }
}
