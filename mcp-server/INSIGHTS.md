# mcp-server — insights

Append-only: never overwrite this file. In-place edits are allowed only to add or refresh `file:line` evidence, or to fix an entry that the same session's change made wrong. Re-read it before adding an entry so you do not
duplicate one. Date each entry, cite the `path/file.ts:NN` (symbol) it is grounded in (the line number is mandatory), and record only
substantial findings (prefer "X times out after 30 items" over "X can be tricky").
Every entry belongs under one of the 7 sections below. Written by the
`engineering-insights` skill (`.claude/skills/engineering-insights/`).

## What Works

## What Doesn't Work

## Codebase Patterns
- **2026-11-30** — A detailed finding costs about 240 chars of fixed overhead (keys, UUID id, path, lines) on top of its text, so lowering the rationale/suggestion caps barely moves the response size. 30 detailed findings measured about 27k chars. The size lever is the count: `detailed` is clamped to 20 (`concise` to 30), and titles are capped at 120. Before raising a limit, re-run the size-budget test in `test/format.test.ts`. Evidence: `mcp-server/src/domain/format.ts:101` (maxFindings), `mcp-server/src/constants.ts:32` (findingsDetailedMax).
- **2026-12-01** — The entry above (counts are the size lever) does not hold for `get_blast_radius`. Every list in it (callers, endpoints, crons, other_endpoints) has entries of unbounded length. With the count limits alone (8 symbols × 6 callers + 8 endpoints + 8 crons), the output measured 9,844 chars against an 8,000 budget, and the first size test passed only because its fixture had no endpoints. `buildBlastResult` now cuts each entry to a fixed length (ending in "…") and then drops the trailing, lowest-ranked symbols until `JSON.stringify` fits `LIMITS.blastCharsMax`, setting `truncated`. The stats still cover the whole PR. Any new list-heavy tool needs a hard character cap, plus a worst-case test that fills every list. Evidence: `mcp-server/src/domain/format.ts:273` (blastCharsMax loop), `mcp-server/src/constants.ts:55` (blastCharsMax), `mcp-server/test/format.test.ts:374` (worst-case test).
- **2026-12-02** — Replacing the `lines` string with numeric `start_line`/`end_line` adds about 10 chars per concise finding, so the 20-finding concise budget test measured 4212 against its 4000 limit and the test needs a deliberate bump. `get_findings all_runs=true` adds `runs[]` (max 10 runs x 5 concise findings); `withAllRuns` drops the oldest runs until the JSON fits `LIMITS.findingsCharsMax`; if the top level alone is still too big (e.g. `detailed`), it then drops the lowest-ranked top-level findings, so the result always fits (the budget test was raised to 4500). Evidence: `mcp-server/src/domain/format.ts:87` (toFindingOut), `mcp-server/src/domain/format.ts:240` (withAllRuns cap loop), `mcp-server/test/format.test.ts:196` (size budget test).

## Tool & Library Notes
- **2026-11-30** — Verified against the installed `@modelcontextprotocol/sdk` 1.32.2:
  - `registerTool` takes Zod raw shapes for `inputSchema` and `outputSchema`, and zod 3.25 satisfies its `zod ^3.25 || ^4` dependency.
  - Results with `isError: true` skip `outputSchema` validation (`validateToolOutput`), so error results need no `structuredContent`.
  - A tool registered **without** `inputSchema` gets the callback as `(extra)`, not `(args, extra)`. Reading `args.x` there silently reads `extra`.
  - A success result with an `outputSchema` but no `structuredContent` is rejected with `InvalidParams`.

  Evidence: `mcp-server/node_modules/@modelcontextprotocol/sdk/dist/esm/server/mcp.js:247` (validateToolOutput isError skip), `mcp-server/src/tools/list-agents.ts:24` (no-input callback `(extra)`), `mcp-server/src/tools/shared.ts:75` (toErrorResult).

- **2026-11-30** — SDK 1.32.2 negotiates MCP protocol `2025-11-25` (its `LATEST_PROTOCOL_VERSION`) and still accepts `2025-06-18`, `2025-03-26`, `2024-11-05` and `2024-10-07`. An older client therefore still connects; it just doesn't see newer fields. Evidence: `mcp-server/node_modules/@modelcontextprotocol/sdk/dist/esm/types.js:2` (LATEST_PROTOCOL_VERSION), `mcp-server/node_modules/@modelcontextprotocol/sdk/dist/esm/types.js:4` (SUPPORTED_PROTOCOL_VERSIONS).
- **2026-11-30** — In ESLint flat config, when two blocks both match a file and set the same rule (e.g. `no-restricted-globals`), the later block **replaces** the earlier one rather than merging. That is why the `process` ban for `api/`, `tools/`, `server.ts` and `constants.ts` is a separate block whose files don't overlap `domain/`/`app/` (those blocks also ban `fetch`). `process.env` uses a different rule, `no-restricted-properties`, so it can safely cover all of `src`. Check with a `--stdin --stdin-filename src/domain/x.ts` probe after any change. Evidence: `mcp-server/eslint.config.mjs:43` (domain globals), `mcp-server/eslint.config.mjs:82` (process.env everywhere), `mcp-server/eslint.config.mjs:91` (process for outer files).

- **2026-11-30** — zod 3 still runs `.refine(fn)` after `.url()` has already failed, so a `new URL(u)` inside the refine throws a raw `TypeError: Invalid URL` out of `safeParse` instead of producing an issue. Guard with `URL.canParse(u)` first. Evidence: `mcp-server/src/config.ts:31` (DEVDIGEST_API_URL refine), `mcp-server/test/config.test.ts:34` (malformed URL case).

- **2026-11-30** — `claude mcp add` gotchas:
  - `-e/--env <env...>` is **variadic**, so `claude mcp add -e K=V devdigest -- node …` registers a server with the wrong name, because `devdigest` is taken as a second env value. Put the name before `-e`.
  - `--scope local` registrations are keyed to the directory `claude` runs in. Registering from `mcp-server/` would hide the server from sessions opened in the repo root.

  `scripts/claude.mjs` therefore runs `claude` with `cwd: repoRoot`, and `--dry-run` shows the exact command. Evidence: `mcp-server/scripts/claude.mjs:31` (arg order), `mcp-server/scripts/claude.mjs:49` (cwd repoRoot).

## Recurring Errors & Fixes
- **2026-11-30** — `pnpm install` (pnpm 12) in a new package exits with `ERR_PNPM_IGNORED_BUILDS … esbuild` (pulled in by tsx and vitest) even though every package was installed, so the install looks failed and esbuild's postinstall never ran. Fix: a package-local `pnpm-workspace.yaml` with `allowBuilds: { esbuild: true }`, the same as server and client, then re-run `pnpm install`. Evidence: `mcp-server/pnpm-workspace.yaml:2` (esbuild: true), `server/pnpm-workspace.yaml:3` (esbuild: true).

## Session Notes

### 2026-11-30
- Built devdigest-mcp following `docs/plans/2026-11-30-devdigest-mcp-server.md`. It is a stdio server and only an HTTP client to the API on :3001: zero server changes.
- It has five tools, and `get_blast_radius` is a stub.
- Ring rules (D6) are enforced by `eslint.config.mjs`. `app/` owns its own `ApiPort` (`src/app/ports.ts`) rather than importing types from `api/client`, which is stricter than the plan.
- Smoke-checked over stdio (5 tools, instructions 315 chars, no `_meta`) and over the in-memory transport against a fake API (all success paths pass SDK output validation).
- Tests are not written yet; they are test-writer's job.
- Supersedes the line above: test-writer wrote 8 test files (146 tests, all green after fixes). They exposed two defects: the config URL `refine` and the detailed size budget (→ D8).
- architecture-reviewer found 0 CRITICAL / 0 WARNING. plan-verifier found 0 missing. Their follow-ups are applied as D9: the `runVanished` error text, a next step on 4xx, wider `process` lint bans, precise D7 comments, plan Scope rows.
- Still open: the manual checks against the live API (`/mcp`, seed PR #482) and the first CI run of `mcp-server.yml`.
- D10: the root `.mcp.json` was removed, so the server starts only on demand (`pnpm mcp:inspect` / `mcp:claude:add`).
- Verified live against the seeded API through the Inspector CLI mode: `tools/list` shows 5 tools; `list_agents` returns 5 agents; `get_findings acme/payments-api 482` returns `request_changes`/61 with 2 findings; `get_conventions` returns an empty list with a hint.
- The Inspector's `--strict` mode reports 12 non-blocking portability warnings: nullable output fields are emitted as `type: [x, "null"]`.
- D11 (supersedes the D10 line above): the root `.mcp.json` is restored. The `mcp:claude:add`/`remove` scripts and `scripts/claude.mjs` are removed; `mcp:inspect` stays. The `claude mcp add` gotchas noted above still apply to anyone who registers the server by hand.

## Open Questions
