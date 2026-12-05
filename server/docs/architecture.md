# server — architecture

Fastify API (`@devdigest/api`) on :3001. It owns persistence (Drizzle on Postgres +
pgvector), external integrations (GitHub, git, LLM providers), and runs reviews by
calling `reviewer-core`. Commands are in [`../AGENTS.md`](../AGENTS.md); routes and
adapters are listed in [`../README.md`](../README.md).

## Folder map

| Path | Holds |
|------|-------|
| `src/server.ts` → `src/app.ts` | Boot; `buildApp` wires plugins, the error handler and modules |
| `src/modules/<name>/routes.ts` | One Fastify plugin per feature (`settings`, `repos`, `pulls`, `polling`, `workspace`, `agents`, `skills`, `reviews`, `repoIntel`, `smartDiff`) |
| `src/modules/index.ts` | Static module registry; `app.ts:188` registers each entry |
| `src/modules/reviews/` | Review runs: `service.ts` (API-facing), `run-executor.ts` (background execution), `deps.ts` (their injected deps), `repository/*.repo.ts` (SQL), `cost.ts` (pure cost math) |
| `src/modules/intent/` | PR intent: `routes.ts` (`GET /pulls/:id/intent`, `POST /pulls/:id/intent/derive`), `service.ts` (`get`, `derive`, `forReview`, per-PR single-flight), `repository.ts` (owns `pr_intent`), `helpers.ts` (pure files/hunks, confidence, scope filter, log lines), `constants.ts`, `deps.ts`, `ports.ts` (module-local port `RepoFileAtRef`). Helpers and caps shared with the PR Brief (`estimateTokens`, `capText`, `extractReferences`, `isStale`, `safeErrorSummary`, ...) live in `src/modules/_shared/{helpers,constants}.ts` |
| `src/modules/project-context/` | Project Context folder (SPEC-01): `routes.ts` (8 routes + the `project-context.reindex` job handler), `service.ts` (`listDocs`, `previewDoc`, attachments, `resolveForRun`, `requestReindex`), `repository.ts` (owns `agent_context_docs`, `skill_context_docs`, `doc_index_state`, doc rows of `code_chunks`), `helpers.ts` (pure path rules, packing, chunking), `index-job.ts`, `ports.ts` (module-local port `ProjectDocSource`), `constants.ts`, `deps.ts` |
| `src/modules/pulls/` | PR import + reads: `service.ts` (sync gate, detail TTL, comments), `repository.ts` (SQL, batched upsert, transactional detail replace), `helpers.ts` (DTO mapping, severity rollup) |
| `src/modules/smart-diff/` | Role-grouped changed files: `routes.ts` (`GET /pulls/:id/smart-diff`, no LLM), `service.ts` (`get`), `helpers.ts` (pure `classifyFile`, `buildSmartDiff`, `latestActiveFindings`), `constants.ts` (`ROLE_RULES` in evaluation order, `SMART_DIFF_ROLE_ORDER` in display order), `deps.ts` (structural `SmartDiffDeps`) |
| `src/modules/repo-intel/` | Repo-intel facade `service.ts` over `indexer.ts`, `blast.ts`, `queries.ts`, `repo-map-reader.ts`; `disabled.ts` is the Null Object used when `REPO_INTEL_ENABLED` is off |
| `src/platform/` | Cross-cutting infrastructure: DI `container.ts`, `config.ts`, `price-book.ts`, `sse.ts`, `jobs.ts`, `run-logger.ts` |
| `src/adapters/` | Implementations behind the container (github, git, llm, secrets, embedder, …); `mocks.ts` for tests. `git/file-at-ref.ts` implements `RepoFileAtRef` |
| `src/db/` | `schema.ts`, `client.ts`, `migrate.ts`, `seed.ts`, `migrations/` (do not hand-edit) |
| `src/vendor/shared/` | Zod contracts shared with `reviewer-core` (do not hand-edit without coordination) |

## Request flow

```mermaid
flowchart LR
  C[client fetch] --> R["modules/*/routes.ts<br/>Zod contract = schema"]
  R --> S["service<br/>(e.g. ReviewService)"]
  S --> Repo["repository/*.repo.ts<br/>Drizzle"]
  Repo --> PG[(Postgres)]
  S --> K["Container<br/>platform/container.ts"]
  K --> A["adapters/*<br/>GitHub · git · LLM · secrets"]
```

- Route schemas, for both request and response, are the Zod contracts from `src/vendor/shared`.
- External systems are reached only through the `Container` (`src/platform/container.ts:66`). Tests swap them with `ContainerOverrides` and `src/adapters/mocks.ts`.
- API keys are read only through `LocalSecretsProvider` (`src/adapters/secrets/local.ts:16`).
- Every application service is built once in the `Container` (`reposService`, `agentsService`, `skillsService`, `reviewService`, `pullsService`, `settingsService`, `repoIntelService`) from a narrow deps interface. Routes, job handlers and boot code read it from there and never construct one themselves.
- Unexpected errors become a generic `500 internal_error`. The detail goes only to the log (`src/app.ts:129`, `setErrorHandler`).

## PR sync flow (local-first)

- `GET /repos/:id/pulls` (`PullsService.list`, `src/modules/pulls/service.ts:50`) re-syncs from GitHub only when `repos.last_polled_at` is older than `PULL_SYNC_MIN_INTERVAL_MS`. Every other call is a pure Postgres read, even though the client polls it every 60 s.
- A sync (`syncFromGitHub`, `:79`) is one batched upsert plus a back-fill of diff stats for at most `BACKFILL_LIMIT` PRs. `POST /repos/:id/poll` forces one.
- `GET /pulls/:id` and `GET /repos/:id/pulls/by-number/:number` refresh files, commits and body from GitHub at most once per `DETAIL_REFRESH_TTL_MS` per PR. The write is a single transaction (`PullsRepository.replaceDetail`, `src/modules/pulls/repository.ts:166`).
- With no token, or offline, both serve the persisted rows and never fail the read.
- The list rows carry `severity_counts`: each agent's latest review, without dismissed findings. The PR list therefore makes no request per row.

## Review run flow

```mermaid
sequenceDiagram
  participant UI as client
  participant RS as ReviewService.runReview
  participant EX as ReviewRunExecutor
  participant RC as reviewer-core
  participant DB as Postgres
  UI->>RS: POST run review (agents[])
  RS->>DB: createAgentRun per agent (status=running, shared batchId)
  RS-->>UI: run ids (SSE stream per run)
  RS->>EX: execute in background
  EX->>RC: reviewPullRequest(diff, agent, llm)
  RC-->>EX: grounded Review + tokens + costUsd
  EX->>DB: review + findings; run status=done, cost_usd, tokens
```

- `ReviewService.runReview` (`src/modules/reviews/service.ts:107`) generates one `batchId` per request (`:125`). That batch is one "review round".
- `ReviewRunExecutor` (`src/modules/reviews/run-executor.ts:43`) calls `reviewPullRequest` (`:190`) and stores `costUsd` and tokens on the run (`:244-248`). A failure in one agent doesn't affect the others.

## PR intent (Intent Layer)

```mermaid
sequenceDiagram
  participant EX as ReviewRunExecutor
  participant IS as IntentService.forReview
  participant DB as pr_intent
  participant SRC as GitHub / local clone
  participant LLM as classifier (review_intent model)
  participant RC as reviewPullRequest
  EX->>IS: step "Resolving PR intent"
  IS->>DB: getForPull
  alt row exists
    DB-->>IS: stored intent (reused, or stale if head SHA differs)
  else no row
    IS->>SRC: detail, issues, docs at head (capped)
    IS->>LLM: buildIntentPrompt + classifyIntent (one call)
    IS->>IS: computeConfidence (code)
    IS->>DB: upsertDerived
  end
  IS-->>EX: intent text + filter flag + log line (never throws)
  EX->>RC: reviewPullRequest(intent)
  RC-->>EX: findings after grounding and scope filter
```

- **Step.** The executor runs the step "Resolving PR intent" once per run, before the agents, and logs its line (`src/modules/reviews/run-executor.ts:108-118`). It passes `intent.intent` to each agent run (`:228`). The reviews module sees the intent only through the structural `ReviewIntentResolution` (`src/modules/reviews/deps.ts:9`), wired in the container (`src/platform/container.ts:219`).
- **Best effort.** `forReview` catches every error and returns `outcome: 'unavailable'` (`src/modules/intent/service.ts:143-153`). A failure never fails the review.
- **Routes.** `GET` reads the stored row with no LLM call (`src/modules/intent/service.ts:77`). `POST .../derive` re-derives and is limited to 10 calls per minute (`src/modules/intent/routes.ts:26-31`).
- **Single-flight.** Concurrent derives for one PR share one promise (`service.ts:172-177`).
- **Staleness.** An intent is stale when its stored head SHA is missing or differs from the PR head (`src/modules/_shared/helpers.ts:160`, `isStale`). A stale intent is reused as context only; it is not re-derived during a review (`service.ts:109-114`).
- **Mode.** `inferred_from_changes` when the body is empty or only template scaffolding with fewer than `MIN_AUTHOR_CHARS` (40) real characters; otherwise `author_description` (`intent/helpers.ts:48-76`, `intent/constants.ts:7`, `intent/service.ts:199`).
- **Confidence is computed in code, never by the model** (`intent/helpers.ts:227-236`, `computeConfidence`). No in-scope items gives `low`. In changes-only mode it is `medium` only with no missing context and a descriptive commit subject, else `low`. With a description it is `high` when an issue or doc was fetched and nothing is missing, else `medium`.
- **Filter on/off.** The filter is on only for `author_description`, confidence not `low`, and not stale (`intent/helpers.ts:238`, `shouldFilterByScope`). When off, the executor logs `scope filter: off (<reason>)` (`run-executor.ts:238-240`; reasons at `intent/helpers.ts:247`, `filterOffReason`).

### Data sources and caps

Caps shared with the PR Brief are in `src/modules/_shared/constants.ts`. Intent-only caps stay in `src/modules/intent/constants.ts`.

| Source | Cap |
|--------|-----|
| Title | 300 chars (`_shared/constants.ts:6`) |
| Body | 10,000 chars (`_shared/constants.ts:7`) |
| Linked issues | 3, each body 10,000 chars (`_shared/constants.ts:8-9`) |
| Plan/spec docs | 3 (`_shared/constants.ts:10`), each 10,000 chars (`intent/constants.ts:10`, `DOC_MAX_CHARS`) |
| Recorded but unfetched references | 10 (`_shared/constants.ts:12`) |
| Changed files | 150, largest changes first (`_shared/constants.ts:13`, `intent/helpers.ts:121`, `prepareFiles`) |
| Hunk headers | 5 per file, 6,000 chars total (`_shared/constants.ts:14-15`), 160 chars each (`intent/constants.ts:11`) |
| Commits | 20, body 300 chars; merge commits skipped (`intent/constants.ts:12-13`, `intent/helpers.ts:191`, `prepareCommits`) |
| PR template probe | 4 candidate paths, 10,000 chars (`intent/constants.ts:30-36`) |
| Each GitHub or git read | 10 s timeout (`_shared/constants.ts:18`) |

- **Docs.** Only repo-relative markdown under `docs/` or `specs/` is read, at the PR head, through `git show <sha>:<path>` (`_shared/constants.ts:21`, `DOC_PATH_PATTERN`; `_shared/helpers.ts:40`, `isAllowlistedDocPath`; `src/adapters/git/file-at-ref.ts:33-52`). The adapter re-checks sha and path, rejects files over 100 KB, takes no shell, and never reads the working tree (`file-at-ref.ts:5-23`).
- **No external URL is ever fetched.** `extractReferences` only fetches issues through the GitHub client. Any other URL is recorded as `host_not_allowlisted` with its query string and fragment removed (`src/modules/_shared/helpers.ts:74`, `extractReferences`; `:144`). Docs outside the allowlist are recorded as `path_not_allowlisted` (`_shared/helpers.ts:95`, `:110`).
- **Small-PR excerpt.** In changes-only mode only, and only when the PR changes fewer than 50 lines, the classifier also gets up to 40 added (`+`) lines, 200 chars each. Lines that look like credentials become `[redacted]` (`intent/helpers.ts:158`, `addedLinesExcerpt`; `intent/constants.ts:15-27`).

### Ports and wiring

- `RepoFileAtRef` is a module-local port (`src/modules/intent/ports.ts:21`). The container builds `GitFileAtRefReader` over the clone path (`src/platform/container.ts:254-258`).
- Tests swap both seams through `ContainerOverrides.repoFiles` and `ContainerOverrides.intentService` (`container.ts:71`, `:79`, `:181`).
- `IntentService` receives only `IntentDeps` (`src/modules/intent/deps.ts:32`), never the container.

### Logging and redaction

- The live run log gets one line from `formatIntentLogLine`: provider, model, mode, confidence, source kinds, refs and counts only (`intent/helpers.ts:329`). It never contains body, issue, doc or commit text.
- The structured log carries the same metadata (`intent/service.ts:315`).
- On failure, only `safeErrorSummary` reaches the log: the first line of the message, capped at 120 chars, because provider errors can quote model output (`src/modules/_shared/helpers.ts:171-177`, `safeErrorSummary`; `intent/service.ts:148`).

## Project context (SPEC-01)

Explanation: how repo docs reach a review prompt. Operators attach `.md` docs of a repository to an agent or a skill; a run injects them as untrusted `## Project context`.

```mermaid
flowchart LR
  subgraph HTTP["modules/project-context"]
    R["routes.ts<br/>list · preview · attachments · reindex"]
    S["service.ts<br/>ProjectContextService"]
    J["index-job.ts<br/>runReindexJob"]
    Repo["repository.ts<br/>Drizzle"]
  end
  subgraph Run["modules/reviews"]
    EX["run-executor.ts<br/>resolveProjectContext"]
  end
  P["ports.ts<br/>ProjectDocSource"]
  G["adapters/git/project-docs.ts<br/>GitProjectDocSource"]
  RC["reviewer-core<br/>reviewPullRequest(specs)"]
  R --> S
  S --> Repo
  S --> P
  P --> G
  S -. "enqueue project-context.reindex" .-> J
  J --> P
  J --> Repo
  EX -- "deps.projectContext(...)" --> S
  EX -- "specs: {path, content}[]" --> RC
```

- **Wiring.** `ProjectContextService` is built once in the container (`src/platform/container.ts:249`) over `ProjectContextRepository`, the `ProjectDocSource` port, `AppConfig.projectContext` and the job queue. The reviews module sees it only through the structural `ReviewProjectContextResolution` (`src/modules/reviews/deps.ts:19`), bound at `container.ts:281`. The module is registered in `src/modules/index.ts:44`.
- **Port and adapter.** `ProjectDocSource` (`ports.ts:48`) has `resolveRef`, `listTree`, `readBlobs`. `GitProjectDocSource` (`src/adapters/git/project-docs.ts:56`) reads git objects of the clone at a ref and never the working tree. It is separate from the intent module's `RepoFileAtRef`, so the intent reader is unchanged (AC-63). Tests inject `MockProjectDocSource` (`src/adapters/mocks.ts:286`) through `ContainerOverrides.projectDocs` (`container.ts:79`).
- **Discovery rules** are pure functions in `helpers.ts`: glob match, unsafe characters, `node_modules`/`.git`/dot segments, `.md` only, regular files only, type from the nearest `specs` or `docs` folder (`helpers.ts:43-92`). The same predicate serves list, preview, save and run, so a listed path is always readable (AC-64). Docs come from `origin/<default_branch>` (`helpers.ts:99`); a missing clone or ref gives `state: 'not_available'`, not an error (`service.ts:82`).
- **Routes** (`routes.ts`). All are workspace-scoped and answer 404 for a foreign repo, agent or skill (`service.ts:321-333`):

  | Route | Does |
  |-------|------|
  | `GET /repos/:id/context?q=` | doc list, max 500 (`LIST_CAP`), with `used_by` counts |
  | `GET /repos/:id/context/doc?path=` | one doc's text for preview |
  | `GET /repos/:id/context/index` | doc-index status |
  | `POST /repos/:id/context/reindex` | start the manual re-index, answers 202 with the status |
  | `GET`/`PUT /agents/:id/repos/:repoId/context` | the agent's attached docs plus inherited ones / replace the ordered list |
  | `GET`/`PUT /skills/:id/repos/:repoId/context` | the skill's attached docs / replace the ordered list |

- **Saves.** A save replaces the whole list in one transaction (`repository.ts:56`, `:94`). Over 50 paths, an invalid, duplicate or too-large path gives 400 with `details.paths` (`service.ts:342`). It writes no agent or skill version (`service.ts:183`). The repo, agent and skill foreign keys cascade on delete (`src/db/schema/context.ts:136-200`).
- **Run integration.** `ReviewRunExecutor.resolveProjectContext` (`run-executor.ts:465`) calls `deps.projectContext` with `baseRef = origin/<pull.base>` and the PR's changed files. `resolveForRun` (`service.ts:229`) lists the agent's paths, then each enabled linked skill's, first occurrence wins; reads each doc at the base; and packs them against the budget (`helpers.ts:249`). It runs outside the repo-intel gate (`run-executor.ts:214`, gate at `:193`). A failure logs one error line and the run continues (`run-executor.ts:482-484`). It makes no LLM or embedding call and starts no job.
- **Prompt and trace.** The executor passes `specs` to `reviewPullRequest` (`run-executor.ts:241`). The trace gets `specs_read` and the optional `project_docs` list, also on a failed or cancelled run (`run-executor.ts:331-332`, `:369`).
- **Doc index.** Refresh only (`routes.ts:73`). `requestReindex` claims a row in `doc_index_state` with a conditional upsert (`repository.ts:182`), so a second click while one runs starts nothing (`service.ts:286`). A `running` row older than `INDEX_STALE_MS` (10 min) counts as crashed (`constants.ts:19`). The job (`index-job.ts:53`) chunks each doc at headings, max 800 estimated tokens (`helpers.ts:303`), embeds when the embedder works, and replaces the repository's `docs`/`spec` rows of `code_chunks`. On failure the old chunks stay and the status shows the error. Embeddings off is a flag (`embeddings_off`), not an error. A clone, fetch or resync never starts it; runs never read the chunks.
- **Configuration** (`src/platform/config.ts:35-46`): `PROJECT_CONTEXT_GLOB` (default `**/{specs,docs}/**/*.md`), `PROJECT_CONTEXT_BUDGET_TOKENS` (8000), `PROJECT_CONTEXT_MAX_DOC_BYTES` (102400). Read at boot; a change needs a restart. Not in `.env.example`.
- **Token estimate** is `ceil(chars / 4)`, cached per blob id in an LRU of 2000 (`service.ts:63`, `constants.ts:28`).

## Cost aggregation

- `runCost` (`src/modules/reviews/cost.ts:22`): the stored cost wins; otherwise it estimates tokens × `PriceBook`. "No data" is `null`, never 0.
- `totalUsage` (`cost.ts:75`): all completed runs of a PR. Feeds the PR list COST column and the Overview total.
- `latestRoundUsage` (`cost.ts:51`): the newest `batchId` only. Feeds the Overview "Latest round" line.
- `usageForPulls` (`src/modules/reviews/repository/run.repo.ts:92`) computes both from one query. `PullsService` gets it as the injected `usageForPulls` function (`src/platform/container.ts:156`) and uses it for the list (`src/modules/pulls/service.ts:59`) and the detail (`:206`).

## Extension points

Layering rules (which file may import what) live in the `onion-architecture` skill (`../../.claude/skills/onion-architecture/SKILL.md`).

- **New feature module:** create `src/modules/<name>/routes.ts`, then add one import and one entry in `src/modules/index.ts`.
- **New external system:** add an adapter in `src/adapters/`, expose it from the `Container`, and add a mock in `mocks.ts`.
- **Contract change:** edit both `server/src/vendor/shared` and `client/src/vendor/shared`, because the two copies have already diverged.

## Invariants

- Migrations are not applied on boot; run `pnpm db:migrate`.
- Only `status='done'` runs count toward cost, so an in-flight round is not shown yet.
- `*.it.test.ts` needs Docker; every other test is hermetic.
