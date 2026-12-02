# devdigest-mcp (`@devdigest/mcp-server`)

A local MCP server that lets Claude Code use DevDigest: list reviewer agents, run a review on a
pull request, read findings and read repo conventions. It runs over **stdio** and is a thin
HTTP client to the DevDigest API on `127.0.0.1:3001`. It never touches the database.

Design, decisions and tool contracts: [`docs/plans/2026-11-30-devdigest-mcp-server.md`](../docs/plans/2026-11-30-devdigest-mcp-server.md).

## Setup

```sh
cd mcp-server && pnpm install      # once
./scripts/dev.sh                   # from the repo root: Postgres + API (+ web)
```

`./scripts/dev.sh` does not launch the MCP server. It is stdio, so a client launches it:

- **Claude Code:** the repo-root `.mcp.json` registers it as `devdigest`. Claude Code asks you to
  approve it the first time. After that it starts with each Claude Code session opened in the repo
  root, and `/mcp` should show `devdigest` connected with 5 tools. You can disable it per user in `/mcp`.
- **MCP Inspector (browser UI):** `pnpm mcp:inspect` in `mcp-server/`.
- **Bare stdio server (debugging):** `pnpm start`.

## Tools

| Tool | Args | Does | Notes |
|------|------|------|-------|
| `list_agents` | — | Lists reviewer agents (`id`, `name`, `model`, `enabled`, `description` cut to 200 chars) | read-only |
| `run_agent_on_pr` | `repo`, `pr`, `agent` | Starts a review, waits up to ~2 min, returns verdict + findings | **paid LLM call**, 10 starts/min; on timeout returns `status: "running"` + `run_id` (the run continues) |
| `get_findings` | `repo`, `pr`, `agent?`, `run_id?`, `all_runs?`, `severity?`, `limit?`, `response_format?` | Verdict + findings of the latest finished review (or a given run/agent). Each finding has numeric `start_line` / `end_line` (null when unknown). `all_runs=true` also returns `runs[]`: every finished run, newest first, up to 10 runs x 5 concise findings | read-only; `severity` = this level and above; concise by default; `all_runs` cannot be combined with `run_id`; `runs[]` is capped at 24k chars (`truncated` + hint, use `run_id` for one run's full list) |
| `get_conventions` | `repo`, `status?`, `limit?` | Repo coding conventions (accepted by default) | read-only |
| `get_blast_radius` | `repo`, `pr` | Impact map of a PR from the prebuilt repo-intel index: changed symbols, callers as `file:line`, and the endpoints and crons they reach. Same data as the web Overview card (`GET /pulls/:id/blast`) | read-only, free (no LLM); lists are clamped (`truncated`), `stats` cover the whole PR; `degraded: true` + `reason` when the index is missing or partial (resync in the web UI) |

`repo` is `owner/name`; `pr` is a number, `"#482"` or a GitHub PR URL; `agent` is a name or id
from `list_agents`. Every error is returned as `isError: true` with the next step to take.

## Environment

| Variable | Default | Meaning |
|----------|---------|---------|
| `DEVDIGEST_API_URL` | `http://127.0.0.1:3001` | API base URL (http/https only, loopback host expected) |
| `DEVDIGEST_MCP_WAIT_MS` | `120000` | How long `run_agent_on_pr` waits (clamped 5 s – 10 min) |
| `DEVDIGEST_MCP_POLL_MS` | `3000` | Poll interval while waiting (clamped 0.5 – 60 s) |

## Inspect manually

```sh
# in mcp-server/, with the API running
pnpm mcp:inspect                     # browser UI

# or headless (CLI mode), from the repo root:
npx -y @modelcontextprotocol/inspector --cli -e DEVDIGEST_API_URL=http://127.0.0.1:3001 \
  node mcp-server/node_modules/tsx/dist/cli.mjs mcp-server/src/index.ts --method tools/list
npx -y @modelcontextprotocol/inspector --cli -e DEVDIGEST_API_URL=http://127.0.0.1:3001 \
  node mcp-server/node_modules/tsx/dist/cli.mjs mcp-server/src/index.ts \
  --method tools/call --tool-name get_findings --tool-arg repo=acme/payments-api --tool-arg pr=482
```

## Troubleshooting

- **"DevDigest API is not reachable"** — start the stack with `./scripts/dev.sh`.
- **"API error 500 … db:migrate && db:seed"** — fresh DB: `cd server && pnpm db:migrate && pnpm db:seed`.
- **"refused the request (forbidden_host)"** — use a loopback `DEVDIGEST_API_URL` (`127.0.0.1` / `localhost`).
- **Seed data:** the seeded review of `acme/payments-api#482` has no agent and no run, so
  `get_findings` with `agent=…` returns "no review", and `run_agent_on_pr` on the seed repo fails
  (it is not cloned). Use a real connected repo for full runs.
- **`devdigest` not connected in `/mcp`**: run `pnpm install` in `mcp-server/`. The `.mcp.json` launch
  command expects `mcp-server/node_modules/tsx/dist/cli.mjs`, with the repo root as cwd.
