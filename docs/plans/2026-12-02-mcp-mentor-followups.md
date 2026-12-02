# Development Plan: devdigest-mcp follow-ups from the mentor review (L04)

Status: done (2026-12-02)

Post-review fix (main session, after plan-verifier): the `withAllRuns` hard cap only dropped runs, so `all_runs` + `response_format="detailed"` could exceed `findingsCharsMax`. It now also drops the lowest-ranked top-level findings when runs alone are not enough (with `truncated` and a hint), and a test covers that case. Deviations accepted: `AgentInfo.description` is optional (the output `AgentOut.description` is `string | null`), `withAllRuns` is a separate function, and the concise size-budget test was raised from 4000 to 4500.

## Context
The mentor accepted the L04 PR (#7) and left four polishing notes on `devdigest-mcp`. Three of them are valid:
1. **`list_agents` has no `description`.** Without it, an agent can't pick a reviewer unless it opens each one.
2. **`get_findings` returns a location as a `lines` string** (`"40-52"`) **and has no way to see all runs.** It only accepts `run_id`. With numeric `start_line` / `end_line` and an `all_runs` flag, results would be easier to filter and to compare across runs.
3. **`mcp-server/package.json` still says `get_blast_radius (stub)`**, which is misleading.

The fourth note, "INSIGHTS.md is only a template", is out of date. `mcp-server/INSIGHTS.md` already has 8 dated entries with `file:line` evidence, both locally and on the pushed branch. There is nothing to change; we answer it in the PR reply.

Scope agreed with the user: the mentor's points only. The self-review WARNINGs (Resync refetch timing, the Resync error state, and two card tests) are left for later. For `all_runs`, we return **the full findings for each run**, with per-run caps.

## Verified facts
- The Agent contract has `description: string` (`server/src/vendor/shared/contracts/knowledge.ts:179`). The MCP `AgentWire` (`mcp-server/src/api/schemas.ts:15`) is `.passthrough()`, so the field already arrives but is never declared. `AgentInfo` (`mcp-server/src/domain/types.ts:13`) and `listAgents` (`mcp-server/src/app/use-cases.ts:62`) drop it, and the outputSchema in `mcp-server/src/tools/list-agents.ts:21` omits it.
- `toFindingOut` (`mcp-server/src/domain/format.ts:80`) builds `lines` with `formatLines` (`format.ts:76`). The `FindingOut` shape is in `types.ts:93`, and its schema `lines: z.string().nullable()` is in `tools/shared.ts:36`. `ReviewResult` (`types.ts:108`, schema `shared.ts:48`) is also returned by `run_agent_on_pr`, so both tools change together.
- `pickReview` (`format.ts:46`) keeps `kind === 'review'`, filters by run and agent, and returns only the newest review. `getFindings` (`use-cases.ts:160`) already loads every review of the PR with one `listReviews` call. `all_runs` therefore needs **no server or API change**.
- Size rules (mcp-server INSIGHTS, 2026-11-30 and 2026-12-01):
  - Item counts alone do not bound the response size. List-heavy output needs a hard character cap plus a worst-case test.
  - `buildBlastResult` (`format.ts`, the `blastCharsMax` loop) is the pattern to reuse.

## Tool contract changes (in plain words)

| Tool | Input | What changes in the output |
|---|---|---|
| `list_agents` | none | Each agent also has a `description`, cut to `LIMITS.agentDescriptionMax` (~200 chars) with "…". The tool description mentions it. |
| `get_findings` | new optional `all_runs: boolean` (default `false`); it can't be combined with `run_id` | Each finding returns **`start_line` and `end_line` (numbers or null) instead of `lines`**. With `all_runs=true`, the top level is still the latest review (unchanged), and a new `runs[]` lists every finished review run of the PR, newest first. `agent` and `severity` filters apply to it. |
| `run_agent_on_pr` | unchanged | Findings get `start_line` / `end_line` instead of `lines` (it shares `ReviewResult`). |

The new `runs[]` entry: `{ run_id, agent, reviewed_at, verdict, score, counts, total, returned, truncated, findings: FindingOut[] }`.
- Findings are concise (no rationale or suggestion), sorted like the main list, and capped at `LIMITS.findingsPerRunMax` (5).
- There are at most `LIMITS.allRunsMax` runs (10).
- A hard cap, `LIMITS.findingsCharsMax`, drops the oldest runs until the result fits. It sets `truncated: true` and a hint to use `run_id` for the full list of one run.

Example (`all_runs=true`):
```
{ repo, pr, agent, run_id: "r3", verdict, counts, findings: [{severity, file, start_line: 40, end_line: 52, title}],
  runs: [ { run_id: "r3", agent: "General",  reviewed_at, verdict, score, counts, total, returned: 5, truncated, findings: [...] },
          { run_id: "r2", agent: "Security", ... } ],
  truncated, hint }
```
`runs` is optional in the schema, which keeps `outputSchema` a single top-level object.

## Changes (all in `mcp-server/` plus docs)
1. **list_agents description**
   - `api/schemas.ts` `AgentWire`: add `description: z.string().nullish()`, which is lenient.
   - `domain/types.ts` `AgentInfo`: add `description: string | null`.
   - `use-cases.ts` `listAgents`: map the field through `truncate()` (the existing helper in `format.ts`).
   - `tools/list-agents.ts`: update the outputSchema and the description text.
   - `constants.ts`: add `agentDescriptionMax`.
2. **Numeric line numbers**
   - `FindingOut` gets `start_line: number | null; end_line: number | null` in place of `lines`. The schema in `tools/shared.ts` changes to match.
   - `toFindingOut`: values ≤ 0 or non-finite become `null`, the same rule as `formatLines`. Delete `formatLines` if nothing else uses it.
3. **all_runs**
   - `tools/get-findings.ts`: add the `all_runs` input and one sentence in the description saying when to use it (comparing runs or agents).
   - `use-cases.ts` `getFindings`: if both `run_id` and `all_runs` are set, return a `ToolError` with a next step (new text in `domain/errors.ts`). With `all_runs`, build the runs list from the reviews it already loaded.
   - `domain/format.ts`:
     - new pure `reviewsByRun(reviews, { agentId })`, which returns the `kind==='review'` rows newest first;
     - new `buildRunsResult(...)` (or an `opts.allRuns` branch in `buildReviewResult`) that reuses `activeFindings`, `sortFindings`, `filterMinSeverity`, `countBySeverity` and `toFindingOut`, applies the caps, then the char-cap loop.
   - `types.ts`: add `RunReviewOut` and optional `runs?: RunReviewOut[]` on `ReviewResult`.
   - `tools/shared.ts`: mirror both in the `ReviewResult` schema.
   - `constants.ts`: add `allRunsMax`, `findingsPerRunMax` and `findingsCharsMax`, each with a comment.
4. **package.json and docs**
   - `mcp-server/package.json` description: replace "get_blast_radius (stub)" with "get_blast_radius".
   - `mcp-server/README.md` tool table: add `description`, `start_line`/`end_line` and `all_runs`.
   - `docs/plans/2026-11-30-devdigest-mcp-server.md`: add a superseding note under the `get_findings` / `list_agents` contracts.

No server, client, `vendor/shared` or migration changes.

## Process (repo pipeline)
1. Save this plan as `docs/plans/2026-12-02-mcp-mentor-followups.md` with status `approved`, plus its row in `docs/plans/README.md`.
2. **implementer**: steps 1–4. It updates existing tests that pin `lines` and the old `list_agents` shape (`test/format.test.ts`, `server.test.ts`, `use-cases.test.ts`) as intended updates.
3. **test-writer** adds:
   - format tests: numeric lines and null handling; `reviewsByRun` ordering and agent filter; per-run and run-count caps; a worst-case test (10 runs × many long findings ≤ `findingsCharsMax`);
   - use-case tests: `all_runs` happy path, `all_runs` + `run_id` error, `description` passthrough and truncation;
   - a protocol test: `structuredContent` with `runs` parses against the outputSchema.
4. **architecture-reviewer** and **plan-verifier**, in parallel.
5. Run `engineering-insights` for mcp-server, and record a finding only if one is new.
6. Run `/pr-self-review` (user), then commit when told and push to update PR #7, then reply to the mentor. That reply notes that INSIGHTS already has entries, and that the self-review warnings are tracked for later.

## Verification
- `cd mcp-server && pnpm test && pnpm typecheck && pnpm lint`. All must pass, including the new worst-case size test.
- Live check with the Inspector CLI from the repo root, with the API running:
  - `npx -y @modelcontextprotocol/inspector --cli -e DEVDIGEST_API_URL=http://127.0.0.1:3001 node mcp-server/node_modules/tsx/dist/cli.mjs mcp-server/src/index.ts --method tools/call --tool-name list_agents` shows `description` on each agent.
  - Calling `get_findings` with `repo=acme/payments-api pr=482 all_runs=true` returns numeric `start_line`/`end_line` and a `runs[]` newest first.
  - The same call with `run_id` + `all_runs` returns `isError` with a next step.
- After restarting Claude Code, the same calls through the `devdigest` MCP server give the same results.
