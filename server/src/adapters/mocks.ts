import type { z } from 'zod';
import type {
  LLMProvider,
  ModelInfo,
  CompletionRequest,
  CompletionResult,
  StructuredRequest,
  StructuredResult,
  Embedder,
  GitHubClient,
  RepoRef,
  PrMeta,
  PrDetail,
  GitHubReviewPayload,
  CreateReviewCommentInput,
  PrReviewComment,
  OpenPrPayload,
  CommitFilesPayload,
  WorkflowRunMeta,
  IssueMeta,
  GitClient,
  CloneOptions,
  UnifiedDiff,
  BlameLine,
  GitCommit,
  CodeIndex,
  CodeMatch,
  CodeSymbol,
  CodeReference,
  AuthProvider,
  AuthUser,
  AuthWorkspace,
  SecretsProvider,
  SecretKey,
} from '@devdigest/shared';
import { parseUnifiedDiff } from './git/diff-parser.js';
import { RepoFileError, type RepoFileAtRef } from '../modules/intent/ports.js';
import type { DocTreeEntry, ProjectDocSource } from '../modules/project-context/ports.js';
import type { RunnerBundleSource } from '../modules/ci/ports.js';

/**
 * Deterministic MOCK adapters for tests/dev — NO real network. Each mirrors the
 * adapter interface. The mock LLM returns a caller-supplied fixture (or a default)
 * for completeStructured, so review/grounding flows can be tested end-to-end.
 */

// ---------- Mock LLM ----------
export interface MockLLMOptions {
  models?: ModelInfo[];
  /** Fixture returned by completeStructured (validated against the schema). */
  structured?: unknown;
  /**
   * Per-schemaName fixtures for multi-call flows (e.g. the conventions 2-step
   * dialogue: 'ConventionFileSelection' then 'ConventionExtraction'). Looked up
   * by req.schemaName; falls back to `structured` when no entry matches.
   */
  structuredBySchema?: Record<string, unknown>;
  completionText?: string;
  embedding?: number[];
}

export class MockLLMProvider implements LLMProvider {
  readonly id: 'openai' | 'anthropic';
  public calls: { method: string; req: unknown }[] = [];

  constructor(
    id: 'openai' | 'anthropic' = 'openai',
    private opts: MockLLMOptions = {},
  ) {
    this.id = id;
  }

  async listModels(): Promise<ModelInfo[]> {
    this.calls.push({ method: 'listModels', req: null });
    return (
      this.opts.models ?? [
        { id: 'gpt-4.1', provider: this.id === 'anthropic' ? 'anthropic' : 'openai' },
      ]
    );
  }

  async complete(req: CompletionRequest): Promise<CompletionResult> {
    this.calls.push({ method: 'complete', req });
    return {
      text: this.opts.completionText ?? 'mock completion',
      model: req.model,
      tokensIn: 100,
      tokensOut: 50,
      costUsd: 0.001,
    };
  }

  async completeStructured<T>(req: StructuredRequest<T>): Promise<StructuredResult<T>> {
    this.calls.push({ method: 'completeStructured', req });
    const fixture = this.opts.structuredBySchema?.[req.schemaName] ?? this.opts.structured ?? {};
    const parsed = (req.schema as z.ZodType<T>).safeParse(fixture);
    if (!parsed.success) {
      throw new Error(`MockLLMProvider fixture failed schema: ${parsed.error.message}`);
    }
    return {
      data: parsed.data,
      model: req.model,
      tokensIn: 100,
      tokensOut: 50,
      costUsd: 0.001,
      raw: JSON.stringify(fixture),
      attempts: 1,
    };
  }

  async embed(texts: string[]): Promise<number[][]> {
    this.calls.push({ method: 'embed', req: texts });
    return texts.map(() => this.opts.embedding ?? new Array(1536).fill(0));
  }
}

// ---------- Mock Embedder ----------
export class MockEmbedder implements Embedder {
  readonly dims = 1536;
  async embed(texts: string[]): Promise<number[][]> {
    return texts.map((_, i) => new Array(1536).fill(0).map((_, j) => (i + j) % 2));
  }
}

// ---------- Mock GitHub ----------
export interface MockGitHubOptions {
  pulls?: PrMeta[];
  detail?: Partial<PrDetail>;
  login?: string;
  /** Existing inline review comments returned by listReviewComments. */
  comments?: PrReviewComment[];
}

export class MockGitHubClient implements GitHubClient {
  public posted: { n: number; review: GitHubReviewPayload }[] = [];
  public openedPrs: OpenPrPayload[] = [];
  public committed: CommitFilesPayload[] = [];
  public createdComments: CreateReviewCommentInput[] = [];

  /** CI export/ingest scripting (SPEC-06). Every field is plain data a test can set. */
  public defaultBranch = 'main';
  /** Throw this from `getDefaultBranch` (e.g. an error with `status: 404`). */
  public defaultBranchError: Error | null = null;
  /** `null` = GitHub did not report scopes. */
  public scopes: string[] | null = ['repo', 'workflow'];
  /** Workflow runs per `owner/name`, newest first. */
  public workflowRuns: Record<string, WorkflowRunMeta[]> = {};
  /** Throw from `listWorkflowRuns` for these `owner/name` repos. */
  public listRunsErrors: Record<string, Error> = {};
  /** Artifact text per `owner/name#runId`; a missing key means "no artifact". */
  public artifacts: Record<string, string | null> = {};
  /** Throw from `readRunArtifact` for these `owner/name#runId` keys. */
  public artifactErrors: Record<string, Error> = {};
  /** Every call to a CI-related method, in order (`method` + `args`). */
  public ciCalls: { method: string; args: unknown[] }[] = [];

  constructor(private opts: MockGitHubOptions = {}) {}

  async listPullRequests(_repo: RepoRef): Promise<PrMeta[]> {
    return (
      this.opts.pulls ?? [
        {
          number: 482,
          title: 'Add rate limiting to public API endpoints',
          author: 'marisa.koch',
          branch: 'feat/rate-limit-public',
          base: 'main',
          head_sha: 'a1b2c3d4',
          additions: 247,
          deletions: 38,
          files_count: 9,
          status: 'open',
          opened_at: '2026-06-01T00:00:00Z',
          updated_at: '2026-06-01T03:00:00Z',
        },
      ]
    );
  }

  async getPullRequest(_repo: RepoRef, n: number): Promise<PrDetail> {
    const base: PrDetail = {
      number: n,
      title: 'Add rate limiting to public API endpoints',
      author: 'marisa.koch',
      branch: 'feat/rate-limit-public',
      base: 'main',
      head_sha: 'a1b2c3d4',
      additions: 247,
      deletions: 38,
      files_count: 9,
      status: 'open',
      body: 'Add rate limiting. Closes #471.',
      files: [
        {
          path: 'src/config.ts',
          additions: 4,
          deletions: 0,
          patch: '@@ -10,3 +10,4 @@\n   port: 3000,\n+  stripeKey: "sk_live_xxx",\n   redisUrl: x,',
        },
      ],
      commits: [
        { sha: 'a1b2c3d4', message: 'Add limiter', author: 'marisa.koch', committed_at: null },
      ],
      linked_issue: null,
    };
    return { ...base, ...this.opts.detail };
  }

  async postReview(_repo: RepoRef, n: number, review: GitHubReviewPayload): Promise<{ id: string }> {
    this.posted.push({ n, review });
    return { id: `mock-review-${n}` };
  }

  async listReviewComments(_repo: RepoRef, _n: number): Promise<PrReviewComment[]> {
    return this.opts.comments ?? [];
  }

  async createReviewComment(
    _repo: RepoRef,
    _n: number,
    input: CreateReviewCommentInput,
  ): Promise<PrReviewComment> {
    this.createdComments.push(input);
    return {
      id: this.createdComments.length,
      path: input.path,
      line: input.line,
      original_line: input.line,
      side: input.side ?? 'RIGHT',
      body: input.body,
      user: this.opts.login ?? 'mock-user',
      created_at: '2026-06-01T00:00:00Z',
      html_url: `https://github.com/mock/mock/pull/1#discussion_r${this.createdComments.length}`,
      in_reply_to_id: input.inReplyTo ?? null,
      is_outdated: false,
    };
  }

  async openPullRequest(_repo: RepoRef, payload: OpenPrPayload): Promise<{ url: string }> {
    this.openedPrs.push(payload);
    return { url: 'https://github.com/mock/mock/pull/1' };
  }

  async commitFiles(_repo: RepoRef, payload: CommitFilesPayload): Promise<{ branch: string }> {
    this.committed.push(payload);
    return { branch: payload.branch };
  }

  async findOpenPr(_repo: RepoRef, branch: string): Promise<{ url: string } | null> {
    const pr = this.openedPrs.find((p) => p.head === branch);
    return pr ? { url: 'https://github.com/mock/mock/pull/1' } : null;
  }

  async getIssue(_repo: RepoRef, n: number): Promise<IssueMeta> {
    return { number: n, title: `Issue #${n}`, body: 'mock issue', state: 'open' };
  }

  async currentLogin(): Promise<string> {
    return this.opts.login ?? 'mock-user';
  }

  async getDefaultBranch(repo: RepoRef): Promise<string> {
    this.ciCalls.push({ method: 'getDefaultBranch', args: [repo] });
    if (this.defaultBranchError) throw this.defaultBranchError;
    return this.defaultBranch;
  }

  async tokenScopes(): Promise<string[] | null> {
    this.ciCalls.push({ method: 'tokenScopes', args: [] });
    return this.scopes;
  }

  async listWorkflowRuns(
    repo: RepoRef,
    workflowFile: string,
    limit: number,
  ): Promise<WorkflowRunMeta[]> {
    this.ciCalls.push({ method: 'listWorkflowRuns', args: [repo, workflowFile, limit] });
    const key = `${repo.owner}/${repo.name}`;
    const err = this.listRunsErrors[key];
    if (err) throw err;
    // Like GitHub, honour `per_page`: never return more than `limit`.
    return (this.workflowRuns[key] ?? []).slice(0, limit);
  }

  async readRunArtifact(
    repo: RepoRef,
    runId: number,
    artifactName: string,
    fileName: string,
    maxBytes: number,
  ): Promise<string | null> {
    this.ciCalls.push({
      method: 'readRunArtifact',
      args: [repo, runId, artifactName, fileName, maxBytes],
    });
    const key = `${repo.owner}/${repo.name}#${runId}`;
    const err = this.artifactErrors[key];
    if (err) throw err;
    return this.artifacts[key] ?? null;
  }
}

// ---------- Fake CI runner bundle ----------
/** In-memory `RunnerBundleSource` (`ContainerOverrides.runnerBundle`). `null` = not built. */
export class FakeRunnerBundle implements RunnerBundleSource {
  public reads = 0;
  constructor(private text: string | null = '// runner bundle') {}

  async read(): Promise<string | null> {
    this.reads += 1;
    return this.text;
  }
}

// ---------- Mock Git ----------
export interface MockGitOptions {
  diff?: string;
  files?: Record<string, string>;
  /** Name-only diff result (drives the incremental indexer's "changed files since X" path). */
  diffNameOnly?: string[];
  /** Override `currentHead()` so tests can simulate "sha unchanged since last index". */
  head?: string;
  /** Head `currentHead()` returns AFTER `sync()` runs — simulates fetch+reset advancing HEAD. */
  syncedHead?: string;
}

/**
 * Hermetic double for the module-local `RepoFileAtRef` port (`ContainerOverrides.repoFiles`).
 */
export class MockRepoFileAtRef implements RepoFileAtRef {
  public reads: { sha: string; path: string }[] = [];
  constructor(private files: Record<string, string | RepoFileError> = {}) {}

  async read(_repo: RepoRef, sha: string, path: string): Promise<string> {
    this.reads.push({ sha, path });
    const hit = this.files[path];
    if (hit === undefined) throw new RepoFileError('not_found', 'File not present at ref');
    if (hit instanceof RepoFileError) throw hit;
    return hit;
  }
}

export interface MockProjectDocOptions {
  /** Files in the fake tree: path → text or raw bytes. */
  files?: Record<string, string | Buffer>;
  /** Extra tree entries (e.g. a symlink `{ mode: '120000' }`) the listing returns as given. */
  extraEntries?: DocTreeEntry[];
  /** Refs that resolve; default: every ref resolves. Pass `[]` to model "not cloned". */
  refs?: string[];
}

/**
 * Hermetic double for the `ProjectDocSource` port (`ContainerOverrides.projectDocs`):
 * an in-memory tree, no git. Records every ref it was asked to resolve so a test can
 * check the run read at `origin/<base>` (AC-29).
 */
export class MockProjectDocSource implements ProjectDocSource {
  public resolved: { repo: RepoRef; ref: string }[] = [];
  private readonly blobs = new Map<string, Buffer>();

  constructor(private opts: MockProjectDocOptions = {}) {
    for (const [path, content] of Object.entries(opts.files ?? {})) {
      this.blobs.set(oidOf(path), typeof content === 'string' ? Buffer.from(content, 'utf8') : content);
    }
  }

  async resolveRef(repo: RepoRef, ref: string): Promise<string | null> {
    this.resolved.push({ repo, ref });
    if (this.opts.refs && !this.opts.refs.includes(ref)) return null;
    return 'a'.repeat(40);
  }

  async listTree(): Promise<DocTreeEntry[]> {
    const files = Object.keys(this.opts.files ?? {}).map((path) => ({
      path,
      mode: '100644',
      size: this.blobs.get(oidOf(path))?.byteLength ?? 0,
      oid: oidOf(path),
    }));
    return [...files, ...(this.opts.extraEntries ?? [])];
  }

  async readBlobs(_repo: RepoRef, entries: { path: string; oid: string }[]): Promise<Map<string, Buffer>> {
    const out = new Map<string, Buffer>();
    for (const e of entries) {
      const bytes = this.blobs.get(e.oid);
      if (bytes) out.set(e.path, bytes);
    }
    return out;
  }
}

/** Deterministic 40-hex fake blob id for a path. */
function oidOf(path: string): string {
  let h = 0;
  for (let i = 0; i < path.length; i++) h = (h * 31 + path.charCodeAt(i)) >>> 0;
  return h.toString(16).padStart(8, '0').repeat(5);
}

export class MockGitClient implements GitClient {
  public cloned: { repo: RepoRef; url: string }[] = [];
  public syncs: { repo: RepoRef; branch: string }[] = [];
  private syncedHead?: string;

  constructor(private opts: MockGitOptions = {}) {}

  clonePathFor(repo: RepoRef): string {
    return `/mock/clones/${repo.owner}/${repo.name}`;
  }
  async clone(repo: RepoRef, url: string, _opts?: CloneOptions): Promise<{ path: string }> {
    this.cloned.push({ repo, url });
    return { path: this.clonePathFor(repo) };
  }
  async fetchPullHead(): Promise<void> {}
  async sync(repo: RepoRef, branch: string): Promise<{ head: string }> {
    this.syncs.push({ repo, branch });
    // After a sync, HEAD advances to syncedHead (or stays at head if unset).
    this.syncedHead = this.opts.syncedHead ?? this.opts.head ?? 'a1b2c3d4';
    return { head: this.syncedHead };
  }
  async currentHead(): Promise<string> {
    return this.syncedHead ?? this.opts.head ?? 'a1b2c3d4';
  }
  async diffNameOnly(): Promise<string[]> {
    return this.opts.diffNameOnly ?? [];
  }
  async diff(): Promise<UnifiedDiff> {
    const raw =
      this.opts.diff ??
      'diff --git a/src/config.ts b/src/config.ts\n--- a/src/config.ts\n+++ b/src/config.ts\n@@ -10,3 +10,4 @@\n   port: 3000,\n+  stripeKey: "sk_live_xxx",\n   redisUrl: x,';
    return parseUnifiedDiff(raw);
  }
  async blame(): Promise<BlameLine[]> {
    return [{ line: 1, sha: 'a1b2c3d4', author: 'marisa.koch', date: '2026-06-01', summary: 'init' }];
  }
  async log(): Promise<GitCommit[]> {
    return [{ sha: 'a1b2c3d4', message: 'init', author: 'marisa.koch', date: '2026-06-01' }];
  }
  async readFile(_repo: RepoRef, path: string): Promise<string> {
    return this.opts.files?.[path] ?? '';
  }
}

// ---------- Mock CodeIndex ----------
export class MockCodeIndex implements CodeIndex {
  async grep(_repo: RepoRef, pattern: string): Promise<CodeMatch[]> {
    return [{ path: 'src/config.ts', line: 12, text: `match for ${pattern}` }];
  }
  async symbols(): Promise<CodeSymbol[]> {
    return [{ path: 'src/middleware/ratelimit.ts', name: 'rateLimit', kind: 'function', line: 25 }];
  }
  async references(_repo: RepoRef, symbol: string): Promise<CodeReference[]> {
    return [{ fromPath: 'src/api/public/index.ts', toSymbol: symbol, line: 23 }];
  }
}

// ---------- Mock Auth / Secrets ----------
export class MockAuthProvider implements AuthProvider {
  constructor(
    private user: AuthUser = { id: 'u1', email: 'you@local', name: 'You' },
    private workspace: AuthWorkspace = { id: 'w1', name: 'default' },
  ) {}
  async currentUser(): Promise<AuthUser> {
    return this.user;
  }
  async currentWorkspace(): Promise<AuthWorkspace> {
    return this.workspace;
  }
}

export class MockSecretsProvider implements SecretsProvider {
  constructor(private secrets: Partial<Record<string, string>> = {}) {}
  async get(key: SecretKey): Promise<string | undefined> {
    return this.secrets[key as string];
  }
}
