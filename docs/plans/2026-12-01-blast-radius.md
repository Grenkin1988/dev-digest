# Development Plan: Blast Radius (server module + Overview card + MCP tool)

Status: done (2026-12-01)

Agreed decisions (2026-12-01), the recommended answers:
- **Q1 = yes**: Step 2 runs, so the facade caps callers per symbol (`MAX_CALLERS_PER_SYMBOL` per `viaSymbol`).
- **Q2 = yes**: a `partial` index is `degraded: true, reason: 'index_partial'`, and its data is still shown.
- **Q3 = yes**: `file:line` links use `indexed_sha`, falling back to the PR `head_sha`.
- **Q4 = yes**: no e2e flow in this change.
- **OPTIONAL phase (O1 Graph, O2 Prior PRs)**: not in this change. O1 may be planned separately later.

Post-review fix (2026-12-01, main session, after plan-verifier): the MCP output measured 9,844 chars with full endpoint and cron lists, against the 8,000 budget (T10 tested callers only).
- `LIMITS.blastEndpointsMax` is now 4.
- New limits: `blastCallerEntryMax` 160 and `blastTagMax` 80 (entries are cut with "…"), and `blastCharsMax` 8000, a hard cap that drops trailing symbols until the result fits.
- A worst-case test was added to `mcp-server/test/format.test.ts`.
- `mcp-server/src/tools/shared.ts` (`BlastOutput`) was changed but was not listed in Scope: it holds the Step 12 outputSchema.

## Goal
On the PR Overview tab, reviewers see a **Blast radius** card. It lists the symbols the PR changes, who calls each one (`file:line` links to GitHub), and the HTTP endpoints and cron jobs those callers register. All of it is read from the prebuilt repo-intel index: no LLM call and no re-parsing. A new route `GET /pulls/:id/blast` serves the card. The MCP tool `get_blast_radius` (a stub today) calls the same route and returns the same map. When the index can't be trusted (flag off, failed, partial, no data), both the UI and the tool show a degraded marker with the reason, and the UI also offers a Resync button.

## Context read
- `AGENTS.md`, `server/AGENTS.md`, `client/AGENTS.md`, `mcp-server/AGENTS.md`:
  - modules are registered statically in `src/modules/index.ts`;
  - the Zod contracts from `vendor/shared` are the route schemas;
  - `vendor/shared` (server and client) is do-not-touch;
  - client data goes through TanStack hooks and its strings through next-intl;
  - mcp-server is an HTTP client only, with local lenient wire schemas, errors in `domain/errors.ts`, and one top-level object per `outputSchema`.
- `server/INSIGHTS.md`, top 3:
  1. Response schemas are enforced at runtime, so an off-contract value is a 500 (2026-11-24).
  2. Services take narrow deps from `platform/container.ts`. Routes never touch db or repositories (2026-11-24).
  3. Hermetic route tests need a service-level `ContainerOverrides.<service>` plus `fakeAuth` (2026-11-25, 2026-11-27).
  Also relevant: `pr_files` and the git diff can differ (2026-11-29).
- `client/INSIGHTS.md`, top 3:
  1. The Overview hosts the Intent card; the right slot of the `briefRow` grid is reserved for Blast radius (`OverviewTab/styles.ts:14-21`).
  2. A component test must pass every message namespace it renders.
  3. `@testing-library/user-event` isn't installed, so tests use `fireEvent`.
- `mcp-server/INSIGHTS.md`:
  - a result with `outputSchema` but no `structuredContent` is rejected;
  - `isError` results skip output validation;
  - the size lever is the item count (`format.ts:101`).
- `server/src/modules/repo-intel/README.md`: Blast radius (L04) is built on `repoIntel.getBlastRadius`; the index is only read.
- `docs/plans/2026-11-30-devdigest-mcp-server.md` §Tool contracts (lines 240-427) and DoD (546-562): rules for descriptions, schemas, size budgets and errors.
- `server/docs`, `server/specs`, `client/docs`, `client/specs`: nothing blast-specific (the specs indexes are empty).

## Verified facts that shape the design
1. **Facade**:
   - `RepoIntelService.getBlastRadius` (`server/src/modules/repo-intel/service.ts:67`) delegates to `BlastRadius.get` (`repo-intel/blast.ts:31`).
   - The persistent path (`blast.ts:126`) runs only when `REPO_INTEL_ENABLED` is on and the index status is `full` or `partial`. It returns `degraded: false` and a `factsByFile` map.
   - Otherwise the ripgrep fallback (`blast.ts:39-114`) runs. It always returns `degraded: true, reason: 'no_data'` and has no `factsByFile`.
2. **Self-exclusion is NOT guaranteed on the persistent path.**
   - The ripgrep path skips the declaring file (`blast.ts:84`).
   - `getResolvedCallers` (`repo-intel/repository.ts:503-531`) filters only by `declFile IN changedFiles` and `toSymbol IN names`. It has no `fromPath <> declFile`.
   - So a guard and a test are required.
3. **The cap is global, not per symbol.** `blast.ts:197` does `callers.slice(0, MAX_CALLERS_PER_SYMBOL)` over all symbols together, even though `constants.ts:29` documents "cap per changed symbol". → Q1.
4. **Degraded reasons are coarse.**
   - The facade never emits `flag_off`, `index_failed` or `index_partial` for blast. A `partial` index is served as `degraded: false`.
   - `tryGetIndexState` (`repository.ts:205-239`) gives `status`, `degradedReason` and `lastIndexedSha`.
   - No producer emits `repo_too_large`. The walk's `bounded` cap doesn't change the status (`pipeline/walk.ts:65`, `pipeline/full.ts:254`).
5. **Endpoints and crons are per caller file.** `file_facts` come from `extractEndpoints` and `extractCrons` (`adapters/codeindex/extract.ts:182, 202`). The endpoint regex matches only a **single-line** `app.get('/path'…`, so multi-line registrations like `smart-diff/routes.ts:15-17` aren't detected.
6. **Contract.**
   - `BlastRadius` lives at `server/src/vendor/shared/contracts/brief.ts:87`, with `ChangedSymbol` at :65, `BlastCaller` at :72 and `DownstreamImpact` at :79.
   - The client copy of `brief.ts` is byte-identical (CRLF-normalised diff).
   - The contract has no `degraded` or `reason` field.
7. **PR data.**
   - `PrDetail` (`contracts/platform.ts:218`) has `files`, `head_sha` and `base` (a branch name). It has no repo id and no base SHA.
   - `reviewRepo.getPull(ws, prId)` (`reviews/repository.ts:31`) is workspace-scoped and returns the `PullRow` with `repoId`.
8. **Client.**
   - `useRepoIntelStatus` and `useResyncRepoIntel` already exist (`client/src/lib/hooks/repo-intel.ts:32, 42`).
   - `repoKeys.intelState` is at `keys.ts:20`.
   - `githubBlobUrl` is at `client/src/lib/github-urls.ts:24`.
   - `PrDetailView` has `repoFullName` (`PrDetailView.tsx:39`) but renders `<OverviewTab pr={pr} />` without it (:92).
   - Icons available: `Code`, `CornerDownRight`, `Globe`, `Clock`, `ChevronDown/Right`, `AlertTriangle`, `RefreshCw`, `Zap`. Primitives available: `Chip`, `MonoLink`, `Badge`, `Button`.
9. **MCP.**
   - The stub is in `mcp-server/src/tools/get-blast-radius.ts:14`, `app/use-cases.ts:216` and `domain/errors.ts:334`.
   - `resolvePr` (`use-cases.ts:35`) is already shared with get_findings.
   - The existing tests pin the stub: `test/server.test.ts:67-91, 172-177`, `test/use-cases.test.ts:304-308` and `test/errors.test.ts:93`.

## Design decisions
- **D1. Response shape.** A server-local schema `BlastRadiusResponse = BlastRadius.extend({...})` in `server/src/modules/blast/schemas.ts` (new). This is a flat extension (not a wrapper), so any response parses as `BlastRadius` (Zod strips unknown keys), which satisfies the P2 requirement. The added fields are:
  ```
  degraded: boolean
  reason: z.enum(['flag_off','index_failed','index_partial','repo_too_large','no_data']).nullable()
  indexed_sha: string | null          // repo_index_state.last_indexed_sha
  stats: { symbols, callers, endpoints, crons }  (ints)
  other_endpoints: string[]           // facade endpoints not attributable to any group
  ```
  The client-side type is `BlastView = BlastRadius & {…}`, declared in `client/src/lib/hooks/blast.ts` (new). This follows the `RepoIntelState` precedent at `hooks/repo-intel.ts:15` ("kept local, not in @devdigest/shared"). The MCP side gets its own lenient `BlastWire` in `mcp-server/src/api/schemas.ts`. No vendor edits.
- **D2. Changed files come from `pr_files`**, via `pullsService.detail(ws, prId).files`. This is the same source smart-diff uses (`container.ts:217`).
  - Why: it's a pure read, and it's the list the Files changed tab shows.
  - The git diff (`reviews/diff-loader.ts:30`) needs a `fetchPullHead` with a 30 s timeout, which is wrong for a GET.
  - Trade-off: `pr_files` can be shorter than the git diff (server INSIGHTS 2026-11-29). This is documented in Risks.
- **D3. Reason refinement.** The service calls `getBlastRadius` **once** and `getIndexState` once. A pure helper `resolveDegradation(blast, state, enabled)` decides, first match wins:
  1. `!enabled` → `flag_off`
  2. `state.status === 'failed'` → `index_failed`
  3. `state.degradedReason` (when present) → that reason (this passes `repo_too_large` through if it ever appears)
  4. `blast.degraded` → `blast.reason ?? 'no_data'`
  5. `state.status === 'partial'` → `degraded: true`, `index_partial`, **data still shown**
  6. otherwise → `degraded: false`, `reason: null`
- **D4. Link SHA = `indexed_sha`**, falling back to the PR `head_sha` when it's null or empty.
  - Callers' file and line come from the index, which was built at `lastIndexedSha` (the clone's default-branch HEAD).
  - The head SHA misplaces lines whenever the PR edits the caller file.
  - There's no base SHA in `PrDetail`, and the base branch moves.
- **D5. Grouping, a pure helper in `blast/helpers.ts`:**
  - group `callers` by `viaSymbol`;
  - drop self-callers (any `changedSymbols` entry with `name === viaSymbol && file === caller.file`);
  - endpoints and crons of a group = the de-duplicated union of `factsByFile[c.file]` over its callers;
  - `other_endpoints` = `impactedEndpoints` minus every group's endpoints;
  - sort groups by max caller `rank` desc, then caller count desc, then symbol name. The facade has already sorted callers by rank (`blast.ts:183`);
  - `downstream` only includes symbols with ≥1 caller;
  - `summary` is a template string from `stats`, e.g. `"2 changed symbols reach 14 callers, 3 endpoints and 1 cron."`. With no downstream it's `"N changed symbol(s), no downstream callers found."`.
- **D6. Log line (P2 proof).** The service logs `info` once per request:
  `{ prId, repoId, files: N, source: 'persistent-index' | 'ripgrep-fallback', indexState: status, indexedSha, symbols, callers, endpoints, crons, ms }` with the message `blast: read prebuilt index`. The message is `blast: degraded (<reason>)` when degraded. `source` is `'persistent-index'` exactly when the facade returned `degraded: false` (`blast.ts:200`).

## Scope
| Path | New / modify | Why |
|---|---|---|
| `server/src/modules/blast/constants.ts` | new | degraded reason list (mirrors `repo-intel/types.ts:27`), summary templates |
| `server/src/modules/blast/types.ts` | new | structural input shapes (`BlastInput` mirrors `BlastResult` and `IndexState` subsets) |
| `server/src/modules/blast/helpers.ts` | new | pure `groupBlast`, `resolveDegradation`, `buildSummary` |
| `server/src/modules/blast/schemas.ts` | new | `BlastRadiusResponse = BlastRadius.extend(...)` (D1) |
| `server/src/modules/blast/deps.ts` | new | `BlastDeps` narrow interface |
| `server/src/modules/blast/service.ts` | new | `BlastService.get(ws, prId)` |
| `server/src/modules/blast/routes.ts` | new | `GET /pulls/:id/blast` |
| `server/src/modules/index.ts` | modify | register `blast` |
| `server/src/platform/container.ts` | modify | `blastService` getter, plus a `ContainerOverrides.blastService` field |
| `server/src/modules/repo-intel/blast.ts` | modify (only if Q1 = yes) | per-symbol cap instead of the global `slice` at :197 |
| `client/src/lib/hooks/keys.ts` | modify | `blastKeys.forPr` |
| `client/src/lib/hooks/blast.ts` | new | `useBlastRadius(prId)`, `BlastView` type |
| `client/src/lib/hooks/index.ts` | modify | export the new hook, key and type (explicit named exports) |
| `client/src/lib/hooks/repo-intel.ts` | modify | `useResyncRepoIntel` also invalidates the `["blast"]` prefix |
| `client/src/app/repos/[repoId]/pulls/[number]/_components/OverviewTab/_components/BlastRadiusCard/` | new | `BlastRadiusCard.tsx`, `index.ts`, `helpers.ts`, `constants.ts`, `styles.ts`, `_components/SymbolGroup/` |
| `.../OverviewTab/OverviewTab.tsx` | modify | render the card in the `briefRow` right slot; new props `repoId` and `repoFullName` |
| `.../PrDetailView/PrDetailView.tsx` | modify | pass `repoId` and `repoFullName` to `OverviewTab` (:92) |
| `client/messages/en/blast.json` | modify | new keys (Step 8) |
| `mcp-server/src/api/schemas.ts`, `src/api/client.ts`, `src/app/ports.ts` | modify | `BlastWire`, `getBlast(prId)` |
| `mcp-server/src/domain/types.ts`, `src/domain/format.ts`, `src/constants.ts` | modify | `BlastRecord`, `buildBlastResult` (compact and clamped), limits |
| `mcp-server/src/app/use-cases.ts`, `src/tools/get-blast-radius.ts`, `src/domain/errors.ts` | modify | the real tool; remove `blastNotImplemented` |
| `mcp-server/README.md`, `docs/plans/2026-11-30-devdigest-mcp-server.md` | modify | tool reference; add a superseding note to §5 (stub → real) |
| `server/src/modules/blast/README.md` | new | module doc (route, data source, degraded mapping). No docs-folder index row is needed: module READMEs aren't indexed. |

## Out of scope
- Any edit to `server/src/vendor/shared/`, `client/src/vendor/{shared,ui}/` or `server/src/db/migrations/`.
- Changing the indexer. Making `extractEndpoints` see multi-line `app.get(` registrations is a follow-up (Risks).
- BFS beyond direct callers (`BFS_DEPTH` stays unused by the facade).
- An e2e flow (seeded data has no index; see Q4).
- Architecture and security review (the architecture-reviewer and plan-verifier agents, plus the user's `/pr-self-review`).
- The OPTIONAL phase below, unless the user opts in.

## UI & API map

**Normal (expanded first group; the Overview's right slot of the `briefRow`)**
```
┌ ⚡ BLAST RADIUS ───────────────────────────────────────────────┐
│ <> 2 symbols   ↳ 14 callers   ⊕ 3 endpoints   ◷ 1 cron           │
│ ⌄ <> getContext()                                   12 callers   │
│    ↳ src/modules/agents/routes.ts:73        (mono, link ↗)       │
│    ↳ src/modules/reviews/routes.ts:97                            │
│    …                                                              │
│    [⊕ GET /agents] [⊕ GET /pulls/:id/runs] (blue chips)           │
│    [◷ job:repo-intel-index] (amber chips)                         │
│ › <> rateLimit()                                     2 callers   │
│ Other affected endpoints: [⊕ GET /health]   (only if non-empty)  │
└───────────────────────────────────────────────────────────────────┘
```
**Collapsed** (all groups closed; the first group starts open)
```
┌ ⚡ BLAST RADIUS ───────────────────────────────────────────────┐
│ <> 2 symbols   ↳ 14 callers   ⊕ 3 endpoints   ◷ 1 cron           │
│ › <> getContext()                                   12 callers   │
│ › <> rateLimit()                                     2 callers   │
└───────────────────────────────────────────────────────────────────┘
```
**No callers** (`noDownstream`)
```
┌ ⚡ BLAST RADIUS ───────────────────────────────────────────────┐
│ <> 1 symbols   ↳ 0 callers   ⊕ 0 endpoints   ◷ 0 cron            │
│   1 changed symbol(s), no downstream callers found.             │
└───────────────────────────────────────────────────────────────────┘
```
**Degraded with reason and Resync** (data shown below the marker when present, e.g. `index_partial`)
```
┌ ⚡ BLAST RADIUS ───────────────────── [⚠ Limited data] ───────┐
│ ⚠ Index is partial — some callers may be missing.  [↻ Resync]   │
│ <> 2 symbols   ↳ 3 callers   ⊕ 0 endpoints   ◷ 0 cron            │
│ › <> getContext()                                    3 callers   │
└───────────────────────────────────────────────────────────────────┘
 Resync clicked → button shows "Resyncing…", disabled; on success blast + index-state refetch.
 flag_off: marker text "Repo intelligence is turned off (REPO_INTEL_ENABLED=false)"; no Resync button.
```
**Loading / error**: a skeleton row, or an inline `ErrorState` with Retry (the card never breaks the Overview).

| Method | Route | Who calls it | What it does, in plain words | Errors |
|---|---|---|---|---|
| GET | `/pulls/:id/blast` (new) | Overview card (`useBlastRadius`), MCP `get_blast_radius` | Looks up the PR's changed files, reads the prebuilt index once and returns the changed symbols with, per symbol, its callers (`file:line`) and the endpoints and crons they register. Also returns totals, a one-line summary, whether the data is degraded and why, and the SHA the index was built at. Never calls an LLM. | 422 when `:id` isn't a uuid (`IdParams`); 404 "Pull request not found" for an unknown PR or one outside the workspace; degraded is **200** with `degraded: true` |
| GET | `/repos/:id/index-state` (existing) | demo curl; repo context badge | Current index status and SHA | 404 unknown repo |
| POST | `/repos/:id/resync` (existing) | Resync button in the degraded marker | Queues a fetch plus incremental reindex and answers 202 straight away | 404 unknown repo |

## Constraints
- The route is a thin driving adapter: `schema: { params: IdParams, response: { 200: BlastRadiusResponse } }`, `getContext`, one service call. Template: `smart-diff/routes.ts:11-22`. Source: skill `onion-architecture` §3, `server/eslint.config.mjs:44`.
- The service gets `BlastDeps` from the container and never sees `Container`, `fastify` or drizzle. Source: `server/INSIGHTS.md` 2026-11-24, `eslint.config.mjs:55`.
- Pure mapping goes in `helpers.ts` (domain ring: no I/O, no `Date.now()`; timing is measured in the service through an injected `now`). Source: skill `onion-architecture` §2.1, `eslint.config.mjs:67`.
- The blast module imports only **types** from `../repo-intel/types.js` and the constant `MAX_CALLERS_PER_SYMBOL` from `../repo-intel/constants.js`, never `repo-intel/repository.js`. Source: onion §5 (module boundary).
- The response schema is enforced at runtime, so `reason` must be one of the five literals or `null`. Source: `server/INSIGHTS.md` 2026-11-24.
- `getBlastRadius` is called exactly once per request. Source: the brief, `repo-intel/README.md:6`.
- ESM relative imports carry `.js`. Source: `AGENTS.md` Conventions.
- Limits aren't hardcoded in client or MCP: the server applies `MAX_CALLERS_PER_SYMBOL` (`repo-intel/constants.ts:30`). The MCP clamp is its own response-size budget in `mcp-server/src/constants.ts` (`LIMITS`), not a copy of 20.
- The client reads data only through `useBlastRadius` and the existing `useResyncRepoIntel`. Keys come from `keys.ts`, no inline keys and no fetch in components. Source: skill `frontend-architecture` §7, `client/AGENTS.md`.
- The card is route-private, so it goes in `OverviewTab/_components/BlastRadiusCard/` next to `IntentCard` (one user → colocate). Source: `frontend-architecture` §1.
- Counting, sorting and labels live in `helpers.ts` with tests; the JSX only wires. Source: `frontend-architecture` §6.
- Every string comes from `messages/en/blast.json`, including chip prefixes and aria labels. Source: `client/AGENTS.md`.
- `href` is built only with `githubBlobUrl` (it encodes path segments, `github-urls.ts:8`). Links open with `target="_blank" rel="noreferrer noopener"`. When `repoFullName` is null, show plain mono text instead. Source: skill `security` (untrusted repo paths in URLs).
- MCP rules (source: `mcp-server/AGENTS.md`, MCP plan §Tool contracts):
  - the `outputSchema` is one top-level object;
  - every error is `isError: true` with a next step;
  - the handler never throws (`runTool`);
  - no `console.log`;
  - `readOnlyHint: true, openWorldHint: false`;
  - the description is ≤ 1,500 chars and includes an example;
  - `INSTRUCTIONS` stays ≤ 600 chars.
- Migrations: none. Source: the brief, `AGENTS.md`.

## Skills for implementer
Planner loaded `onion-architecture` and `frontend-architecture` (preloaded). The other rows come from the routing table in `.claude/agents/implementer.md:97-112`. **The implementer must invoke each applicable skill itself**: the planner ran out of turn budget before invoking them.

| Skill | Applies? | Files it governs | Key rules / reason |
|---|---|---|---|
| onion-architecture | yes | `server/src/modules/blast/**`, `container.ts`, `modules/index.ts`, server tests | rings per §1. Narrow `BlastDeps`. `ContainerOverrides.blastService` for route tests (`references/testing.md`). Helpers stay pure. |
| fastify-best-practices | yes | `blast/routes.ts` | Zod type provider, `IdParams`, response schema, no try/catch error bodies (throw `NotFoundError`) |
| zod | yes | `blast/schemas.ts`, `client/src/lib/hooks/blast.ts`, `mcp-server/src/api/schemas.ts`, tool `outputSchema` | `.extend` on the contract; parse once at the edge; MCP wire schemas lenient (`.passthrough()`) |
| typescript-expert | yes | every changed `.ts`/`.tsx` | no `any`; `satisfies` for constants; structural types |
| frontend-architecture | yes | `client/src/**` (non-vendor) | colocate the card under OverviewTab; split into a folder; hooks per domain; explicit named exports, no `export *` |
| react-best-practices | yes | `BlastRadiusCard/**.tsx`, `hooks/blast.ts` | collapsed state is local UI state; derived values computed, not stored; stable keys (`file:line:symbol`) |
| next-best-practices | yes (light) | `client/src/app/**` | `"use client"` on the card leaf only (it uses hooks); no new route |
| react-testing-library | yes (test-writer) | `client/**/*.test.tsx` | `fireEvent`, not userEvent (client INSIGHTS 2026-11-27); pass `blast` messages; mock `fetch` |
| security | yes | link building, MCP output of repo paths | `githubBlobUrl` encoding, `rel="noreferrer noopener"`; render paths and endpoint strings as text (no `innerHTML`) |
| drizzle-orm-patterns | only if Q1 = yes and a query changes | `repo-intel/repository.ts` | plan avoids repository changes; Q1's fix is in `blast.ts` (no SQL) |
| postgresql-table-design | no | — | no schema change |
| mermaid-diagram | no | — | plan has no diagram; the module README may add one only if the user asks |
| engineering-insights | yes, implementer at the end | `server/`, `client/`, `mcp-server/` `INSIGHTS.md` | candidates: global caller cap, persistent-path self-reference, single-line endpoint regex |
| pr-self-review | never invoke | — | user-only |

## Steps
Owner of every step below is **implementer** unless stated otherwise.

1. **Server domain: constants, types, helpers** (P1)
   - Files: `server/src/modules/blast/{constants,types,helpers}.ts`.
   - Change: `BLAST_DEGRADED_REASONS` as a `const` tuple; `groupBlast(input)` per D5; `resolveDegradation(blast, state, enabled)` per D3; `buildSummary(stats, changedCount)`. Self-exclusion guard inside `groupBlast`.
   - Acceptance: pure, no imports from fastify, drizzle or db; typechecks.
   - Verify: `cd server && pnpm typecheck && pnpm lint`.
2. **(Q1-gated) Per-symbol cap in the facade** (P2 correctness)
   - Files: `server/src/modules/repo-intel/blast.ts:183-197`.
   - Change: after the rank sort, keep at most `MAX_CALLERS_PER_SYMBOL` callers **per `viaSymbol`**, instead of `slice(0, N)` overall.
   - Acceptance: existing repo-intel tests pass.
   - Verify: `cd server && pnpm exec vitest run test/repo-intel-facade-degraded.test.ts test/repo-intel-rank-map.test.ts` · `pnpm typecheck`.
3. **Response schema**
   - Files: `blast/schemas.ts`.
   - Change: `BlastRadiusResponse = BlastRadius.extend({...})` per D1. Export the type.
   - Verify: `pnpm typecheck`.
4. **Deps and service** (P1, P2 log)
   - Files: `blast/deps.ts`, `blast/service.ts`.
   - `BlastDeps`:
     - `pullRepoId(ws, prId): Promise<string | undefined>`
     - `pullFiles(ws, prId): Promise<{ path: string }[]>` (throws NotFound)
     - `blastRadius(repoId, files)`
     - `indexState(repoId)`
     - `repoIntelEnabled: boolean`
     - `now(): number`
     - `log: { info(obj, msg) }`
   - `get()`:
     1. `pullRepoId` (undefined → `NotFoundError('Pull request not found')`)
     2. `pullFiles`
     3. one `blastRadius` call
     4. `indexState`
     5. helpers
     6. log per D6
     7. return the response
   - Acceptance: no Container, fastify or drizzle imports (lint).
   - Verify: `pnpm typecheck && pnpm lint`.
5. **Route, registration, container**
   - Files:
     - `blast/routes.ts` (`GET /pulls/:id/blast`, header comment like `smart-diff/routes.ts:7-10`);
     - `modules/index.ts` (one import + one entry `blast`);
     - `platform/container.ts`: the `blastService` getter, with `overrides.blastService` checked first like `smartDiffService` at :214-220. Wiring:
       - `pullRepoId: async (ws,id) => (await this.reviewRepo.getPull(ws,id))?.repoId`
       - `pullFiles: async (ws,id) => (await this.pullsService.detail(ws,id)).files`
       - `blastRadius: (r,f) => this.repoIntel.getBlastRadius(r,f)`
       - `indexState: (r) => this.repoIntel.getIndexState(r)`
       - `repoIntelEnabled: this.config.repoIntelEnabled`
       - `now: () => Date.now()`
       - `log` adapted like the intent service at :207-210
   - Add `blastService?: BlastService` to `ContainerOverrides`.
   - Acceptance: `curl http://127.0.0.1:3001/pulls/<uuid>/blast` returns 200 JSON; an unknown uuid returns 404.
   - Verify: `cd server && pnpm exec vitest run test/smart-diff-routes.test.ts` (regression) · `pnpm typecheck && pnpm lint`.
6. **Module doc**
   - Files: `server/src/modules/blast/README.md`.
   - Content: the route, the data sources (D2, D4), the degraded mapping table (D3) and the log line (D6).
7. **Client hook and keys** (P1)
   - Files: `keys.ts` (`blastKeys = { all: ["blast"], forPr: (prId) => ["blast", prId] }`), `hooks/blast.ts` (`useBlastRadius(prId)`, `BlastView` type per D1), `hooks/index.ts` (named exports), `hooks/repo-intel.ts:46-48` (also `invalidateQueries({ queryKey: blastKeys.all })`).
   - Verify: `cd client && pnpm exec vitest run src/lib/hooks/keys.test.ts` · `pnpm typecheck`.
8. **i18n keys**
   - Files: `client/messages/en/blast.json`. Keep the existing keys and add:
     - `title` ("Blast radius")
     - `otherEndpoints`
     - `degraded.title` ("Limited data")
     - `degraded.reason.{flag_off,index_failed,index_partial,repo_too_large,no_data}`
     - `degraded.resync`, `degraded.resyncing`
     - `loadError`, `retry`
     - `toggle.expand`, `toggle.collapse` (aria)
     - `callerLinkTitle` ("Open {file}:{line} at the indexed commit")
   - `stat.*` labels stay as they are (`"cron/jobs"`). `callerCount` is reused.
9. **Card component** (P1 + P3 cheap)
   - Files: `OverviewTab/_components/BlastRadiusCard/{BlastRadiusCard.tsx,index.ts,helpers.ts,constants.ts,styles.ts,_components/SymbolGroup/*}`.
   - `helpers.ts`: `linkSha(view, headSha)` (D4), `reasonKey(reason)`, `canResync(reason)` (false for `flag_off`), `initialOpen(downstream)` (first open).
   - Render:
     - the stat row from `view.stats` (no counting in JSX);
     - collapsible `SymbolGroup`s (`button` with `aria-expanded`);
     - caller rows `↳ file:line` via `githubBlobUrl(repoFullName, sha, file, line)`;
     - endpoint `Chip`s in blue and cron `Chip`s in amber, in separate rows;
     - `other_endpoints` row;
     - the empty state `noDownstream` with `{count: changed_symbols.length}`;
     - the degraded marker (`data-testid="blast-degraded"`, `data-reason`) with Resync via `useResyncRepoIntel(repoId)`.
   - Test ids: `blast-card`, `blast-stats`, `blast-symbol`, `blast-caller`, `blast-endpoint`, `blast-cron`, `blast-empty`.
   - Verify: `cd client && pnpm typecheck && pnpm lint`.
10. **Wire into the Overview**
    - Files:
      - `OverviewTab.tsx`: add the props `repoId: string; repoFullName: string | null` and render `<BlastRadiusCard prId={pr.id} headSha={pr.head_sha} repoId={repoId} repoFullName={repoFullName} />` inside the `briefRow` after `IntentCard`. Update the comment at :62.
      - `PrDetailView.tsx:92`: pass `repoId` and `repoFullName`.
      - Existing `OverviewTab.test.tsx`: **intended update**. `renderOverview` passes the new props and adds `blast` to the messages (line 23), because the card now renders inside the Overview.
    - Verify: `cd client && pnpm exec vitest run "src/app/repos/[repoId]/pulls/[number]/_components/OverviewTab"` · `pnpm typecheck`.
11. **MCP adapter and domain**
    - Files:
      - `api/schemas.ts`: `BlastWire`, citing `server/src/modules/blast/schemas.ts` and `server/src/vendor/shared/contracts/brief.ts:87`, lenient;
      - `api/client.ts`: `getBlast(prId)` → `GET /pulls/${seg(prId)}/blast`;
      - `app/ports.ts`: `ApiPort.getBlast`;
      - `domain/types.ts`: `BlastRecord`;
      - `constants.ts`: `LIMITS.blastSymbolsMax` (e.g. 10) and `LIMITS.blastCallersPerSymbolMax` (e.g. 10), response-size budgets with a comment;
      - `domain/format.ts`: `buildBlastResult(record, ctx)`, which keeps the server order, clamps symbols and callers, keeps the stats from the server (the totals the UI shows), sets `truncated` and a `hint`.
    - Verify: `cd mcp-server && pnpm typecheck && pnpm lint`.
12. **MCP use-case, tool, errors**
    - `use-cases.ts`: `getBlastRadius(deps, args, signal)` = `resolvePr`, then `api.getBlast(pull.id)`, then `buildBlastResult`. An unknown PR reuses `messages.prNotFound` through `resolvePr`.
    - `errors.ts`: remove `blastNotImplemented`.
    - `tools/get-blast-radius.ts`:
      - title `Get pull request blast radius`;
      - description (≤ 700 chars): *"Impact map of a pull request from DevDigest's prebuilt code index (free, read-only, no LLM): the symbols the PR changes, their callers as file:line, and the HTTP endpoints and cron jobs those callers register. Call it before reviewing or merging a PR to see what else could break, or after get_findings to judge how far a finding reaches. If degraded is true the index is missing or partial; the reason says why — resync the repo in the web UI. Example: repo="acme/payments-api", pr=482."*;
      - `inputSchema: { repo, pr }` (unchanged);
      - `outputSchema` per Output below;
      - annotations unchanged;
      - callback `(args, extra) => runTool('get_blast_radius', () => getBlastRadius(deps, args, extra.signal))`.
    - Output (one object):
      ```
      { repo, pr, degraded: boolean, reason: string|null, indexed_sha: string|null, summary,
        stats: {symbols, callers, endpoints, crons},
        symbols: [{ name, file, kind, callers_total, callers: ["path:line (callerName)"],
                    endpoints: string[], crons: string[] }],
        other_endpoints: string[], truncated: boolean, hint?: string }
      ```
      Callers are compacted to strings to fit the size budget. `hint` on degraded: *"Index is <reason>; resync the repo in the web UI (Repo → Context) or run POST /repos/:id/resync, then retry."*
    - **Intended existing-test updates (implementer):**
      - `test/server.test.ts:67-71`: new title;
      - `:83-91`: all 5 tools have an `outputSchema`;
      - `:172-178`: replaced by a success call against the fake API that parses `structuredContent`;
      - `test/use-cases.test.ts:304-309`: stub assertion removed;
      - `test/errors.test.ts:93-95`: `blastNotImplemented` case removed.
    - Docs: update `mcp-server/README.md` (tools reference) and add a superseding note under §5 of `docs/plans/2026-11-30-devdigest-mcp-server.md`.
    - Verify: `cd mcp-server && pnpm test && pnpm typecheck && pnpm lint`.
13. **Final runs**: `pnpm test`, `pnpm typecheck` and `pnpm lint` in `server/`, `client/` and `mcp-server/`.
14. **Insights**: run `engineering-insights` at the end (implementer) for server, client and mcp-server.
15. **Pipeline and PR record** (main session, after the agents)
    - Order: implementer → **test-writer** (Tests table) → **architecture-reviewer** ∥ **plan-verifier**.
    - Write the PR description with a "Who did what" section: planner (this plan), implementer (Steps 1-14 and its report), test-writer (new test files), architecture-reviewer and plan-verifier (findings and the fixes applied).
    - Then the user runs `/pr-self-review` before `gh pr create`.

## Tests
| Owner | Path | What it pins |
|---|---|---|
| implementer | `server/test/smart-diff-routes.test.ts`, `server/test/repo-intel-*.test.ts` (existing) | regression after the container and facade edits |
| implementer | `client/.../OverviewTab/OverviewTab.test.tsx` (existing) | **update**: new props plus `blast` messages (intended, Step 10) |
| implementer | `mcp-server/test/{server,use-cases,errors}.test.ts` (existing) | **update** the stub assertions listed in Step 12 (intended: the stub becomes a real tool) |
| test-writer | `server/test/blast-helpers.test.ts` (new) | flat→grouped mapping; endpoints and crons attributed per group from `factsByFile`; `other_endpoints`; **self-exclusion** of the declaring file; sort by max rank; stats and summary text; `resolveDegradation` across all 6 branches (flag_off, failed, degradedReason passthrough incl. `repo_too_large`, blast degraded→no_data, partial→index_partial with data kept, clean) |
| test-writer | `server/test/blast-routes.test.ts` (new) | hermetic `buildApp` with `overrides: { auth: fakeAuth, blastService: new BlastService(fakeDeps) }`; 200 body `BlastRadius.parse` succeeds **and** `BlastRadiusResponse.parse` succeeds; degraded passthrough (`degraded:true, reason:'index_partial'`); `getBlastRadius` called exactly once; 404 unknown PR; 422 non-uuid; the log `info` called with `source:'persistent-index'` |
| test-writer | `server/test/repo-intel-blast-cap.test.ts` (new, only if Q1 = yes) | per-symbol cap: 25 callers of A + 3 of B → 20 A + 3 B |
| test-writer | `client/src/lib/hooks/keys.test.ts` (existing, add a case) | `blastKeys.forPr` value stable |
| test-writer | `client/.../BlastRadiusCard/helpers.test.ts` (new) | `linkSha` (indexed_sha → head fallback), `reasonKey`, `canResync` |
| test-writer | `client/.../BlastRadiusCard/BlastRadiusCard.test.tsx` (new) | normal render (stats, caller link `href` = `githubBlobUrl(...)` at the indexed SHA, blue/amber chips separate); collapse toggle; `noDownstream` empty state; degraded marker with reason text and Resync POST to `/repos/:id/resync`; `flag_off` hides Resync; null `repoFullName` → plain text, no link |
| test-writer | `mcp-server/test/format.test.ts` (add cases) | `buildBlastResult` clamps symbols and callers, `truncated` plus `hint`, size budget: 50 symbols × 20 callers of long paths ≤ 8,000 chars structured |
| test-writer | `mcp-server/test/use-cases.test.ts` (add) | resolves the PR like get_findings and calls `getBlast(pull.id)` once; unknown PR → `prNotFound` text; degraded → hint names resync |
| test-writer | `mcp-server/test/api-client.test.ts` (add) | `GET /pulls/:id/blast` path; invalid body → `invalid_response` |
| test-writer | `mcp-server/test/server.test.ts` (add) | `callTool get_blast_radius` → `structuredContent` parses with its `outputSchema`; text = `JSON.stringify(structuredContent)` |

Final run per touched package: `pnpm test` · `pnpm typecheck` · `pnpm lint`.

## Acceptance criteria
| Level | Criterion | Proven by |
|---|---|---|
| P1 | Module `blast` registered; `GET /pulls/:id/blast` returns contract-shaped data from one `getBlastRadius` call | blast-routes test |
| P1 | flat→grouped mapping correct | blast-helpers test |
| P1 | Overview card with stats, callers as `file:line` links, endpoint and cron chips, empty state | BlastRadiusCard test, demo |
| P1 | MCP `get_blast_radius` returns the same map (same stats, same order) | use-cases and server tests, demo |
| P2 | Response validates against `BlastRadius` | blast-routes test |
| P2 | Declaring file never in its own callers | blast-helpers test |
| P2 | Degraded flag and reason reach the UI and MCP | route, card and use-case tests |
| P2 | Log proves an index read | D6 line in the server terminal (demo) |
| P3 | Collapsible tree; crons separate from endpoints; rank-sorted symbols; Resync next to the marker; all labels from `blast.json` | card test; `pnpm lint` and review |

## OPTIONAL phase (droppable, needs separate approval)
- **O1. Tree/Graph toggle with a simple graph** (~0.5–1 day).
  - A segmented toggle using the `view.tree`/`view.graph` keys. It mirrors `DiffTab/_components/OrderToggle`; promoting that would be a cross-route import, so copy its pattern, don't import it.
  - A hand-rolled SVG with 3 columns (symbol → caller name → endpoint), cubic edges, a legend and `graph.empty`/`graph.ariaLabel`.
  - Pure layout in `helpers.ts` (node positions) with unit tests; no new dependency. Apply the `dataviz` guidance for colours and legend.
  - Risk: wide graphs at the 20-caller cap; clamp the visible nodes.
- **O2. "Prior PRs touching these files"** (~1.5–2 days).
  - Needs a new `GitHubClient` port method in `@devdigest/shared/adapters.ts`, which is do-not-touch, so it needs coordination. Alternatively, a module-local `ports.ts` in `blast/` implemented by a new method on the octokit adapter.
  - Data: list commits per changed file (`repos.listCommits({ path })`), then PRs for each commit (`listPullRequestsAssociatedWithCommit`), all through `octokit.paginate` (server INSIGHTS 2026-11-29). Rate-limit heavy: cap files (e.g. 10) and cache per head SHA in memory.
  - Mapped to the `PrHistory` contract (`brief.ts:113-126`); a new `GET /pulls/:id/history`; an MCP field is optional.
  - `notes` has no source without an LLM, so it is the PR title or empty.
  - Recommendation: defer.

## Demo video script
1. **Candidate (verified by grep):** `getContext` in `server/src/modules/_shared/context.ts:14`.
   - It's called from 12 `routes.ts` files (54 call sites): agents 11, reviews 10, skills 10, pulls 5, repos 4, settings 4, conventions 3, intent 2, repo-intel 2, polling 1, smart-diff 1, workspace 1.
   - Those files register single-line routes that `extractEndpoints` detects, e.g. `agents/routes.ts:73` `app.get('/agents', …)` and `reviews/routes.ts:97` `app.get('/pulls/:id/runs/active', …)`.
   - Callers are deduped per enclosing symbol (`blast.ts:172`), so expect about 12 callers (one per routes plugin function) and many endpoints.
   - Rejected: `server/src/modules/reviews/helpers.ts` (importers are `findings.ts`, `run-executor.ts` and `service.ts`; no routes.ts, so 0 endpoints); `client/src/components/diff-viewer/helpers.ts` (client code, no Fastify routes).
   - Smaller alternative if 12 callers is too many to read on screen: none found that a routes.ts calls directly (only `schemas.js`/`constants.js` imports, `conventions/routes.ts:5`, `skills/routes.ts:8`).
2. On a branch of this repo (it must be a repo connected in DevDigest), make a harmless change to `getContext` (e.g. a JSDoc line) and open a PR on GitHub.
3. `curl -s http://127.0.0.1:3001/repos/<repoId>/index-state` → `status: "full"`, `lastIndexedSha`. If it isn't full: `curl -X POST …/resync` and poll.
4. Open the PR → Overview → Blast radius card. Show the stats, expand `getContext()`, click a caller link (it opens GitHub at the indexed SHA and line), point out the endpoint chips. Show the server terminal line `blast: read prebuilt index … source: "persistent-index"`.
5. Degraded scenario: restart the API with `REPO_INTEL_ENABLED=false` → the card shows `flag_off` with no Resync. Or, on a freshly added repo before indexing finishes → `no_data` with Resync. Click Resync → 202 → the card refetches.
6. In Claude Code: "what does PR #N in owner/dev-digest affect?" → `get_blast_radius` → the same stats and the same symbol order as the card.

## Risks & open questions
- **Q1 (needs a decision).** Change `repo-intel/blast.ts:197` to a per-symbol cap (Step 2)?
  - It's starter infra, but the current global slice contradicts `constants.ts:29`, and grouped output can silently lose whole symbols.
  - Recommended: yes.
  - If no: drop Step 2; groups may be missing, and the card shows facade totals only.
- **Q2.** Is `index_partial` treated as degraded with data shown (D3)? Recommended: yes, as a soft marker.
- **Q3.** Line-anchor SHA = `indexed_sha` (D4) instead of head or base. Confirm.
- **Q4.** No e2e flow: seeded DB repos have no clone or index. Accept, or add a seeded `repo_index_state`, `references` and `file_facts` fixture later?
- **Risk.** `pr_files` vs git diff (server INSIGHTS 2026-11-29): a PR over GitHub's file list cap or with a stale `pr_files` may miss changed symbols. Acceptable for a read path.
- **Risk.** The index reflects the default-branch clone at `lastIndexedSha`. Symbols added by the PR (not yet on the default branch) have no callers. Old callers of a renamed symbol are still shown (that is the point).
- **Risk.** `extractEndpoints` only sees single-line `app.get('…'` (`extract.ts:185`). Multi-line registrations (e.g. `smart-diff/routes.ts:15-17`) show 0 endpoints. Follow-up in the indexer, out of scope.
- **Risk.** `viaSymbol` is name-only. Two changed files that declare the same name merge into one group, and the self-exclusion guard uses name+file. Documented in the README.
- **Risk.** `repo_too_large` is never produced today (verified: no emitter). It's kept for passthrough only.
- **Unverified (inference).** That intra-file references are stored with `decl_file` = the same file (the reason the self-exclusion guard matters). The guard is harmless either way.
- **Unverified.** The planner didn't invoke the fastify, zod, react, next, RTL, security and typescript skills (turn budget). The implementer must load them per the table.
