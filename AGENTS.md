# DevDigest — agent guide

Local-first AI PR reviewer. Course starter: Part-0 works end to end; each lesson adds one feature.

## Stack
- `client/` — Next.js 15 (App Router) + React 19, TanStack Query, next-intl; web on :3000.
- `server/` — Fastify + Zod contracts, Drizzle ORM on Postgres + pgvector (Docker); API on :3001.
- `reviewer-core/` — pure TS review engine, consumed by the server as source via a path alias.
- `e2e/` — deterministic JSON browser flows on seeded data.
- `mcp-server/` — devdigest-mcp: local stdio MCP server for Claude Code, a thin HTTP client to the API (registered in the root `.mcp.json`; not started by `dev.sh`).
- Tooling: Node ≥ 22, pnpm ≥ 10, Vitest everywhere, Docker for Postgres.

## Commands
Run each from inside its package (each has its own lockfile). Full detail is in `README.md`.

| Task | Command |
|------|---------|
| Everything (Postgres + API + web) | `./scripts/dev.sh` |
| Postgres only | `docker compose up -d` |
| Migrate / seed DB (NOT run on boot) | `cd server && pnpm db:migrate && pnpm db:seed` |
| Dev servers | `cd server && pnpm dev` · `cd client && pnpm dev` |
| Tests | `pnpm test` in `server/`, `client/`, `reviewer-core/`, `mcp-server/` |
| MCP server (stdio; Claude Code starts it via `.mcp.json`) | `cd mcp-server && pnpm start` · Inspector: `pnpm mcp:inspect` |
| One test file | `pnpm exec vitest run <path>` |
| Typecheck | `pnpm typecheck` in any package |
| Lint (layer boundaries) | `pnpm lint` in `server/`, `client/`, `mcp-server/` |
| E2E (hermetic, own ports + DB) | `cd e2e && pnpm e2e:hermetic` |
| Verify with a short summary (logs in `.verify/`) | `scripts/verify.sh` (touched packages) · `scripts/verify.sh --full [--e2e]` (everything) |

## Before answering
Always search the relevant package's `docs/`, `specs/`, and `INSIGHTS.md` (and the root `specs/` for cross-package features) for what the
user asks about FIRST — these are curated and may already answer it — then read code.

## Session protocol
- **One SDD stage per session (cost):** every main-session turn re-sends the whole
  conversation, so a long session gets more expensive with each turn. The stages are
  spec (spec-creator → approval), plan (implementation-planner → plan-audit → approval)
  and run (`/sdd-run` → PR). When a stage ends and its result is in a file (spec, plan,
  committed code), tell the user to run `/clear` before the next one, and name the file
  paths the next stage starts from. Don't carry a stage's discussion into the next one.
- **Start:** before touching a package, read its `INSIGHTS.md` and summarize the top 3
  relevant points back — this forces an active read and catches a silently-failed load.
- **Before recording an insight:** re-read that package's `INSIGHTS.md` and do not duplicate
  what's already there.
- **During and at end of session:** run `/engineering-insights` (also auto-triggers on
  non-obvious findings). Record only substantial, file-grounded, non-duplicate findings; if
  nothing substantial came up, write nothing — but don't skip the check. Writes are
  append-only (never overwrite an `INSIGHTS.md`). The only in-place edits allowed are
  (a) adding or refreshing `file:line` evidence, and (b) fixing an entry that this same
  session's code change made wrong. Any other correction is a new superseding entry.
- **Evidence:** every INSIGHTS entry cites `path/file.ts:NN (symbol)`. A line number is
  mandatory so the next developer knows where to look.
- **Adding a doc or spec:** add its row to that folder's `README.md` in the same change.

## Conventions (not obvious from code)
- NOT a monorepo workspace — each package has its own package.json/lockfile; cross-package code is shared via tsconfig path aliases.
- Modules are registered statically in `server/src/modules/index.ts` (no filesystem autoload).
- ESM: relative imports carry the `.js` extension.
- `AGENTS.md` is the source of truth for agent instructions; each `CLAUDE.md` is a one-line `@AGENTS.md` stub so Claude Code loads it — edit `AGENTS.md`, never the stub.

## Do-not-touch
- `server/src/vendor/shared/` and `server/src/db/migrations/` — never hand-edit without coordination.

## Use when
- Stack, commands, architecture, how to run → read `README.md`
- Working inside a package → read that package's AGENTS.md: `server/AGENTS.md`, `client/AGENTS.md`, `reviewer-core/AGENTS.md`, `e2e/AGENTS.md`, `mcp-server/AGENTS.md`
- Writing or changing tests → read `TESTING.md`
- Repo indexing → read `server/src/modules/repo-intel/README.md`
- Agent prompt templates → read `docs/agent-prompts/`
- Writing a feature spec (SDD) → run the `spec-creator` subagent twice: `analysis` mode first (it writes nothing and returns gaps, corner cases, module data flow, UX proposals and numbered questions), put those questions to the user, then `write` mode with the answers. It writes only `SPEC-NN-<slug>.md` (`draft`) with its index row: in `client|server|reviewer-core/specs/` when one package changes, in the root `specs/` (plus pointer rows in each touched package index) when two or more do. Open questions are marked blocking or non-blocking; a spec with a blocking one isn't ready for approval. Only the user sets `approved`; an approved spec is the input for `implementation-planner`. To change a spec later, the user sets it back to `draft` and the main session runs `spec-creator` in `revise` mode with the spec path and the SI*/Q* ids to resolve
- Planning an implementation → run the `implementation-planner` subagent twice: `review` mode first (approved spec path, or a small change that adds no new behaviour; it returns spec issues, questions, improvements and asks multi-agent vs single-agent), put it to the user (spec issues to fix go back to `spec-creator` in `revise` mode, then the review pass runs again), then `plan` mode with the answers. A `single-agent` plan is executed by the main session itself with no subagents; a `multi-agent` plan by implementer → architecture-reviewer (+ implementer fix rounds) → test-writer → plan-verifier (`final`) → doc-writer
- After the `implementation-planner` subagent returns a plan → save it to `docs/plans/YYYY-MM-DD-<slug>.md` with status `draft` and add its row to `docs/plans/README.md` in the same turn. Then run the `plan-verifier` subagent in `plan-audit` mode with the spec path, the plan path and the Requirements Review text; handle its gaps per *Fix rounds and caps* in `.claude/agents/README.md`, add the `Plan audit:` line under `Status: draft`, and only then show the plan for approval (both execution modes). "Show the plan before creating files" holds back implementation, not the plan file
- Executing an approved `multi-agent` plan → the user runs `/sdd-run <spec> [--plan <path>] [--design <path> ...] [extra requirements]` (`.claude/skills/sdd-run/`), or the cheaper `/sdd-run-lite` with the same arguments (`.claude/skills/sdd-run-lite/`: implementer writes code and tests, one `reviewer`, `scripts/verify.sh --full` from the main session); spec-creator and implementation-planner stay manual. After either, log the run with `/workflow-retro deep label:<sdd|lite>-<slug>` so the two can be compared
- Recording a finding into a module's `INSIGHTS.md` → use the `engineering-insights` skill (`.claude/skills/engineering-insights/`)
- Before opening or merging a PR (or when the gate hook blocks `gh pr …`) → ask the user to run `/pr-self-review` (`.claude/skills/pr-self-review/`; auto-invocation is off, so only the user can start it); never bypass the gate unless the user explicitly asks
