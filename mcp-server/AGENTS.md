# mcp-server — devdigest-mcp, local MCP server (`@devdigest/mcp-server`)

Tools reference, env vars and troubleshooting live in `README.md`. Design and decisions:
`../docs/plans/2026-11-30-devdigest-mcp-server.md`.

## Before answering
Search this package's `README.md` and `INSIGHTS.md` for what the user asks about FIRST, then read code.

## Commands
- `pnpm start`: run the server over stdio. Claude Code normally starts it through the root `.mcp.json`; `dev.sh` never does. `pnpm mcp:inspect` opens the MCP Inspector UI.
- `pnpm test` · one file: `pnpm exec vitest run test/format.test.ts`
- `pnpm typecheck` · `pnpm lint` (includes the ring rules below)
- Headless check (from the repo root, API running): `npx -y @modelcontextprotocol/inspector --cli -e DEVDIGEST_API_URL=http://127.0.0.1:3001 node mcp-server/node_modules/tsx/dist/cli.mjs mcp-server/src/index.ts --method tools/list`

## Conventions (not obvious from code)
- **stdout is the MCP protocol.** Never `console.log`; diagnostics go to `console.error` (lint-enforced).
- **HTTP client only.** All data comes from the API on :3001 (`src/api/client.ts`); no DB, no server imports, no `vendor/shared` alias (local lenient wire schemas in `src/api/schemas.ts`, each citing its source contract).
- **Rings** (onion by analogy, enforced by `eslint.config.mjs`): `domain/` pure → `app/` use-cases over `app/ports.ts` → `api/` (HTTP adapter) and `tools/` + `server.ts` (MCP adapter) → `index.ts` composition root. `process.env` is read only in `src/config.ts`.
- **Every tool error is `isError: true` with a next step** (a tool, a command or a UI action). Texts live in `src/domain/errors.ts`; handlers never throw (`runTool`).
- **Tool contracts are fixed by the plan** (names, descriptions, schemas, annotations). Every `outputSchema` is one top-level object, never a union. Keep `INSTRUCTIONS` ≤ 600 chars; never set `alwaysLoad`.
- `domain/format.ts` `activeFindings` mirrors `server/src/modules/smart-diff/helpers.ts:27` (latestActiveFindings) — change both together.

## Do-not-touch
- Nothing package-local. Never edit `../server/src/vendor/shared/` from here.

## Use when
- Tool behaviour, env vars, troubleshooting → read `README.md`
- Writing tests → read `../TESTING.md`
