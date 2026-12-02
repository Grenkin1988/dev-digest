# Development Plan: `devdigest-mcp` — local MCP server (M4)

Status: approved (2026-11-30)

## Goal
A new package `mcp-server/` lets Claude Code use DevDigest over stdio, under the server name `devdigest`. It exposes five tools: `list_agents`, `run_agent_on_pr`, `get_findings`, `get_conventions` and `get_blast_radius` (a stub). Each tool returns a short, structured result (`{verdict, findings[]}`-style) and never a raw dump. Each tool error has `isError: true` and says what to do next. The package only talks to the existing Fastify API on `127.0.0.1:3001`. **No server endpoint changes.**

Agreed decisions (2026-11-30):
- Package: separate `mcp-server/` with its own lockfile.
- Transport: stdio.
- Data access: an HTTP client to the API on :3001.
- `get_findings` is keyed by `repo + pr`, with optional `agent` / `run_id`.
- `run_agent_on_pr` waits about 120 s. If the run is still going, it returns `run_id` and the run keeps going on the server.
- The course's four design principles apply to every tool: a result, not an operation; flat arguments; a concise structured response; an error that leads somewhere.

Resolved review decisions (2026-11-30, all recommendations accepted):
- **D1 Launch command.** `.mcp.json` uses `node mcp-server/node_modules/tsx/dist/cli.mjs mcp-server/src/index.ts`, which works on Windows and on other OSes. Verify that the tsx entry path exists in Step 1.
- **D2 `severity`.** Means "this severity and above".
- **D3 Disabled agents.** Allowed. `list_agents` shows `enabled`. `run_agent_on_pr` does not refuse a disabled agent, matching server behaviour (`reviews/service.ts:53-56`).
- **D4 PR-gate routing.** Step 11 is approved.
- **D5 Contracts.** Local wire schemas only, with no type-check against `vendor/shared`. Each schema cites its source `path:NN`.
- **D6 Ring enforcement.** Onion rules are applied by analogy (the skill's scope is `server/src/**` + reviewer-core) and enforced by `no-restricted-imports` in `mcp-server/eslint.config.mjs`. See Constraints.
- **D7 Duplicated business rule.** "Latest review minus dismissed findings" mirrors `server/src/modules/smart-diff/helpers.ts:27` (latestActiveFindings). For now it stays client-side in `domain/format.ts`, with a source comment and a pinning test (option a). If the server rule ever changes, move it server-side behind e.g. `?active=1` on `GET /pulls/:id/reviews` (option b).
- **D8 Detailed size budget (2026-11-30, found by test-writer).** `detailed` with 30 findings measured about 27k chars. Each detailed finding carries about 240 chars of fixed overhead (keys, UUID, path, lines), so trimming the text caps barely helps. Decision:
  - `detailed` returns at most **20** findings (`concise` stays at 30);
  - titles are capped at **120** chars in both formats;
  - rationale (400) and suggestion (200) are unchanged.

  A truncated `detailed` result hints `response_format="concise" (up to 30)`.
- **D9 Review follow-ups (2026-11-30, from architecture-reviewer + plan-verifier).**
  - A run that vanishes during `run_agent_on_pr` gets its own text, `runVanished`, which points to `get_findings` or a retry, never to `run_id`.
  - The 422/other-4xx text gains a next step.
  - The `process` / `config.js` lint bans are extended to `api/`, `tools/`, `server.ts` and `constants.ts`.
  - The D7 comments now say exactly what is mirrored (only the dismissed filter + `kind`).
  - `run_agent_on_pr` output includes `reviewed_at`.
  - The unscoped files below are recorded in Scope.
- **D10 On-demand launch only (2026-11-30, user requirement; supersedes the `.mcp.json` part of D1 and Step 8).** The MCP server must never start together with the app; it starts only through a separate command, when needed.
  - `./scripts/dev.sh` never launched it (verified).
  - The project-scoped root `.mcp.json` is **removed**, because it made Claude Code auto-launch the server in every session once approved.
  - In its place there are `mcp-server` scripts:
    - `mcp:inspect` opens the MCP Inspector UI;
    - `mcp:claude:add` / `mcp:claude:remove` register or unregister `devdigest` in Claude Code's **local** scope through `mcp-server/scripts/claude.mjs`;
    - `start` runs the bare stdio server.
  - `claude.mjs` runs `claude` from the repo root, because local scope is keyed to that directory, and passes absolute paths to `node …/tsx/dist/cli.mjs …/src/index.ts`, so it does not depend on cwd. A12 no longer applies.
  - `--dry-run` prints the command without running it.
- **D11 `.mcp.json` restored (2026-11-30, user decision; supersedes D10).** The root `.mcp.json` is back, as in D1 and Step 8. `mcp-server/scripts/claude.mjs` and the `mcp:claude:add` / `mcp:claude:remove` scripts are removed as redundant: a local-scope registration under the same name would only shadow the project entry.
  - `mcp:inspect` stays.
  - `dev.sh` still does not start the MCP server.
  - Once approved, Claude Code launches it with sessions opened in the repo root, and each user can disable it in `/mcp`.

## Context read
- `AGENTS.md`: the repo is not a monorepo, and each package has its own lockfile. Cross-package code is shared through tsconfig path aliases. ESM relative imports use `.js`. Adding a package or doc means updating the README and AGENTS.md tables. `CLAUDE.md` is a one-line `@AGENTS.md` stub.
- `server/AGENTS.md`: Zod contracts live in `src/vendor/shared` (do-not-touch). Migrations are not applied on boot.
- `server/INSIGHTS.md`, top 3 for this task:
  1. `GET /pulls/:id/reviews` deliberately has no response schema because `verdict` is free text (`server/src/modules/reviews/routes.ts:131`). The MCP client must parse it leniently.
  2. `getContext` reads the system user and workspace from Postgres via `LocalNoAuthProvider` (`server/src/adapters/auth/local.ts:23`). An unseeded DB therefore surfaces as a 500 on every route.
  3. `GET /repos/:id/pulls` and the by-number lookup can trigger a GitHub sync, gated by `isSyncDue` (`server/src/modules/pulls/service.ts:95`). The first lookup of an unknown PR number may be slow.
- `reviewer-core/INSIGHTS.md:16` and `reviewer-core/tsconfig.json` (paths): a consumer of `@devdigest/shared` also has to alias `zod` to its own `node_modules`. This is the dual-zod hazard.
- `server/docs/README.md` and `server/specs/README.md`: nothing relevant. `TESTING.md` has one suite per package, hermetic mocks and path-filtered CI per package.
- `.claude/agents/implementer.md:48`: implementer may **not** run `pnpm install/add`. Dependency installation is a user step (Step 1).
- `.claude/agents/doc-writer.md`: doc-writer writes only `{client,server,reviewer-core,e2e}/docs|specs`, so the `mcp-server/` docs are implementer-owned.

## Assumptions
Each one is verified against code unless it is labelled Inference.
- **A1 (repo resolution).** `GET /repos` returns `Repo[]`, workspace-scoped (`server/src/modules/repos/routes.ts:32`). Each `Repo` has `full_name` (`server/src/vendor/shared/contracts/platform.ts:147`). The client-side match is case-insensitive on `full_name`. There is no lookup-by-name route, and none is needed.
- **A2 (PR resolution).** `GET /repos/:id/pulls/by-number/:number` (`server/src/modules/pulls/routes.ts:37`) returns a `PrDetail` that includes the internal `id` (`server/src/modules/pulls/helpers.ts:105`). If the PR is not stored yet, the server syncs from GitHub once, then throws `NotFoundError('Pull request not found')` (`server/src/modules/pulls/service.ts:92-100`). The MCP server keeps only `id`, `number` and `title`.
- **A3 (starting a run).** `POST /pulls/:id/review` takes the body `{agentId}` (`RunRequest`, `platform.ts:281`) and is rate-limited to 10/min (`reviews/routes.ts:30`). It returns `{pr_id, runs:[{run_id, agent_id, agent_name}], reviews: []}`. The `reviews` array is **always empty**, because the run is fire-and-forget (`reviews/service.ts:141-145`). The agent is resolved by id only, `enabled` is **not** checked (`reviews/service.ts:50-58`), and an unknown id gives 404 `Agent not found`.
- **A4 (observing completion).** The MCP server polls `GET /pulls/:id/runs` (`reviews/routes.ts:103`). It returns `RunSummary[]`, newest first, with `status` running|done|failed|cancelled, `error`, `cost_usd`, `duration_ms` and `findings_count` (`contracts/trace.ts:98`, `reviews/repository/run.repo.ts:48`).
  - SSE (`/runs/:id/events`) is rejected: its replay buffer is in-memory, and an SSE parser over stdio adds complexity for no gain.
  - `/runs/active` is used only for a hint on the empty path.
- **A5 (ordering).** The review row is inserted *before* the run is marked `done` (`reviews/run-executor.ts:252` insertReview, then `:278-279` completeAgentRun). So once a run is `done`, `GET /pulls/:id/reviews` already contains the review with `run_id === run_id`. If it is not there yet, poll once more; still absent means an error.
- **A6 (reading findings).** `GET /pulls/:id/reviews` returns `ReviewDto[]`, newest first, each with `findings` (`reviews/helpers.ts:18`, `reviews/repository/review.repo.ts:58`). Findings carry `accepted_at`/`dismissed_at` (`reviews/helpers.ts:12`).
  - "Latest finished review" means the first item with `kind === 'review'`, optionally filtered by `agent_id`.
  - Dismissed findings are excluded, the same rule the UI uses (`server/src/modules/smart-diff/helpers.ts:27`, latestActiveFindings).
- **A7 (auth / context).** The API has no auth: `getContext` always resolves the default workspace (`modules/_shared/context.ts:14`). A non-browser client must send **no `Origin`** (`platform/local-only.ts:14`, `app.ts:97`) and use a loopback `Host` (`platform/config.ts:89`, `app.ts:92`). Node's `fetch` sends no Origin, and the default base URL is `http://127.0.0.1:3001`.
- **A8 (agent names).** `agents.name` has **no unique index** (`server/src/db/schema/agents.ts:13`), so resolution must detect ambiguity. The seed agents are General, Security, Performance, Test Quality and API Contract Reviewer (`server/src/db/seed.ts:188-232`).
- **A9 (conventions).** `GET /repos/:id/conventions` returns `{conventions: ConventionView[], last_scan_at}`, with `status` pending|accepted|rejected. The schemas are **route-local** in `server/src/modules/conventions/schemas.ts:9-24`, not in vendor/shared. There is no status query param, so the MCP server filters client-side.
- **A10 (error envelope).** Errors have the shape `{error:{code,message,details?}}` (`platform.ts:288`, `app.ts:166`). Unknown 5xx errors become a generic `Internal error` (`app.ts:145`).
- **A11 (seed data).** The seed creates `acme/payments-api`, PR #482 and one review (`request_changes`, score 61, 2 findings).
  - That review has **no `agent_id` and no `run_id`** (`server/src/db/seed.ts:88,110,143`).
  - The seed repo has `clonePath: null`, so `run_agent_on_pr` on it fails server-side. That is useful for testing the failed path.
- **A12 (Inference).** Claude Code starts project-scoped stdio servers with the project root as cwd. Verify with `/mcp`.

## Dependencies
- `@modelcontextprotocol/sdk` (runtime). **Verify at implementation time:**
  - the current major version and import paths: v1.x uses `server/mcp.js` (`McpServer`), `server/stdio.js`, `inMemory.js` (`InMemoryTransport.createLinkedPair`) and `client/index.js`; a v2 split may exist;
  - that `registerTool(name, {title, description, inputSchema, outputSchema, annotations}, handler)` exists;
  - that `new McpServer(info, { instructions })` is supported;
  - that `isError` results skip `outputSchema` validation;
  - that protocol `2025-11-25` is supported;
  - which zod major it peers with (server and reviewer-core use zod `^3.25` / `^3.24`).
- `zod`: the version the SDK requires (one instance, mcp-server's own).
- Dev dependencies: `typescript ^5.7`, `tsx`, `vitest`, `@types/node ^22`, `eslint ^9` + `typescript-eslint`. Mirror the versions in `reviewer-core/package.json` and `server/package.json`.
- **Contract reuse: define local schemas, do not alias `vendor/shared`.**
  - At runtime an alias would load the `server/src/vendor/shared` files, which import `zod` from `server/node_modules`. That means two zod instances and a hard dependency on the server install.
  - The conventions schema is route-local anyway.
  - The MCP server needs only about 15 fields.
  - Against drift: lenient wire schemas (`.passthrough()`, only the fields used) in `mcp-server/src/api/schemas.ts`, each citing its source contract `path:NN`.

## API changes
**None.** Every need is covered by existing routes (A1–A9). No changes to `server/src/vendor/shared/`, migrations or `server/src/modules/index.ts`.

Not chosen, recorded for reference: `GET /repos/by-name/:owner/:name` and `?agent=&latest=1` on `/pulls/:id/reviews`. Both are client-side filters over small lists today.

## Scope
| Path | New / modify | Why | Owner |
|------|--------------|-----|-------|
| `mcp-server/package.json` | new | `@devdigest/mcp-server`, `type: module`, `engines.node >=22`; scripts `start` (`tsx src/index.ts`), `typecheck`, `test`, `lint` | implementer |
| `mcp-server/pnpm-lock.yaml` | new | created by the **user's** `pnpm install` (Step 1) | user |
| `mcp-server/tsconfig.json` | new | mirror `reviewer-core/tsconfig.json` (strict, `noUncheckedIndexedAccess`, Bundler resolution, `noEmit`), no `paths` | implementer |
| `mcp-server/vitest.config.ts`, `mcp-server/eslint.config.mjs` | new | test runner; lint with `no-console` (allow `error`/`warn`) so stdout stays protocol-only, plus per-folder `no-restricted-imports` ring rules (D6, see Constraints) | implementer |
| `mcp-server/src/index.ts` | new | composition root: `loadConfig(process.env)`, `new DevDigestApi(config, fetch)`, `createDevDigestServer(deps)`, `StdioServerTransport`; logs to stderr | implementer |
| `mcp-server/src/config.ts` | new | the only `process.env` reader: `DEVDIGEST_API_URL` (default `http://127.0.0.1:3001`, http/https only), `DEVDIGEST_MCP_WAIT_MS` (default 120000, clamp 5000..600000), `DEVDIGEST_MCP_POLL_MS` (default 3000) | implementer |
| `mcp-server/src/constants.ts` | new | `SERVER_NAME='devdigest'`, `INSTRUCTIONS`, limits (`DEFAULT_LIMIT=20`, `MAX_LIMIT=30`, `DETAILED_MAX_LIMIT=20` (D8), `TITLE_MAX=120` (D8), `SUMMARY_MAX=400`, `RATIONALE_MAX=400`, `SUGGESTION_MAX=200`), `SEVERITY_ORDER`, `REQUEST_TIMEOUT_MS=15000` | implementer |
| `mcp-server/src/api/client.ts` | new | `DevDigestApi`: typed methods over an injected `fetch`; normalizes errors to `ApiError {kind:'unreachable'\|'http', status?, code?, message}` | implementer |
| `mcp-server/src/api/schemas.ts` | new | lenient wire Zod schemas (Repo, Agent, PrDetail subset, RunStarted, RunSummary, ReviewDto, ConventionList), each citing its source `path:NN` | implementer |
| `mcp-server/src/domain/resolve.ts` | new | pure: `parseRepo`, `parsePr` (number, `"#482"`, `"482"`, GitHub PR URL), `matchRepo`, `matchAgent`, `isUuid` | implementer |
| `mcp-server/src/domain/format.ts` | new | pure: `pickReview`, `activeFindings`, `sortBySeverity`, `filterMinSeverity`, `countBySeverity`, `toConcise`/`toDetailed`, `truncate`, `buildVerdict` | implementer |
| `mcp-server/src/domain/errors.ts` | new | `ToolError(message)`, the message builders (exact texts below), `apiErrorToToolError(ApiError, ctx)` | implementer |
| `mcp-server/src/app/wait.ts` | new | `waitForRun(api, prId, runId, {timeoutMs, intervalMs, sleep, now, signal})` → `{status, run}` | implementer |
| `mcp-server/src/app/use-cases.ts` | new | one function per tool, orchestrating resolve → API → format; takes a narrow `ToolDeps` | implementer |
| `mcp-server/src/tools/*.ts` (5 files + `shared.ts`) + `mcp-server/src/server.ts` | new | input/output Zod shapes, descriptions, annotations; `createDevDigestServer(deps)` registers all five; `toResult()` / `toErrorResult()` | implementer |
| `.mcp.json` (repo root) | new (removed in D10, restored in D11) | registers `devdigest` (stdio) | implementer |
| `mcp-server/package.json` script `mcp:inspect` | new (D10, kept in D11) | opens the MCP Inspector UI against the server | implementer |
| `mcp-server/AGENTS.md`, `CLAUDE.md` (`@AGENTS.md`), `INSIGHTS.md` (header + sections copied from `server/INSIGHTS.md:1-7`), `README.md` (tools reference, env, Inspector) | new | package docs (doc-writer cannot write here) | implementer |
| `README.md`, `AGENTS.md`, `TESTING.md` (root) | modify | package table, Stack bullet, Commands rows, Use-when row, suite map row | implementer |
| `.github/workflows/mcp-server.yml` | new | per-package CI (pnpm, typecheck, lint, test), modelled on `.github/workflows/reviewer-core.yml` | implementer |
| `.claude/skills/pr-self-review/scripts/routing.mjs` + `references/skill-routing.md` | modify (approved, D4) | route `mcp-server/**/*.ts` → typescript-expert; `config.ts`, `api/client.ts` → security | implementer |
| `mcp-server/test/*.test.ts` | new | see Tests | test-writer |
| `mcp-server/src/app/ports.ts` | new (added in implementation, D6) | `ApiPort`, `Sleep`, `ToolSettings`, `ToolDeps`; `app/` owns its port instead of type-importing `api/client` (stricter than planned) | implementer |
| `mcp-server/src/domain/types.ts` | new (added in implementation) | structural domain types the wire schemas parse into, plus the tool output types; keeps `domain/` free of `api/` imports | implementer |
| `mcp-server/pnpm-workspace.yaml` | new (added in implementation) | `allowBuilds: { esbuild: true }`, needed by pnpm 12 (`ERR_PNPM_IGNORED_BUILDS`), same as `server/pnpm-workspace.yaml` | implementer |
| `.claude/skills/pr-self-review/scripts/run-checks.mjs` | modify (added with Step 11) | runs `mcp-server` lint + typecheck in the PR gate, like `server` | implementer |
| `mcp-server/test/config.test.ts`, `mcp-server/test/helpers.ts` | new (added by test-writer) | Step 2 acceptance (`loadConfig`), shared fixtures (fake `ApiPort`, fake clock) | test-writer |

## Out of scope
- The `get_blast_radius` implementation (homework: it will read `server/src/modules/repo-intel/blast.ts:14` BlastRadius).
- MCP Tasks, HTTP/SSE transport, resources and prompts, auth beyond local, `alwaysLoad`.
- Any server, client or reviewer-core change.
- Cancelling runs from MCP.
- Progress notifications.
- Architecture and security review (other agents and the user's `/pr-self-review`).

## UI & API map
No web UI change. This is the model-facing surface. Concise examples follow; the same JSON goes in `structuredContent` and as the serialized text block.

```
list_agents()
{ "agents": [
  { "id": "6f1c…", "name": "General Reviewer",  "model": "openai/gpt-4.1-mini", "enabled": true },
  { "id": "a9d2…", "name": "Security Reviewer", "model": "…",                   "enabled": true } ],
  "hint": "Pass name or id as `agent` to run_agent_on_pr / get_findings." }

get_findings(repo="acme/payments-api", pr=482)          (seed)
{ "repo": "acme/payments-api", "pr": 482, "agent": null, "run_id": null,
  "reviewed_at": "2026-11-20T10:00:00Z", "verdict": "request_changes", "score": 61,
  "summary": "Solid middleware approach, but a Stripe secret key is committed …",
  "counts": { "CRITICAL": 1, "WARNING": 1, "SUGGESTION": 0 }, "total": 2, "returned": 2, "truncated": false,
  "findings": [
    { "severity": "CRITICAL", "file": "src/config.ts",    "lines": "12",    "title": "Hardcoded Stripe secret key in commit" },
    { "severity": "WARNING",  "file": "src/api/users.ts", "lines": "45-52", "title": "N+1 query in user list endpoint" } ] }

get_findings(..., limit=20) when 57 findings match
{ …, "total": 57, "returned": 20, "truncated": true,
  "hint": "37 more. Narrow with severity=\"WARNING\" or raise limit (max 30)." }

run_agent_on_pr(repo="acme/payments-api", pr=482, agent="Security Reviewer")   finished
{ "status": "done", "run_id": "…", "agent": "Security Reviewer", "cost_usd": 0.0123, "duration_ms": 41210,
  "verdict": "request_changes", "score": 55, "summary": "…", "counts": {…}, "total": 3, "returned": 3,
  "truncated": false, "findings": [ … concise … ] }

run_agent_on_pr(...)   still running after the wait
{ "status": "running", "run_id": "1b7e…", "agent": "Security Reviewer", "waited_s": 120,
  "hint": "The review is still running on the server. Call get_findings in a minute with run_id=\"1b7e…\"." }

get_conventions(repo="acme/payments-api")
{ "repo": "acme/payments-api", "status": "accepted", "last_scan_at": "2026-11-25T…", "total": 2, "returned": 2,
  "conventions": [ { "rule": "Relative imports carry the .js extension", "category": "imports",
                     "evidence_path": "src/app.ts", "confidence": 0.9 } ] }

get_blast_radius(repo, pr)      →  isError: true
"get_blast_radius is not implemented yet (planned for M4 homework). Use get_findings for this PR instead."
```

| Method | Route | What it does, in plain words (who calls it) |
|--------|-------|----------------------------------------------|
| GET | `/repos` | Lists connected repos so `owner/name` can be turned into an internal id (every repo-taking tool) |
| GET | `/repos/:id/pulls/by-number/:number` | Finds the PR by its GitHub number, syncing once from GitHub if it is new (every PR-taking tool) |
| GET | `/agents` | Lists reviewer agents, for `list_agents` and for resolving `agent` names or ids |
| POST | `/pulls/:id/review` `{agentId}` | Starts one paid LLM review and returns a `run_id` right away (`run_agent_on_pr` only) |
| GET | `/pulls/:id/runs` | Run history with status, error and cost; polled every ~3 s to see if the run finished (`run_agent_on_pr`, `get_findings` with `run_id`) |
| GET | `/pulls/:id/runs/active` | Which runs are in flight, used only for a "run in progress" hint when no review exists yet (`get_findings`) |
| GET | `/pulls/:id/reviews` | Saved reviews and findings, newest first, filtered client-side by run, agent and severity (`run_agent_on_pr`, `get_findings`) |
| GET | `/repos/:id/conventions` | Saved convention candidates with status, filtered client-side (`get_conventions`) |

### Tool table
All inputs are flat primitives:
- `repo` is `z.string()`, described as "owner/name, e.g. acme/payments-api".
- `pr` is `z.union([z.number().int().positive(), z.string().min(1)])`, accepting 482, `"#482"` or `https://github.com/acme/payments-api/pull/482`. A URL whose owner/name differs from `repo` is an error.

| Tool | Args | API calls, in order | Output fields | Annotations |
|------|------|---------------------|---------------|-------------|
| `list_agents` | — | `GET /agents` | `agents[{id,name,model,enabled}]`, `hint` | `readOnlyHint:true, openWorldHint:false` |
| `run_agent_on_pr` | `repo`, `pr`, `agent` (name or id) | 1) `GET /repos` 2) `GET /repos/:id/pulls/by-number/:n` 3) `GET /agents` 4) `POST /pulls/:prId/review {agentId}` 5) poll `GET /pulls/:prId/runs` every `POLL_MS` until the run is not `running` or `WAIT_MS` passes 6) if `done`: `GET /pulls/:prId/reviews`, keep the `run_id` match, format concise (limit 20) | `status` ('done'\|'running'), `run_id`, `agent`, `repo`, `pr`; when done: `cost_usd`, `duration_ms`, `verdict`, `score`, `summary`, `counts`, `total`, `returned`, `truncated`, `findings[]`, `hint`; when running: `waited_s`, `hint` | `readOnlyHint:false, destructiveHint:false, idempotentHint:false, openWorldHint:true` |
| `get_findings` | `repo`, `pr`, `agent?`, `run_id?` (uuid), `severity?` (`CRITICAL`\|`WARNING`\|`SUGGESTION`, = "this and above"), `limit?` (1..30, default 20; `detailed` clamps to 20, D8), `response_format?` (`concise`\|`detailed`, default concise) | 1) `GET /repos` 2) by-number 3) `GET /agents` if `agent` is given 4) with `run_id`: `GET /pulls/:id/runs` (status check) 5) `GET /pulls/:id/reviews` 6) only when no review matched: `GET /pulls/:id/runs/active` for the hint | verdict block as above. Concise finding: `{severity,file,lines,title}`. Detailed adds `{id,category,kind,confidence,rationale≤400,suggestion≤200,accepted}` | `readOnlyHint:true, openWorldHint:false` |
| `get_conventions` | `repo`, `status?` (`accepted` default \| `pending` \| `rejected` \| `all`), `limit?` (1..50, default 30) | 1) `GET /repos` 2) `GET /repos/:id/conventions` | `repo`, `status`, `last_scan_at`, `total`, `returned`, `truncated`, `conventions[{rule,category,evidence_path,confidence}]`, `hint?` | `readOnlyHint:true, openWorldHint:false` |
| `get_blast_radius` | `repo`, `pr` | — | — (no `outputSchema`) | `readOnlyHint:true, openWorldHint:false` |

Sorting: severity (CRITICAL > WARNING > SUGGESTION), then confidence descending. `counts` and `total` always describe the review *before* the `severity`/`limit` filters, so the model knows what it did not see.

Exact error texts, all `isError: true`, from `domain/errors.ts`:
- API unreachable (fetch rejects or times out): `DevDigest API is not reachable at <baseUrl>. Start it with ./scripts/dev.sh from the repo root, then retry.`
- Bad repo format: `repo must be "owner/name" (e.g. acme/payments-api); got "<value>".`
- Repo not connected: `Repo "<repo>" is not connected in DevDigest. Available repos: <a, b, …> (or "none"). Add it in the web UI (http://localhost:3000) first.`
- Bad PR: `pr must be a PR number (482), "#482" or a GitHub PR URL; got "<value>".`
- PR URL repo mismatch: `pr URL points to <owner/name>, but repo is <repo>. Use one repo.`
- PR not found (404): `PR #<n> not found in <repo> (not on GitHub or not synced yet). Check the number, or open the repo in the web UI to sync pull requests.`
- Agent not found: `Agent "<agent>" not found. Call list_agents (available: <name1, name2, …>).`
- Ambiguous agent: `Agent name "<agent>" matches <k> agents. Pass the id instead: <name (id)>, ….`
- No finished review: `No finished review for <repo>#<n><" by " + agent>. Call run_agent_on_pr to start one.` When `/runs/active` is non-empty, append ` A run is in progress (run_id <id>); call get_findings in a minute.`
- Run id unknown for this PR (`get_findings` with `run_id`): `Run <run_id> not found for <repo>#<n>. Omit run_id to get the latest review.`
- Run vanished while `run_agent_on_pr` waited (D9): `Run <run_id> disappeared from the run history of <repo>#<n> before it finished (it may have been deleted in the web UI). Call get_findings for this PR in a minute, or retry run_agent_on_pr.`
- Run still running (`get_findings` with `run_id`): `Run <run_id> is still running. Call get_findings again in a minute.`
- Run failed: `Run <run_id> failed: <error ?? "unknown reason">. See the run's Live Log in the web UI; fix the cause (e.g. an LLM key in Settings, or a repo that is not cloned) and retry run_agent_on_pr.`
- Run cancelled: `Run <run_id> was cancelled. Start a new one with run_agent_on_pr.`
- Done but review missing after one extra poll: `Run <run_id> finished but its review was not found. Call get_findings with run_id in a minute.`
- 429: `DevDigest rate limit hit (review starts: 10/min). Wait a minute and retry.`
- 422 and other 4xx (D9): `DevDigest rejected the request: <message>. Check the arguments (call list_agents for valid agents) and retry.`
- 5xx: `DevDigest API error <status>: <message>. Check the API terminal log; on a fresh DB run "cd server && pnpm db:migrate && pnpm db:seed".`
- 403 forbidden_host or forbidden_origin: `DevDigest API refused the request (<code>). Use DEVDIGEST_API_URL=http://127.0.0.1:3001.`
- Blast stub: see the UI & API map.

Bad argument *types* are left to the SDK's input validation. JSON-RPC errors are raised only for protocol issues, and handlers never throw: every handler catches and maps through `toErrorResult`.

`INSTRUCTIONS` (target about 350 chars, hard test limit 600):
> DevDigest is a local AI pull-request reviewer; its API must be running (./scripts/dev.sh). Call list_agents for valid agent names. Use get_findings to read an existing review (free); use run_agent_on_pr only to start a new review, which calls a paid LLM. repo is "owner/name"; pr is the PR number or its GitHub URL.

Descriptions of the tools that take arguments carry 1–2 examples (`list_agents` has no args and the stub is not callable usefully, so they have none). The exact texts are in **Tool contracts** below and are used verbatim.

## Tool contracts
These are the exact names, titles, descriptions, input/output schemas and annotations the implementer registers. Descriptions are model-facing and written in English. Each must stay ≤ 1,500 chars (the current drafts are < 700). If the SDK's `registerTool` takes Zod raw shapes, pass the object literals below as-is; if it takes full schemas, wrap them in `z.object(...)`. Verify this in Step 1.

### Shared definitions (`src/tools/shared.ts`)
```ts
const repo  = z.string().min(3)
  .describe('Repository as "owner/name", e.g. "acme/payments-api".');
const pr    = z.union([z.number().int().positive(), z.string().min(1)])
  .describe('Pull request: number (482), "#482" or GitHub PR URL.');
const agent = z.string().min(1)
  .describe('Reviewer agent name or id from list_agents, e.g. "Security Reviewer".');

const Severity = z.enum(['CRITICAL', 'WARNING', 'SUGGESTION']);
const Counts   = z.object({ CRITICAL: z.number().int(), WARNING: z.number().int(), SUGGESTION: z.number().int() });

const Finding = z.object({
  severity: Severity, file: z.string(), lines: z.string().nullable(), title: z.string(),
  // only when response_format="detailed":
  id: z.string().optional(), category: z.string().optional(), kind: z.string().optional(),
  confidence: z.number().optional(), rationale: z.string().optional(),          // ≤ RATIONALE_MAX (400)
  suggestion: z.string().nullable().optional(), accepted: z.boolean().optional(), // ≤ SUGGESTION_MAX (200)
});

const ReviewResult = {
  repo: z.string(), pr: z.number().int(),
  agent: z.string().nullable(), run_id: z.string().nullable(), reviewed_at: z.string(),
  verdict: z.string(),          // free text server-side: no enum (server/src/modules/reviews/routes.ts:131)
  score: z.number().nullable(), summary: z.string(),          // summary ≤ SUMMARY_MAX (400)
  counts: Counts, total: z.number().int(), returned: z.number().int(), truncated: z.boolean(),
  findings: z.array(Finding), hint: z.string().optional(),
};
```

Rule: **every `outputSchema` is one top-level object** (`type: "object"`, as the MCP spec requires). There are no top-level unions. A `z.discriminatedUnion` serializes to `anyOf` without `type`, which the SDK or the client may reject. Strict discriminated unions stay in the internal `app/` types.

### 1. `list_agents`
> **Superseded in part (2026-12-02, `2026-12-02-mcp-mentor-followups.md`):** each agent also has `description` (string or null, cut to `LIMITS.agentDescriptionMax` = 200 chars). The "4 fields per agent" note below is now 5.
- **Title:** `List reviewer agents`
- **Description:**
  ```
  List the AI code-review agents configured in DevDigest (reviewer personas such as
  General, Security, Performance). Returns each agent's id, name, model and whether it
  is enabled. Call this first to get a valid `agent` value for run_agent_on_pr or
  get_findings. Free and read-only; takes no arguments.
  ```
- **Input schema:** `{}`
- **Output schema:**
  ```ts
  { agents: z.array(z.object({ id: z.string(), name: z.string(), model: z.string(), enabled: z.boolean() })),
    hint: z.string() }
  ```
- **Annotations:** `{ readOnlyHint: true, openWorldHint: false }`
- **Design rules:**
  - Search: "agents / code-review / reviewer" and the persona names. "Call this first" teaches the order of calls.
  - Result: a ready list of valid `agent` values.
  - Schema: no args.
  - Output: 4 fields per agent; no prompts, skills or versions.
  - Errors: API unreachable or 5xx only (texts in the Tool table section).

### 2. `run_agent_on_pr`
- **Title:** `Run AI review on a pull request`
- **Description:**
  ```
  Run one DevDigest AI reviewer agent on a GitHub pull request and return the finished
  code review: verdict, score, summary and findings sorted by severity. Does the whole
  job itself: starts the review, waits for it and fetches the results.
  Costs money (calls a paid LLM) and is rate-limited to 10 starts per minute. To read
  a review that already exists, use get_findings instead (free).
  Waits up to ~2 minutes. If the review is still running it returns status "running"
  with a run_id; call get_findings with that run_id a minute later. The run is never
  cancelled.
  Example: repo="acme/payments-api", pr=482, agent="Security Reviewer".
  ```
- **Input schema:** `{ repo, pr, agent }` (all required)
- **Output schema** (one object; fields are optional by status):
  ```ts
  { status: z.enum(['done', 'running']), run_id: z.string(), agent: z.string(),
    repo: z.string(), pr: z.number().int(),
    waited_s: z.number().optional(),                                   // status="running"
    reviewed_at: z.string().optional(),                                // status="done" (D9)
    cost_usd: z.number().nullable().optional(), duration_ms: z.number().nullable().optional(),
    verdict: z.string().optional(), score: z.number().nullable().optional(),
    summary: z.string().optional(), counts: Counts.optional(),
    total: z.number().int().optional(), returned: z.number().int().optional(),
    truncated: z.boolean().optional(), findings: z.array(Finding).optional(),  // status="done"
    hint: z.string().optional() }
  ```
- **Annotations:** `{ readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true }`
  - `openWorldHint: true`: it calls an LLM and GitHub.
  - `destructiveHint: false`: it only adds a run.
- **Design rules:**
  - Search: "review PR / run review / code review pull request". "use get_findings instead" steers reads away from the paid tool.
  - Result: start + wait + fetch in one call. `running` + `run_id` names the next step.
  - Schema: three flat primitives; `pr` accepts a URL.
  - Output: concise, limit 20; `counts`/`total` cover the whole review; `truncated` is flagged.
  - Errors: agent not found → list_agents; run failed → the cause + retry; 429 → wait; repo not connected → the available repos + UI.

### 3. `get_findings`
> **Superseded in part (2026-12-02, `2026-12-02-mcp-mentor-followups.md`):** a finding returns numeric `start_line` / `end_line` (number or null) instead of the `lines` string, and a new optional input `all_runs` (default false, not combinable with `run_id`) adds `runs[]` (every finished run, newest first, max 10 runs x 5 concise findings, hard-capped at `LIMITS.findingsCharsMax`). The same finding shape applies to `run_agent_on_pr`.
- **Title:** `Get review findings for a pull request`
- **Description:**
  ```
  Get the verdict and findings of an existing DevDigest code review for a pull request,
  without starting a new one (free, read-only). By default returns the latest finished
  review of the PR. Pass agent to pick one reviewer's review, or the run_id returned by
  run_agent_on_pr.
  Findings are sorted by severity, then confidence; counts always cover the whole
  review. Narrow the result with severity (that level and above) and limit. Use
  response_format="detailed" only when you need rationale, suggestions or finding ids
  (detailed returns at most 20 findings).
  Example: repo="acme/payments-api", pr=482, severity="WARNING".
  ```
- **Input schema:**
  ```ts
  { repo, pr,
    agent:  agent.optional(),
    run_id: z.string().uuid().optional().describe('Run id from run_agent_on_pr.'),
    severity: Severity.optional().describe('Minimum severity: this level and above.'),
    limit: z.number().int().min(1).max(30).default(20)
      .describe('Max findings returned (concise up to 30, detailed up to 20).'),   // D8
    response_format: z.enum(['concise', 'detailed']).default('concise') }
  ```
- **Output schema:** `ReviewResult`
- **Annotations:** `{ readOnlyHint: true, openWorldHint: false }`
- **Design rules:**
  - Search: "verdict / findings / existing review / severity"; "free" contrasts it with run_agent_on_pr.
  - Result: resolves repo/pr and picks the latest review itself.
  - Schema: only `repo` and `pr` are required; the rest have enums and defaults.
  - Output: 4 fields per concise finding; size budgets in Definition of Done; the truncation `hint` names how to narrow.
  - Errors: no review → run_agent_on_pr (+ the active run_id); still running → retry in a minute; unknown run_id → omit run_id.

### 4. `get_conventions`
- **Title:** `Get repository coding conventions`
- **Description:**
  ```
  Get the coding conventions DevDigest extracted for a repository (naming, imports,
  error handling, testing and similar rules), each with an example file path and a
  confidence. By default only conventions the team accepted; pass
  status="pending" | "rejected" | "all" to see others. Read-only. Use before writing
  or reviewing code in that repo.
  Example: repo="acme/payments-api".
  ```
- **Input schema:**
  ```ts
  { repo,
    status: z.enum(['accepted', 'pending', 'rejected', 'all']).default('accepted'),
    limit: z.number().int().min(1).max(50).default(30) }
  ```
- **Output schema:**
  ```ts
  { repo: z.string(), status: z.string(), last_scan_at: z.string().nullable(),
    total: z.number().int(), returned: z.number().int(), truncated: z.boolean(),
    conventions: z.array(z.object({ rule: z.string(), category: z.string(),
      evidence_path: z.string().nullable(), confidence: z.number() })),
    hint: z.string().optional() }
  ```
- **Annotations:** `{ readOnlyHint: true, openWorldHint: false }`
- **Empty result is not an error.** Return `total: 0` with `hint: "No accepted conventions yet. Extract them in the web UI (Conventions tab) or pass status=\"pending\"."`.
- **Design rules:**
  - Search: "coding conventions / style / rules / naming / imports". "Use before writing or reviewing code" names when to call it.
  - Result: accepted-only by default, ready to apply.
  - Schema: one required arg.
  - Output: 4 fields per rule, ≤ 30 by default.
  - Errors: repo not connected → the available repos.

### 5. `get_blast_radius` (stub)
- **Title:** `Get pull request blast radius (not implemented)`
- **Description:**
  ```
  Blast radius / impact map of a pull request: which files, symbols and callers depend
  on the changed code. NOT IMPLEMENTED YET; always returns an error. Use get_findings
  for this PR instead.
  ```
- **Input schema:** `{ repo, pr }`. This is the final signature, so the homework implementation does not change the contract.
- **Output schema:** none until it is implemented, so `isError` results are never validated against a schema.
- **Annotations:** `{ readOnlyHint: true, openWorldHint: false }`
- **Result:** `isError: true`, `get_blast_radius is not implemented yet (planned for M4 homework). Use get_findings for this PR instead.`
- **Design rules:**
  - Search: "impact / blast radius / dependents / callers", with NOT IMPLEMENTED visible before the call.
  - Error: names the working alternative.
- **Superseded 2026-12-01** by `docs/plans/2026-12-01-blast-radius.md`: `get_blast_radius` is now a real tool. It has the title `Get pull request blast radius`, an `outputSchema`, and it calls `GET /pulls/:id/blast`. The stub text and `messages.blastNotImplemented` are gone.

### Why these descriptions help tool search
Claude Code finds deferred tools by name and description. Its exact ranking is not documented, so descriptions:
1. lead with what the tool does, in domain nouns;
2. include likely user synonyms;
3. cross-reference the other tools to teach the order of calls, which keeps `INSTRUCTIONS` short;
4. say when *not* to use a tool.

Descriptions load only on search, so they cost no startup context.

## Constraints
- Use only existing endpoints, with no server, contract or migration edits. Source: `AGENTS.md` (Do-not-touch), `server/AGENTS.md`.
- Send no `Origin` and use a loopback host. Source: `server/src/platform/local-only.ts:14`, `server/src/app.ts:92-98`, `server/src/platform/config.ts:89`.
- stdout carries only the protocol. All logs go to `console.error`, enforced by ESLint `no-console` with `allow: ['error','warn']`.
- `process.env` is read only in `src/config.ts`. Source: skill `onion-architecture` §5, by analogy.
- Layering inside the package:
  - `domain/*` is pure (no fetch, timers or SDK);
  - `app/*` takes injected `fetch`/`sleep`/`now`;
  - `tools/*` and `server.ts` are the driving adapters;
  - `index.ts` is the composition root.

  Source: skill `onion-architecture` §1–2, by analogy.
- **Ring boundaries are lint-enforced (D6)** with `no-restricted-imports` overrides in `mcp-server/eslint.config.mjs`, modelled on `server/eslint.config.mjs`:
  - `src/domain/**` must not import `@modelcontextprotocol/*`, `../api/*`, `../app/*`, `../tools/*`, `../server.js`, `../config.js` or `node:*` I/O modules. It also must not reference `process`, enforced with `no-restricted-globals`.
  - `src/app/**` must not import `@modelcontextprotocol/*`, `../tools/*` or `../server.js`. It may import `../api/client.js` *types only* (`import type`), plus `../domain/*`.
  - `src/api/**` must not import `@modelcontextprotocol/*`, `../app/*` or `../tools/*`.
  - `src/tools/**` must not import `../api/client.js` (it goes through `app/use-cases`).
  - Only `src/index.ts` wires concrete instances.
- **Duplicated business rule (D7).** The dismissed-findings exclusion in `domain/format.ts` (`activeFindings`) carries the comment `// Mirrors server/src/modules/smart-diff/helpers.ts:27 (latestActiveFindings) — keep in sync`, and `format.test.ts` pins it. No other server business rule is reimplemented in mcp-server.
- Inject `fetch`, `sleep`, `now` and `AbortSignal`, never globals inside use-cases, so tests stay hermetic. Source: skill `onion-architecture` §2.1; `TESTING.md`.
- Parse API responses once at the edge with lenient wire schemas (`safeParse`, `.passthrough()`). A failed parse becomes an "unexpected API response" tool error. Source: skill `zod`.
- Tool input enums use `z.enum` and bounded `z.number().int().min().max()`. Source: skill `zod`.
- Validate every user-supplied id before it goes into a URL path: `run_id` and agent id must be UUIDs, and the PR number a positive int. Build paths with `encodeURIComponent`. Repo owner/name match `^[A-Za-z0-9_.-]+$`, mirroring `server/src/modules/repos/helpers.ts:40` (isValidRepoRef). Source: skill `security` (A05).
- `DEVDIGEST_API_URL` accepts only `http:`/`https:`. Error messages carry the API `message`, never headers or a stack. Source: skill `security`.
- The PR-URL regex is anchored, with no nested quantifiers: `^https?:\/\/github\.com\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)\/pull\/(\d+)(?:[\/?#].*)?$`. Source: skill `security` (ReDoS).
- Every API request has a per-request timeout (`AbortSignal.timeout(REQUEST_TIMEOUT_MS)`), combined with the tool call's abort signal. When the client aborts, polling stops and `/runs/:id/cancel` is **never** called.
- `strict`, `noUncheckedIndexedAccess`, no `any` (use `unknown` + Zod), discriminated unions for `{status:'done'} | {status:'running'}`, `as const` constants. Source: skill `typescript-expert`.
- ESM relative imports use `.js`. A new package gets its own lockfile, and any new doc gets an index row. Source: `AGENTS.md`.
- Implementer may not run `pnpm install`, so Step 1 is a user step. Source: `.claude/agents/implementer.md:48`.

## Skills for implementer
| Skill | Applies? | Files it governs | Key rules / reason not applicable |
|-------|----------|------------------|-----------------------------------|
| typescript-expert | yes | all `mcp-server/**/*.ts` | strict TS, no `any`, discriminated unions for run status, `as const`, explicit return types on exports |
| zod | yes | `src/api/schemas.ts`, `src/tools/*.ts`, `src/config.ts` | parse at the edge with `safeParse`, lenient `.passthrough()` wire schemas, `z.enum`, `z.infer`, bounded numbers |
| security | yes | `src/config.ts`, `src/api/client.ts`, `src/domain/resolve.ts`, `.mcp.json`, the CI workflow | validate ids before path interpolation, `encodeURIComponent`, http(s)-only base URL, anchored regexes, request timeouts, no secret or env dump |
| onion-architecture | yes, by analogy | layout of `mcp-server/src/{domain,app,tools}` | dependencies point inward, impure parts injected, single composition root, env read in config only. No server module is touched |
| fastify-best-practices | no | — | no Fastify change |
| drizzle-orm-patterns / postgresql-table-design | no | — | no DB access |
| frontend-architecture / react-* / next-best-practices | no | — | no `client/` change |
| mermaid-diagram | no | — | optional in `mcp-server/README.md` |
| engineering-insights | yes, at the end | `mcp-server/INSIGHTS.md` | record verified SDK facts (version, `registerTool` shape, isError + outputSchema behaviour, Windows launch quirk) with `file:line` |
| pr-self-review | never invoke | — | user-only |

## Steps
1. **Scaffold the package and install (the install is a USER STEP)**
   - Files: `mcp-server/package.json`, `tsconfig.json`, `vitest.config.ts`, `eslint.config.mjs`, `src/index.ts` (temporary: an empty `McpServer` over stdio).
   - `eslint.config.mjs` includes `no-console` and the D6 ring rules from the start, so every later step is checked.
   - The **user** runs `cd mcp-server && pnpm install`. The implementer then verifies the SDK version and API and the tsx entry path (D1) from the installed package.
   - Verify: `pnpm typecheck` · `pnpm lint`.
2. **Config and constants**
   - Files: `src/config.ts`, `src/constants.ts`.
   - Acceptance: `loadConfig({})` returns the defaults; `DEVDIGEST_API_URL=file:///x` gives a clear startup error on stderr and exit 1.
3. **HTTP client and wire schemas**
   - Files: `src/api/client.ts`, `src/api/schemas.ts`.
   - `DevDigestApi` with `listRepos`, `pullByNumber`, `listAgents`, `startReview`, `listRuns`, `activeRuns`, `listReviews`, `listConventions`. Constructor `(baseUrl, fetchImpl)`.
   - Never send `Origin`. Network errors map to `ApiError{kind:'unreachable'}`; non-2xx responses map to `{kind:'http', status, code, message}` from the envelope.
4. **Pure domain: resolve, format, errors**
   - Files: `src/domain/resolve.ts`, `format.ts`, `errors.ts`.
   - No imports of the SDK, `fetch` or `process`.
5. **Wait loop**
   - File: `src/app/wait.ts`.
   - Poll `listRuns` until the status is not `running` or the timeout passes, using the injected `sleep(intervalMs, signal)`.
   - A missing run on the first poll is tolerated once. It never cancels.
6. **Use-cases**
   - File: `src/app/use-cases.ts`.
   - One function per tool over `ToolDeps {api, config, sleep, now}`, following the call order in the Tool table.
   - `runAgentOnPr` does one extra poll when the run is `done` but its review is missing (A5).
7. **Tool registration and server factory**
   - Files: `src/tools/{list-agents,run-agent-on-pr,get-findings,get-conventions,get-blast-radius}.ts`, `src/server.ts`, the final `src/index.ts`.
   - `registerTool` with the exact `title`, description, `inputSchema`, `outputSchema` (except the stub) and annotations from **Tool contracts**; the shared definitions go in `src/tools/shared.ts`.
   - A success result is `{structuredContent, content:[{type:'text', text: JSON.stringify(structuredContent)}]}`; an error result is `{isError:true, content:[{type:'text', text}]}`.
   - No `_meta` `alwaysLoad`.
   - Acceptance: with the API down, the server still starts, and a tool call returns the `./scripts/dev.sh` hint.
8. **Register in Claude Code**
   - File: `.mcp.json` (removed in D10, restored in D11):

     ```json
     {"mcpServers":{"devdigest":{"type":"stdio","command":"node","args":["mcp-server/node_modules/tsx/dist/cli.mjs","mcp-server/src/index.ts"],"env":{"DEVDIGEST_API_URL":"http://127.0.0.1:3001"}}}}
     ```
   - This uses `node` rather than `pnpm`, because `pnpm` is a `.cmd` shim on Windows (D1). It relies on Claude Code starting the server with the repo root as cwd (A12), which `/mcp` confirms.
   - Acceptance: `/mcp` lists `devdigest` as connected with 5 tools.
9. **Package docs**
   - `mcp-server/AGENTS.md`: stack, commands, conventions (stdout is protocol-only, env only in `config.ts`, no `vendor/shared` alias, every error carries a next step), Use when.
   - `mcp-server/CLAUDE.md`: exactly `@AGENTS.md`.
   - `mcp-server/INSIGHTS.md`: the template.
   - `mcp-server/README.md`: tools table, env vars, the Inspector command, troubleshooting.
10. **Root docs and CI**
    - `README.md`: a package table row and a short "Use from Claude Code" section.
    - `AGENTS.md`: a Stack bullet, Commands rows and a Use-when row.
    - `TESTING.md`: a suite map row.
    - `.github/workflows/mcp-server.yml`: paths `mcp-server/**`; pnpm; typecheck, lint, test.
11. **PR-gate routing (approved, D4)**
    - Files: `.claude/skills/pr-self-review/scripts/routing.mjs` + `references/skill-routing.md`, changed together.
    - Route `mcp-server/**/*.ts` (including tests) → `typescript-expert`. Add `mcp-server/src/config.ts` and `mcp-server/src/api/**` to the security path list.
    - Verify: `node --test` for any existing routing tests under `.claude/**`.

## Tests
| Owner | Path | What it pins |
|-------|------|--------------|
| implementer | — | runs `pnpm typecheck` / `lint` / `test` after each step. No other package's suites are affected |
| test-writer | `mcp-server/test/resolve.test.ts` | `parseRepo` valid and invalid; `parsePr` for `482`, `"#482"`, `"482"`, a URL, a URL with a mismatched repo, garbage; `matchAgent` by id, by case-insensitive name, the not-found message listing names, duplicates giving the ambiguous message |
| test-writer | `mcp-server/test/format.test.ts` | severity then confidence sort; `severity` as "this and above" (D2); dismissed excluded, pinned as the D7 mirror of `latestActiveFindings` (a review whose findings are all dismissed yields `total: 0`); `counts`/`total` taken before the filters; `limit` truncation hint; concise has only `{severity,file,lines,title}`; detailed truncation (400/200); title cap 120 (D8); size budget: 200 synthetic findings give concise default ≤ 4,000 chars, and detailed `limit=30` clamps to 20 and stays ≤ 24,000 chars with max-length text and UUID ids |
| test-writer | `mcp-server/test/api-client.test.ts` | fake fetch: reject or abort gives `unreachable`; a 404/422/429/500 envelope gives `ApiError`; a non-JSON body; no `Origin` header sent; the base URL is used; ids are encoded |
| test-writer | `mcp-server/test/errors.test.ts` | `apiErrorToToolError` produces the exact texts, including `./scripts/dev.sh`, `list_agents (available: …)`, the rate-limit and db:seed hints |
| test-writer | `mcp-server/test/wait.test.ts` | fake timers + injected `sleep`/`now`: done after N polls; `running` at exactly `WAIT_MS`; failed and cancelled pass through; abort stops polling; never calls `/cancel` |
| test-writer | `mcp-server/test/use-cases.test.ts` | fake API: `run_agent_on_pr` call order; the running path with `run_id` + hint; the review-missing extra poll; `get_findings` defaults (latest `kind==='review'`), the agent filter, the `run_id` path (running, failed, unknown), the empty path with the active-run hint; `get_conventions` defaults to accepted, `all`, the limit, an empty result giving `total: 0` + hint (not `isError`) |
| test-writer | `mcp-server/test/server.test.ts` | in-memory transport + SDK `Client`: `tools/list` has exactly the 5 names; titles, descriptions and annotations match Tool contracts; each `outputSchema` has top-level `type: "object"`; `outputSchema` on the 4 non-stub tools; no `alwaysLoad`; instructions ≤ 600 chars; `callTool get_findings` has `structuredContent` that parses with its output schema and text = `JSON.stringify(structuredContent)`; `get_blast_radius` gives `isError:true` |
| test-writer | none in `server/` | no server change |

Manual check, after implementation:
1. Start the stack with `./scripts/dev.sh`.
2. Open the MCP Inspector with `npx @modelcontextprotocol/inspector node mcp-server/node_modules/tsx/dist/cli.mjs mcp-server/src/index.ts`, inspect the tools, annotations and schemas, and call each tool.
3. In Claude Code, `/mcp` shows `devdigest` connected. "Get findings for acme/payments-api PR 482" returns the seed verdict (2 findings).
4. `run_agent_on_pr` on the seed PR gives the "Run … failed: …" error (the seed repo has no clone).
5. On a real connected repo with an LLM key, a full run returns `status:"done"` with findings.
6. Stop the API: any tool returns the `./scripts/dev.sh` hint.

## Definition of Done
- In `mcp-server`, `pnpm typecheck`, `pnpm lint` and `pnpm test` are green on Windows and in the new CI workflow.
- `git diff --stat` shows no change under `server/`, `client/`, `reviewer-core/` or `e2e/`.
- `tools/list` returns exactly 5 tools with the exact names. Each has a title, the specified annotations and its exact description from Tool contracts; the three tools with arguments carry at least one example. 4 have an `outputSchema`. No `alwaysLoad`.
- `instructions` ≤ 600 chars (target about 350). Each tool description ≤ 1,500 chars.
- Response sizes:
  - The concise `get_findings` for seed PR #482 has `structuredContent` ≤ 2,000 chars.
  - The default concise call over 200 findings is ≤ 4,000 chars.
  - The worst case, `detailed` (clamped to 20, D8), is ≤ 24,000 chars structured (about 12k tokens with the text block, under Claude Code's 25k default).
- Every error case returns `isError:true` with a next step (a tool name, a command or a UI action).
- `run_agent_on_pr` returns `status:"running"` + `run_id` at `WAIT_MS` and never calls `/runs/:id/cancel`.
- Nothing but protocol frames on stdout.
- `pnpm lint` enforces the D6 ring rules. A deliberate violation (e.g. importing `@modelcontextprotocol/sdk` in `src/domain/`) fails lint; check this once by hand and revert.
- `.claude/skills/pr-self-review` routes `mcp-server/**` (D4).
- Manual: `/mcp` shows `devdigest` connected; `get_findings` on the seeded DB returns the seed review.
- The root README, AGENTS.md and TESTING.md are updated. `mcp-server/{AGENTS,CLAUDE,INSIGHTS,README}.md` exist.

## Risks & open questions
1. **SDK version and API drift (verify in Step 1).** Check the `registerTool` signature (Zod raw shape vs schema), that `isError` skips `outputSchema` validation, the zod major and the protocol `2025-11-25`. Record the findings in `mcp-server/INSIGHTS.md`.
2. **Launch command (D1).** It depends on tsx's file layout and on cwd being the repo root (A12). If either fails, fall back to `cmd /c pnpm --silent --dir mcp-server start` and record that in `mcp-server/INSIGHTS.md`.
3. **Contract drift (D5).** Local wire schemas can diverge from `vendor/shared`. They are lenient (`.passthrough()`), and a failed parse becomes an "unexpected API response" tool error rather than a crash.
4. **Duplicated rule drift (D7).** If `latestActiveFindings` changes on the server, MCP and the UI disagree until `format.ts` is updated. Mitigated by the source comment and the pinning test; option (b) is the long-term fix.
5. **Tool-call timeout.** If Claude Code's MCP tool timeout is below `WAIT_MS` (120 s), the call is cut off client-side. The run continues, and `get_findings` recovers it.
6. **Rate limits.** Polling every 3 s for 120 s is about 40 calls against the global 120/min (`server/src/app.ts:109`). The 429 text covers it.
7. **Seed data.** The seed review has no agent and no run (A11), so agent-filtered reads on the seed return "no review". Document this in `mcp-server/README.md`.
8. **By-number side effects.** A cache miss can trigger a GitHub sync (`pulls/service.ts:95`). This is acceptable.
9. **`pnpm install`** must be run by the user. The plan stalls at Step 1 until then.
