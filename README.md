# DevDigest — starter

Local-first AI pull-request review. This is the **starter template**: a
minimal-but-working tool that does exactly one thing end to end — **import a PR
and run an agent review on it**. Every later milestone adds one feature back
(see [_Roadmap_](#roadmap)).

Several standalone packages (no monorepo workspace — each has its own
`package.json` and lockfile; cross-package code is shared through tsconfig path
aliases, not published modules):

| Folder           | Package                     | What it is                                            | Port |
|------------------|-----------------------------|-------------------------------------------------------|------|
| `server/`        | `@devdigest/api`            | Fastify API + Drizzle/Postgres (pgvector)             | 3001 |
| `client/`        | `@devdigest/web`            | Next.js 15 web app (the studio)                       | 3000 |
| `reviewer-core/` | `@devdigest/reviewer-core`  | Pure review engine: diff → prompt → LLM → findings    | —    |
| `e2e/`           | `@devdigest/e2e`            | Deterministic browser e2e (agent-browser)             | —    |
| `mcp-server/`    | `@devdigest/mcp-server`     | Local MCP server (stdio) for Claude Code: agents, reviews, findings, conventions | — |
| `server/src/vendor/shared` | `@devdigest/shared` | Zod contracts shared across every package             | —    |

`repo-intel` (the codebase indexer that powers the **Indexed** badge and feeds
project context into reviews) lives inside the server at
[`server/src/modules/repo-intel`](server/src/modules/repo-intel). Only
**Postgres** runs in Docker; the API and web app run on the host via `pnpm dev`.

## Architecture

```mermaid
flowchart LR
  subgraph Studio["Local studio (your machine)"]
    WEB["client/<br/>Next.js · :3000"]
    API["server/<br/>Fastify · :3001"]
    PG[("Postgres<br/>pgvector")]
    WEB -->|"REST /repos /pulls /agents /runs …"| API
    API --> PG
  end

  CLONE["git clone (add repo)"] --> INDEX["repo-intel<br/>index symbols + import graph<br/>→ repo map"]
  API --> CLONE
  INDEX -->|"repo map = review context"| ENGINE

  ENGINE["reviewer-core/<br/>diff + repo map → prompt → LLM<br/>→ structured findings → grounding gate"]
  LLM["LLM<br/>OpenAI · Anthropic · OpenRouter"]
  API -->|"run review"| ENGINE
  ENGINE --> LLM

  SHARED["@devdigest/shared<br/>Zod contracts"]
  SHARED -.->|"one schema, every package"| WEB
  SHARED -.-> API
  SHARED -.-> ENGINE
```

The review flow end to end: **add a repo** → server clones it and `repo-intel`
indexes it (the **Indexed** badge) → **import PRs** from GitHub → open a PR and
**Review** → `reviewer-core` assembles a prompt from the diff + the repo map,
calls the LLM, validates every finding against the diff (the **grounding gate**
drops hallucinated line references), and persists structured findings with a
severity and score. All local; the only outbound calls are to GitHub (PR data)
and the LLM (via OpenRouter).

Each package has its own README with deeper diagrams:
[`client`](client/README.md) (UI route map) ·
[`server`](server/README.md) (API map) ·
[`reviewer-core`](reviewer-core/README.md) (review pipeline) ·
[`e2e`](e2e/README.md).

## What works on day 1

- **Local launch** — one command brings up Postgres (Docker) + API + web.
- **Settings** — store your LLM API key (OpenAI / Anthropic) and GitHub token.
- **Add repository** — paste a repo URL; the server clones and indexes it.
- **Import pull requests** — pull open PRs and their diff, commits, body, and linked issue.
- **View diff** — GitHub-like diff in the browser.
- **Agents** — built-in reviewers (General, Security, Performance, Test Quality); create/edit your own (model + system prompt).
- **Skills** — reusable, text-only instruction blocks (rubric / convention / security / custom). Create or edit them on `/skills`, import a `.md` or `.zip` (preview first, nothing executed), link and reorder them per agent (agent editor → Skills tab). Enabled + linked skills are added to the prompt in order and show up as their own block in the run trace.
- **Run a review** — single-pass analysis returning structured findings (severity + score), with the grounding gate and repo-map context working from the start.

## Roadmap

These are intentionally **not** in the starter — each milestone adds one back:

| Milestone | You build |
|--------|-----------|
| M1 | Run cost badge · severity filter on findings |
| M2 | Skills in the product · Conventions extractor |
| M3 | Intent layer · Smart Diff |
| M4 | `devdigest-mcp` server · Blast Radius (reads `repo-intel`) |
| M5 | Project Context Folder · Onboarding generator · PR Brief card |
| M6 | Eval pipeline · Secret/Phantom gates · Plan Verifier · Export to CI |
| M7 | Multi-agent review · Run Trace / Live Log · Persistent memory · per-agent stats |
| M8 | Plugin export/import · Agent performance dashboard · weekly digest |

## Prerequisites

- **Node** ≥ 22 · **pnpm** ≥ 10 (`npm i -g pnpm`) · **Docker** (for Postgres)

## Quick start (from zero)

```sh
./scripts/dev.sh
```

This script:
1. starts Postgres (`docker compose up -d`) and waits until it's healthy,
2. creates `server/.env` and `client/.env` from `.env.example` if missing,
3. installs deps in `server/` and `client/` (only when `node_modules` is absent),
4. applies DB migrations and seeds demo data,
5. launches the API (`:3001`) and the web app (`:3000`).

Open **http://localhost:3000**. Press **Ctrl-C** to stop the dev servers —
Postgres keeps running (`docker compose down` to stop it).

If `:3001` or `:3000` is already taken (typically a dev server orphaned by an earlier
run whose terminal was closed), the script stops with the owning PID instead of
starting a second API that dies with `EADDRINUSE`. Run `./scripts/dev.sh --kill-stale`
to stop the leftover server and start fresh.

Flags: `--no-seed` · `--no-client` · `--db-only` · `--help`.

> Add your keys in `server/.env` (`OPENAI_API_KEY` / `ANTHROPIC_API_KEY`,
> `GITHUB_TOKEN`) or via the Settings UI at runtime.

## Manual steps (what the script does)

```sh
docker compose up -d                                   # Postgres + pgvector

cd server && pnpm install
pnpm db:migrate          # apply migrations (NOT run automatically on boot)
pnpm db:seed             # idempotent demo data (optional)
pnpm dev                 # API on :3001

cd ../client && pnpm install && pnpm dev               # web on :3000
```

To export an agent to GitHub Actions (agent editor → CI tab → Add to CI), build the
CI runner bundle once; the server reads `agent-runner/dist/index.js` at export time and
the bundle is not committed:

```sh
cd reviewer-core && pnpm install                       # one-time: agent-runner inlines it
cd ../agent-runner && pnpm install && pnpm build       # → agent-runner/dist/index.js
```

## Useful scripts

`server/`: `dev` · `build` · `db:migrate` · `db:seed` · `db:generate` · `test` · `typecheck`
(unit/integration split: `pnpm exec vitest run --exclude '**/*.it.test.ts'` / `pnpm exec vitest run .it.test`)
`client/`: `dev` · `build` · `start` · `test` · `typecheck`
`mcp-server/`: `start` · `mcp:inspect` · `test` · `typecheck` · `lint`

## Project context settings

Reviews can inject repo docs attached to an agent or skill ([SPEC-01](specs/SPEC-01-project-context-folder.md)).
Three optional `server/.env` variables tune it (`server/src/platform/config.ts:35-46`). An empty or missing
value uses the default. The server reads them at boot, so restart it after a change.

| Variable | Default | Meaning |
|----------|---------|---------|
| `PROJECT_CONTEXT_GLOB` | `**/{specs,docs}/**/*.md` | Which files of `origin/<default_branch>` count as project docs |
| `PROJECT_CONTEXT_BUDGET_TOKENS` | `8000` | Most estimated tokens (`ceil(chars / 4)`) of project context in one prompt; later docs are skipped as "over budget" |
| `PROJECT_CONTEXT_MAX_DOC_BYTES` | `102400` | Per-doc size cap in bytes; larger docs are listed as "too large" and never injected |

The client still shows the budget as a fixed 8,000 (`client/src/components/project-context/constants.ts:2`),
so a changed `PROJECT_CONTEXT_BUDGET_TOKENS` is not reflected in the tab footer. The variables are listed
(empty = default) in `server/.env.example`.

## Use from Claude Code (devdigest-mcp)

Run `cd mcp-server && pnpm install` once and start the stack (`./scripts/dev.sh`, which does not
start the MCP server itself). The root `.mcp.json` registers the `devdigest` MCP server. Approve it
when Claude Code asks, then check `/mcp`. To try it outside Claude Code, run `pnpm mcp:inspect` in
`mcp-server/`.

Tools: `list_agents`, `run_agent_on_pr`, `get_findings`, `get_conventions`, `get_blast_radius`
(stub). Details: [`mcp-server/README.md`](mcp-server/README.md).

## Testing & CI

One test suite per package, each gated by its own GitHub Actions workflow with a
path filter — full strategy in **[`TESTING.md`](TESTING.md)**.

| Suite | Workflow | Needs Docker |
|-------|----------|--------------|
| client (vitest + jsdom) | `client.yml` | no |
| server unit (hermetic) | `server-unit.yml` | no |
| server integration (real Postgres) | `server-integration.yml` | yes |
| reviewer-core (engine) | `reviewer-core.yml` | no |
| mcp-server (MCP tools, in-memory) | `mcp-server.yml` | no |
| web e2e (agent-browser, real stack) | `e2e-web.yml` | yes |

Server tests split by filename: `*.it.test.ts` are DB-backed (testcontainers
Postgres); everything else is hermetic. The browser e2e flows live in
[`e2e/`](e2e/README.md) and run deterministically (no LLM).

### PR self-review gate

Before a PR is opened, run `/pr-self-review` in Claude Code
([`.claude/skills/pr-self-review`](.claude/skills/pr-self-review/SKILL.md)). It routes every changed
file to the skills that own it (UI skills on `client/`, onion/backend skills on `server/` and
`reviewer-core/`, security where relevant), runs lint and typecheck on the touched packages, and
blocks the PR on any CRITICAL finding:

- A Claude Code hook (`.claude/settings.json`) refuses `gh pr create|merge|ready` when the
  report is missing, stale or blocking.
- The skill posts the commit status `pr-self-review`. **One-time setup:** in GitHub →
  Settings → Branches → branch protection for `main`, add `pr-self-review` as a *required status
  check*. Without it, GitHub does not block the merge.
- Optional reminder for manual pushes: `git config core.hooksPath .githooks`.

The status is self-reported from your machine. It prevents accidents; it is not a security control.

## Troubleshooting

- **`relation ... does not exist` / API errors on first run** — migrations weren't
  applied. The server does **not** migrate on boot: run `cd server && pnpm db:migrate`.
- **Port 5432 already in use** — another Postgres is running. Stop it, or change the
  host port in `docker-compose.yml`.
- **`vector` type errors** — the pgvector extension is enabled by migration `0000`;
  make sure migrations ran against the Dockerized DB, not a different one.
- **Reset everything** — `docker compose down -v` drops the volume, then re-run
  `./scripts/dev.sh`.

## License

[MIT](LICENSE) — fork it, extend it, run it inside your own company. The only
requirement is that the copyright notice travels with the copy.

This starter is meant to be copied: keep it in your own fork and grow it
milestone by milestone into your own working PR-review tool — including using it
for your own projects and at work.
