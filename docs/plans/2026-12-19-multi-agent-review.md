# Development Plan: Multi-Agent Review (SPEC-05)

Status: done
Plan audit: ready for approval · 2026-12-19 · re-plans 0/2 (1 plan gap — ambiguous findings.ts:49 citation — fixed in place by the main session)
Step 0 gate: confirmed by the user on 2026-12-19 (implementer may edit the six vendor/shared contract files, server/client pairs byte-identical).

Suggested file: `docs/plans/2026-12-19-multi-agent-review.md`
Spec: `specs/SPEC-05-multi-agent-review.md` (approved, e758f22)
Execution mode: multi-agent — chosen by the user in review (lanes L1 server, L2 client foundation, L3 client screens)

## Goal
A reviewer picks any subset of enabled agents for one PR, from PR Detail or from a new Multi-Agent Review page, and sees a time and cost estimate before launching. The agents run in parallel as one multi-run, whose id is `agent_runs.batch_id`. The results page has a Columns view and a Tabs view, live status, the existing Run Trace drawer, and a "Where agents disagree" block that groups findings by code location.

## Context read
- `AGENTS.md`, `server/AGENTS.md`, `client/AGENTS.md`:
  - packages are separate; modules are registered statically in `server/src/modules/index.ts`;
  - ESM relative imports keep `.js`;
  - client data goes only through `src/lib/hooks/*` over `src/lib/api.ts`;
  - UI strings go through next-intl `messages/en/<ns>.json`, which are auto-loaded per file (`client/src/i18n/request.ts:16-25`);
  - `vendor/shared` is do-not-touch unless coordinated (here a user gate, step 0).
- `server/INSIGHTS.md`, top 3 points:
  1. Round cost: `batch_id` plus `latestRoundUsage` via `usageForPulls`; reuse `runCost`/`totalUsage` and don't re-derive. "No data" is null, never 0 (`:16`).
  2. `schema.response` is enforced at runtime, so a value outside an enum gives a 500 (`:19`). A failed Zod body schema always gives 422, so a 400 needs a loose body plus `AppError` (`:50`).
  3. A new service with a route test seam needs three edits in the composition root: `ContainerOverrides.<svc>`, a cache field, and a getter that returns the override first (`:37`).
- `client/INSIGHTS.md`, top 3 points:
  1. Import runtime Zod values from `@devdigest/shared/contracts/<name>`, never from the barrel (`:56`).
  2. Two keys cache the same entity, so invalidate both (`:25`). `useFindingAction` invalidates `reviews` and the `pulls` lists (`:21`).
  3. Test traps: use a plain `QueryClient` with `retry:false` for error states, and pass `now` to `NextIntlClientProvider` (`:44`). Use `meta.silentError` for inline mutation errors (`:37`).
- `server/docs/architecture.md`, `client/docs/architecture.md`: the doc-writer updates them for the parallel executor and the new page.
- `client/README.md:26`: a mermaid route map; the main session adds the new route.
- No conflicting spec in `specs/README.md`, `server/specs/README.md` or `client/specs/README.md`. They hold only SPEC-05 pointer rows.

## Review outcomes
| Id | Outcome | Effect on the plan |
|----|---------|--------------------|
| SI1 | waived; plan default used | Per-run cost = `runCost(stored ?? tokens×price)` (`server/src/modules/reviews/cost.ts:22`). `avg_cost_usd` = average over the last-5 qualifying runs that have a known cost, else null. `sample_size` counts every qualifying run (0–5). Step 4, `multi-agent-helpers.test.ts`. |
| SI2 | waived; plan default used | `total_duration_ms` and the meta-line X stay null ("—") until no column is `running`. Y = sum of the known column costs. Steps 4 and 10. |
| Q1 | a: legacy bodies do NOT create a multi-run | `{agentId}` and `{all}` keep a random `batch_id` and the same response (`reviews/service.ts:125`). Only `agentIds` writes `multi_agent_runs`. Step 2. |
| Q2 | a: loose body, service returns 400 | The route body is `RunRequest.extend({ agentIds: z.unknown().optional() })`, route-local (precedent `project-context/routes.ts:38`). A pure `parseRunTargets` checks `agentIds` and the service throws `AppError('invalid_run_request', …, 400)`. Step 2. |
| Q3 | a: sort by agent name, case-insensitive; deleted agents last | Server: column order in `sortColumns` (step 4). Client: picker and Configure run use `sortAgentsByName` (`client/src/lib/agent-order.ts`, new, step 7). |
| Q4 | proposed set | `GET /agents/estimates`, `GET /multi-agent-runs/:id`, preselect with `/repos/:repoId/multi-agent?pr=<number>`. |
| Q5 | a: per-run SSE plus a 4 s poll | `useRunEvents` gets `onRunEnd(runId)`. `useMultiRun` uses `refetchInterval: 4000` while any column is `running` (pattern `client/src/lib/hooks/reviews.ts:39-47`). Steps 6 and 10. |
| Q6 | b: response schema, severity and category typed `z.string()` | `MultiRunFinding = FindingRecord.extend({ severity: z.string(), category: z.string(), run_id, agent_id })`. Steps 1 and 5. |
| Q7 | b: 8 s for toasts with a link | `lib/toast.tsx` gets an optional action `{ href, label }`, and toasts that carry one stay 8 s instead of 4 s. Step 6. |
| IMP1 | accepted | De-duplicate, then one workspace-scoped `inArray` agent lookup (404 on a count mismatch), then one transaction for `multi_agent_runs` plus all `agent_runs` (`createMultiRun`). Step 2. |
| IMP2 | accepted | New module `server/src/modules/multi-agent/`, holding the two reads and the pure grouping. The launch stays in `reviews`. Steps 4 and 5. |
| IMP3 | accepted | Column findings use the `FindingRecord` shape, so `FindingCard`, `EvalCaseModal` and the drawer reuse them. The unused `MultiAgentRun`/`AgentColumn`/`Conflict` are replaced. Step 1. |
| IMP4 | accepted | `useRunEvents(runIds, { toastErrors?: boolean; onRunEnd?: (runId) => void })`; the default keeps PR Detail unchanged. The drawer gets a `toastErrors` prop. Step 6. |
| IMP5 | accepted | The `for` loop body (`run-executor.ts:129-156`) becomes `runJob`, run with `Promise.allSettled`. `RunLogger` is unchanged. Step 3. |
| IMP6 | accepted | Toast action link (see Q7). Step 6. |
| IMP7 | accepted | Move `RunTraceDrawer` (with `_components` and tests) to `client/src/components/run-trace-drawer/`; no copy is kept. Step 6. |

## Scope
| Path | New / modify | Why |
|------|--------------|-----|
| `server/src/vendor/shared/contracts/platform.ts` | modify | `RunRequest.agentIds` (step 1) |
| `server/src/vendor/shared/contracts/review-api.ts` | modify | `ReviewRunResponse.multi_agent_run_id` optional (step 1) |
| `server/src/vendor/shared/contracts/observability.ts` | modify | Replace the multi-agent contracts with `AgentEstimate`, `MultiRunFinding`, `MultiRunColumn`, `MultiRunVerdict`, `MultiRunGroup`, `MultiAgentRun` (step 1) |
| `client/src/vendor/shared/contracts/platform.ts` | modify | Byte-identical copy (step 6) |
| `client/src/vendor/shared/contracts/review-api.ts` | modify | Byte-identical copy (step 6) |
| `client/src/vendor/shared/contracts/observability.ts` | modify | Byte-identical copy (step 6) |
| `server/src/modules/reviews/helpers.ts` | modify | Pure `parseRunTargets(body)` (step 2) |
| `server/src/modules/reviews/routes.ts` | modify | Loose body; pass `multi_agent_run_id` (step 2) |
| `server/src/modules/reviews/service.ts` | modify | `resolveTargets` takes `agentIds`; `runReview` creates the multi-run (step 2) |
| `server/src/modules/reviews/repository.ts` | modify | `createMultiRun` delegate (step 2) |
| `server/src/modules/reviews/repository/run.repo.ts` | modify | `createMultiRun` transaction (step 2) |
| `server/src/modules/agents/repository.ts` | modify | `listByIds(workspaceId, ids)`, one `inArray` query (step 2) |
| `server/src/modules/reviews/run-executor.ts` | modify | Parallel `runJob` via `Promise.allSettled` (step 3) |
| `server/src/modules/multi-agent/grouping.ts` | new | Pure location grouping, verdicts, conflicts, ordering (step 4) |
| `server/src/modules/multi-agent/helpers.ts` | new | Pure estimate average, totals, column sort, row→DTO mapping (step 4) |
| `server/src/modules/multi-agent/repository.ts` | new | Estimate rows (last 5 per agent), multi-run row with PR number, batch runs with agent names, findings of those runs (step 5) |
| `server/src/modules/multi-agent/service.ts` | new | `MultiAgentService` with narrow deps (step 5) |
| `server/src/modules/multi-agent/routes.ts` | new | `GET /agents/estimates`, `GET /multi-agent-runs/:id` (step 5) |
| `server/src/platform/container.ts` | modify | `multiAgentService` getter, override field and cache (step 5) |
| `server/src/modules/index.ts` | modify | Register `multiAgent` (step 5) |
| `client/src/lib/toast.tsx` | modify | Action link, 8 s (step 6) |
| `client/src/lib/hooks/keys.ts` | modify | `multiAgentKeys` (step 6) |
| `client/src/lib/hooks/multi-agent.ts` | new | `useAgentEstimates`, `useMultiRun` (step 6) |
| `client/src/lib/hooks/reviews.ts` | modify | `useRunReview` `agentIds`; `useRunEvents` options; `useFindingAction` invalidates multi-runs (step 6) |
| `client/src/lib/hooks/index.ts` | modify | Export the new hooks (step 6) |
| `client/src/components/run-trace-drawer/**` | new (moved) | All files moved from `app/repos/[repoId]/pulls/[number]/_components/RunTraceDrawer/**`: `RunTraceDrawer.tsx` (+ `toastErrors` prop), `RunTraceDrawer.test.tsx`, `constants.ts`, `helpers.ts`, `index.ts`, `styles.ts`, `_components/{atoms.tsx, FindingsSection, PromptBlock, PromptModalBody, SpecsRead, ToolCallRow, TraceBody (incl. TraceBody.test.tsx), TraceSection}/*` (step 6) |
| `client/src/app/repos/[repoId]/pulls/[number]/_components/RunTraceDrawer/**` | delete (moved) | IMP7 (step 6) |
| `client/src/app/repos/[repoId]/pulls/[number]/_components/PrDetailView/PrDetailView.tsx` | modify | Import the drawer from `@/components/run-trace-drawer` (step 6) |
| `client/messages/en/multiAgent.json` | new | Page strings (step 6) |
| `client/messages/en/prReview.json` | modify | Picker and toast strings (step 6) |
| `client/src/lib/agent-order.ts` | new | `sortAgentsByName` (step 7) |
| `client/src/app/repos/[repoId]/pulls/[number]/_components/AgentPicker/{AgentPicker.tsx,index.ts,styles.ts}` | new | "Pick agents to run" control (step 7) |
| `client/src/app/repos/[repoId]/pulls/[number]/_components/RunReviewDropdown/**` (5 files incl. test) | delete | Replaced by AgentPicker (AC-1) (step 7) |
| `client/src/app/repos/[repoId]/pulls/[number]/_components/PrDetailHeader/PrDetailHeader.tsx` | modify | Picker plus the "Multi-agent review" link button (step 7) |
| `client/src/app/repos/[repoId]/multi-agent/page.tsx` | new | Route wrapper (step 8) |
| `client/src/app/repos/[repoId]/multi-agent/_components/MultiAgentView/{MultiAgentView.tsx,index.ts,useMultiAgentParams.ts}` | new | Switches between Configure run and results; `run`/`view`/`pr` params (step 8) |
| `client/src/app/repos/[repoId]/multi-agent/_components/ConfigureRun/{ConfigureRun.tsx,index.ts,helpers.ts,styles.ts}` | new | Configure run and estimate totals (step 8) |
| `client/src/app/repos/[repoId]/multi-agent/_components/MultiRunResults/{MultiRunResults.tsx,index.ts,helpers.ts,styles.ts}` | new | Header, meta line, view switch, end-of-run handling, drawer (step 9) |
| `client/src/app/repos/[repoId]/multi-agent/_components/ColumnsView/{ColumnsView.tsx,index.ts}` | new | Columns view (step 9) |
| `client/src/app/repos/[repoId]/multi-agent/_components/TabsView/{TabsView.tsx,index.ts}` | new | Tabs plus detail (step 9) |
| `client/src/app/repos/[repoId]/multi-agent/_components/DisagreementBlock/{DisagreementBlock.tsx,index.ts,helpers.ts}` | new | "Where agents disagree" (step 10) |
| `server/test/multi-agent-grouping.test.ts` | new | Tests |
| `server/test/multi-agent-helpers.test.ts` | new | Tests |
| `server/test/reviews-helpers.test.ts` | modify (new cases) | Tests for `parseRunTargets` |
| `server/test/multi-agent.it.test.ts` | new | Tests |
| `server/test/multi-agent-routes.test.ts` | new | Tests |
| `server/test/multi-agent-contract-identity.test.ts` | new | Tests |
| `server/test/reviews.it.test.ts`, `server/test/run-cost.test.ts`, `server/test/routes-smoke.test.ts` | existing | Regression runs |
| `client/src/lib/toast.test.tsx` | new | Tests |
| `client/src/lib/hooks/multi-agent.test.tsx` | new | Tests |
| `client/src/lib/hooks/useInvalidateAfterRun.test.tsx` | existing | Regression |
| `client/src/app/repos/[repoId]/pulls/[number]/_components/AgentPicker/AgentPicker.test.tsx` | new | Tests |
| `client/src/app/repos/[repoId]/pulls/[number]/_components/PrDetailHeader/PrDetailHeader.test.tsx` | new | Tests |
| `client/src/app/repos/[repoId]/multi-agent/_components/ConfigureRun/ConfigureRun.test.tsx` | new | Tests |
| `client/src/app/repos/[repoId]/multi-agent/_components/ConfigureRun/helpers.test.ts` | new | Tests |
| `client/src/app/repos/[repoId]/multi-agent/_components/MultiRunResults/MultiRunResults.test.tsx` | new | Tests |
| `client/src/app/repos/[repoId]/multi-agent/_components/DisagreementBlock/DisagreementBlock.test.tsx` | new | Tests |
| `e2e/specs/11-multi-agent-configure.flow.json` | new | e2e for AC-7, AC-8, AC-10 (main session) |
| `e2e/specs/README.md` | modify | Row for flow 11 (main session) |
| `client/README.md` | modify | Route map entry for `/repos/:repoId/multi-agent` (main session) |

## Out of scope
- Security review (`/security-review`) and `/pr-self-review`: user steps after the run.
- Spec non-goals:
  - Compose Review drawer, Learn, score circle, per-column cancel, multi-run history list;
  - a sidebar item (`client/src/vendor/ui/nav.ts` is untouched);
  - an agent cap or concurrency cap, a "queued" state;
  - semantic grouping, persisted groups;
  - any migration or schema change (`server/src/db/migrations/`, `server/src/db/schema/**` are untouched);
  - the dashboard PR-list run button.
- Packages left alone: `ci/`, `agent-runner/`, `mcp-server/` (no changes; it keeps sending `{agentId}`).
- Workspace checks on the existing `GET /runs/:id/events` and `/runs/:id/trace` (`reviews/routes.ts:54,124`). This is existing behaviour, not a new read.

## UI & API map

**PR Detail header (picker replaces RunReviewDropdown; AC-1 to AC-6)**
```
#482 Add rate limiting to public API  main <- feat/rl  +120 -14  open
                         [View on GitHub] [Multi-agent review] [Run review v]
                                                               +------------------------------+
                                                               | ! PR is merged (warning)     |  <- only merged/closed (AC-5)
                                                               | PICK AGENTS TO RUN  Select all|Clear
                                                               | [x] Architecture             |  <- enabled only, sorted by name
                                                               | [ ] Performance              |
                                                               | [x] Security                 |
                                                               | [ Run 2 agents        ]      |  <- disabled at 0 (AC-2)
                                                               | Configure agents...          |
                                                               +------------------------------+
 toast (8 s):  [i] 2 agents started · Open multi-agent view ->   (/repos/:repoId/multi-agent?run=<id>)  (AC-4)
```

**Configure run (`/repos/:repoId/multi-agent[?pr=482]`; AC-7 to AC-14)**
```
Multi-Agent Review > Configure run
Run a Multi-Agent Review
(1) Pull request   [ #482 · Add rate limiting...      v ]
    ! PR is closed — you can still run it                     <- AC-9
(2) Agents to run                                  Select all | Clear
    [x] Architecture                          6.2s · $0.012
    [x] Performance                              — · —          <- no history (AC-10)
    [ ] Security                              8.1s · $0.020
[ Run multi-agent review (2) ]   ≈ 6.2s · $0.012 · parallel fan-out · + unknown   <- AC-11/12
empty state when no PR: "Pick a pull request first" (run disabled; AC-8)
```

**Results: Columns (`?run=<id>&view=columns`; AC-28 to AC-31, AC-35)**
```
[Configure run]  Multi-Agent Review               [Columns|Tabs]
#482 Add rate limiting...        3 agents · parallel · 8.1s · $0.031     <- X "—" while running
+--------------------+--------------------+--------------------+
| Architecture  done | Performance  (o)run| Deleted agent fail |
| $0.012             | —                  | reason: timeout... |  <- truncated + tooltip
|--------------------|--------------------|--------------------|
| ! WARNING  Title.. |   (running...)     |                    |
|   src/a.ts:10      |                    |                    |
|--------------------|--------------------|--------------------|
| View trace  2 find.| View trace         | View trace         |
+--------------------+--------------------+--------------------+
```

**Results: Tabs plus detail (`view=tabs`; AC-32)**
```
[ Architecture ][ Performance (o) ][ Deleted agent ]
+-------------------------------------------------------------+
| Architecture · done · 6.2s · $0.012           [View trace]  |
+-------------------------------------------------------------+
v ! WARNING  Unbounded retry loop   src/a.ts:10-14   conf 0.82
   rationale (Markdown) · Suggested fix (Markdown)
   [Accept] [Dismiss] [Turn into eval case]      (no Learn)
```

**Where agents disagree (AC-39 to AC-44; shown with 2 or more runs)**
```
Where agents disagree                         Show only conflicts [ off ]
+-------------------------------------------------------------------+
| <> src/api/limit.ts:10-22                               CONFLICT  |
|   Architecture: WARNING x2 | Performance: did not flag | Sec: did not run |
+-------------------------------------------------------------------+
| <> src/db/q.ts:5-5                                                |
|   Architecture: SUGGESTION | Performance: pending    | Sec: did not run |
+-------------------------------------------------------------------+
empty: "No overlapping findings yet" (AC-44)
```

| Method | Route | What it does, in plain words | Who calls it |
|--------|-------|------------------------------|--------------|
| POST | `/pulls/:id/review` (changed) | Starts reviews on a PR. With `{agentIds:[...]}` it checks each agent belongs to your workspace, creates one multi-run and one run per agent, starts them all at once, and returns the run list plus `multi_agent_run_id`. `{agentId}` and `{all:true}` work exactly as before. | PR Detail picker; Configure run; mcp-server (`{agentId}`) |
| GET | `/agents/estimates` (new) | For every agent in your workspace: the average time and cost of its last 5 finished local runs. Empty fields mean "no history", never zero. | Configure run |
| GET | `/multi-agent-runs/:id` (new) | One multi-run: PR, launch time, totals, one column per agent (status, cost, findings), and the location groups with each agent's verdict, computed fresh every time. 404 if it isn't yours. | Results page (polls every 4 s while any agent is running, and refetches when a run's live stream ends) |
| GET | `/runs/:id/events`, `/runs/:id/trace` (unchanged) | The live log and the saved trace of one agent run. | Run Trace drawer, now also on the Multi-Agent page |
| POST | `/findings/:id/accept`, `/findings/:id/dismiss` (unchanged) | Accept or dismiss a finding. | Tabs detail (FindingCard) |

## Constraints
- Routes are thin: validate, `getContext`, one service call. No Drizzle or repository imports in routes, and no `try/catch` that builds error JSON. Throw `AppError` instead. — skill `onion-architecture` §3; `server/eslint.config.mjs:44`
- The new service takes narrow deps, never the Container. It is built once in `platform/container.ts`, with a `ContainerOverrides.multiAgentService` seam. — `server/INSIGHTS.md:17,37`; `container.ts:77,303-305` (blastService pattern)
- Only repositories import `drizzle-orm` or `db/schema`. Every query filters on `workspace_id`. The multi-run read filters `multi_agent_runs.workspace_id`, and runs and reviews by workspace too. — skill `onion-architecture` §2; AC-24, AC-46
- Grouping, estimates and totals are pure domain functions (no I/O, no `Date.now`), tested without mocks. — skill `onion-architecture` §2.1; `reviews/cost.ts:12` (injected estimator pattern)
- Cost is always computed with `runCost`; "no data" is null, never 0. — `server/src/modules/reviews/cost.ts:22`; `server/INSIGHTS.md:16`; AC-10
- `latestRoundUsage` and `usageForPulls` stay unchanged: a multi-run id is just another `batch_id`. — `cost.ts:51-68`; `run.repo.ts:92-115`
- `RunLogger` and `RunBus` stay unchanged. Buffers are per `runId`, and per-agent work uses `forRun`. — `platform/run-logger.ts:45`; `platform/sse.ts:52-58`; `run-executor.ts:174`
- A diff-load failure still fails every run with one reason. — `run-executor.ts:77-113`; AC-20
- An invalid `agentIds` gives 400 through a service `AppError`, never through the route schema (which would give 422). — `server/src/app.ts:131-139`; `server/INSIGHTS.md:50`; AC-17
- New response schemas type free-text DB columns (`severity`, `category`) as `z.string()`. — `server/INSIGHTS.md:19`; `server/src/db/schema/reviews.ts:37-38`; Q6
- Contract edits only in `platform.ts`, `review-api.ts` and `observability.ts`, byte-identical in both copies, inside the user gate (step 0). Other vendor files already differ and stay untouched. — root `AGENTS.md` Do-not-touch; `.claude/agents/README.md` (Who may own a step)
- Client: import runtime Zod values from `@devdigest/shared/contracts/<name>` and types from the barrel. — `client/INSIGHTS.md:56`
- Client data goes only through hooks in `src/lib/hooks/*` with keys from `keys.ts`. No inline keys or URLs in components. — `client/AGENTS.md`; skill `frontend-architecture` §7
- `useFindingAction` must also invalidate the multi-run prefix. — `client/src/lib/hooks/reviews.ts:193-201`; AC-33
- Every UI string goes through next-intl (`messages/en/multiAgent.json`, `prReview.json`). — `client/AGENTS.md`; spec NFR i18n
- LLM text is rendered as JSX text or with the existing `Markdown` (inside `FindingCard`). No `dangerouslySetInnerHTML`, and no file path used as a link target without `githubBlobUrl`. — skill `security` (A05 XSS); AC-45
- The route file is thin: `page.tsx` only renders `MultiAgentView`, and `useSearchParams` is safe under the root Suspense. — skill `next-best-practices`; `client/INSIGHTS.md:27`
- View mode lives in the URL (`view=columns|tabs`); selection is local state. — skill `react-best-practices` (URL state); AC-30
- Shared UI in `components/` takes data by props. The drawer keeps calling only `useRunTrace` and `useRunEvents`, as it does today. — skill `frontend-architecture` §3, §1 (promote on second use: move, not copy)
- Keyboard: use the `@devdigest/ui` `Checkbox`, `Toggle`, `Tabs` and `Button`. — spec NFR Accessibility
- Unit tests: fixed clock, no snapshots of dynamic output, an expected-behaviour comment before each assertion. — skill `unit-testing`
- Client tests use RTL with `userEvent` and role queries, and mock `fetch` only. — skill `react-testing-library`; `client/AGENTS.md`

## Skills for implementer
| Skill | Applies? | Files it governs | Key rules for this change / reason not applicable |
|-------|----------|------------------|----------------------------------------------------|
| onion-architecture | yes | `server/src/modules/{reviews,multi-agent,agents}/**`, `platform/container.ts`, `modules/index.ts`, server tests | Rings: pure `grouping.ts`/`helpers.ts`, service with narrow deps, repository is the only Drizzle user, thin routes, composition-root wiring plus override |
| fastify-best-practices | yes | `reviews/routes.ts`, `multi-agent/routes.ts`, `modules/index.ts`, `platform/container.ts` | Zod `schema.params`/`body`/`response`. Keep the existing `/pulls/:id/review` rate limit (`routes.ts:30`). The static `/agents/estimates` coexists with `/agents/:id` |
| drizzle-orm-patterns | yes | `reviews/repository/run.repo.ts`, `reviews/repository.ts`, `agents/repository.ts`, `multi-agent/repository.ts` | `db.transaction` for `createMultiRun`. `inArray` lookups. `row_number() over (partition by agent_id order by ran_at desc)` through the `sql` helper with bound parameters. Left joins for deleted agents |
| postgresql-table-design | no | — | No schema or migration change (spec non-goal) |
| zod | yes | the three contract files (both copies), route schemas, `client/src/lib/hooks/*.ts` | `z.unknown()` for the loose body field, then `safeParse` in the domain. Export schema and type. Nullable vs optional per the External contracts table |
| typescript-expert | yes | every touched `.ts`/`.tsx` | Discriminated union for `parseRunTargets`. No `any`. `as const` for verdict and status lists |
| frontend-architecture | yes | `client/src/**` (not vendor) | Drawer promoted to `components/` (moved). Route-private `_components`. Pure `helpers.ts` per component. `lib/agent-order.ts` for the two screens. Narrow `index.ts` exports |
| react-best-practices | yes | all new `.tsx` and the hooks | Derive totals and filters, don't store them. URL view state. No index keys (use `run_id`/finding `id`). Effects only for SSE subscriptions |
| next-best-practices | yes | `client/src/app/repos/[repoId]/multi-agent/**` | `'use client'` page wrapper, `useSearchParams`/`useRouter` navigation hooks, thin route |
| react-testing-library | yes | client `*.test.tsx` | Role queries, `userEvent`, `fetch` mocks, `retry:false` QueryClient, `now` on the intl provider |
| unit-testing | yes | `server/test/*.test.ts` (non-it) | Fixed clock, exact matchers, comment before each assertion, a 6-run input to pin "last 5" |
| security | yes | routes, `reviews/service.ts`, `multi-agent/**`, result components | Workspace scoping (A01/IDOR) on every read and on the launch. Untrusted `agentIds` validated before any write. LLM text escaped (A05). No raw SQL concatenation |
| mermaid-diagram | yes (main session only) | `client/README.md` route map | Add the `/repos/:repoId/multi-agent` node to the existing mermaid map. Not used by implementer |
| engineering-insights | yes (executor, at the end) | `server/INSIGHTS.md`, `client/INSIGHTS.md` | Not invoked by the planner (it writes files) |
| pr-self-review | no | — | User-only; never invoked |
| sdd-run | no | — | Orchestration skill the user runs; not an implementation rule |
| sdd-run-lite | no | — | Orchestration alternative; not an implementation rule |
| workflow-retro | no | — | Post-run retrospective; not an implementation rule |

## Steps
0. **Gate: confirm the vendor/shared contract edits.** Covers AC-15, AC-23, AC-25 (contract prerequisites).
   - Owner: user
   - Lane: —
   - Files: `server/src/vendor/shared/contracts/{platform,review-api,observability}.ts` and the same three under `client/src/vendor/shared/contracts/`
   - Change: the user confirms that implementer may edit exactly these six files, keeping each server/client pair byte-identical.
   - Acceptance: the user replies "yes" before L1 or L2 start.
   - Verify: —
1. **Server contracts.** Covers AC-15, AC-22, AC-23, AC-25, AC-40, AC-43.
   - Owner: implementer
   - Lane: L1
   - Files: `server/src/vendor/shared/contracts/{platform,review-api,observability}.ts`
   - Change:
     - `RunRequest.agentIds: z.array(z.string().min(1)).min(1).optional()`.
     - `ReviewRunResponse.multi_agent_run_id: z.string().optional()`.
     - In `observability.ts`, replace `AgentColumnFinding`/`AgentColumn`/`ConflictTake`/`Conflict`/`MultiAgentRun` with:
       - `AgentEstimate {agent_id, avg_duration_ms: number|null, avg_cost_usd: number|null, sample_size: int 0..5}`;
       - `MultiRunFinding = FindingRecord.extend({severity: z.string(), category: z.string(), run_id, agent_id: nullable})`;
       - `MultiRunColumn {run_id, agent_id|null, agent_name|null, status: enum running/done/failed/cancelled, error|null, duration_ms|null, cost_usd|null, findings[]}`;
       - `MultiRunVerdict {run_id, agent_id|null, verdict: enum CRITICAL/WARNING/SUGGESTION/did_not_flag/did_not_run/pending, count, finding_ids[]}`;
       - `MultiRunGroup {file, start_line, end_line, is_conflict, verdicts[]}`;
       - `MultiAgentRun {id, pr_id, pr_number, ran_at, agent_count, total_duration_ms|null, total_cost_usd|null, columns[], groups[]}`.
     - `observability.ts` imports `FindingRecord` from `./review-api.js`. Keep `AgentStats` and `Curator*` as they are.
   - Acceptance: server typecheck passes; nothing else referenced the replaced names (barrel `index.ts:26` only).
   - Verify: `cd server && pnpm typecheck`
2. **Launch with `agentIds` (server).** Covers AC-3, AC-15, AC-16, AC-17, AC-18, AC-21, AC-46.
   - Owner: implementer
   - Lane: L1
   - Files: `server/src/modules/reviews/{helpers.ts,routes.ts,service.ts,repository.ts}`, `server/src/modules/reviews/repository/run.repo.ts`, `server/src/modules/agents/repository.ts`
   - Change:
     - `helpers.ts`: `parseRunTargets(body)` returns one of `{kind:'single',agentId}`, `{kind:'all'}`, `{kind:'multi',agentIds}` (de-duplicated, order kept) or `{kind:'invalid',reason}`. It is invalid when `agentIds` is not a non-empty string array, or when it comes together with `agentId`/`all`.
     - `routes.ts`: body is `RunRequest.extend({agentIds: z.unknown().optional()}).default({})`. Call `service.startReview(workspaceId, prId, body, req.log)` and return `{pr_id, runs, reviews, multi_agent_run_id?}`.
     - `service.ts`: an invalid body throws `AppError('invalid_run_request', reason, 400)`. `multi` loads `agents.listByIds(ws, ids)` and throws `NotFoundError('Agent not found')` when the count differs, before any write. The PR is checked as today (`service.ts:113-116`). For `multi`, `repo.createMultiRun({workspaceId, prId, agents})` returns `{multiRunId, runs}`; the legacy kinds keep `randomUUID()` (`:125`). Then `executeRuns` runs fire-and-forget as today.
     - `run.repo.ts`: `createMultiRun` uses one `db.transaction`: insert `multi_agent_runs`, then the `agent_runs` rows with `batchId = multi.id`, `status 'running'`, `source 'local'`.
     - `agents/repository.ts`: `listByIds(workspaceId, ids)` with `inArray` and a workspace filter.
   - Acceptance: `{agentIds:[a,a,b]}` gives 2 runs, 1 `multi_agent_runs` row and `multi_agent_run_id`. A foreign id gives 404 and no rows. `[]`, `"x"` or `{agentIds,all}` give 400. `{agentId}` and `{all}` give the old fields and no multi row.
   - Verify: `cd server && pnpm exec vitest run test/reviews-helpers.test.ts test/reviews.it.test.ts` · `pnpm typecheck`
3. **Parallel executor.** Covers AC-19, AC-20.
   - Owner: implementer
   - Lane: L1
   - Files: `server/src/modules/reviews/run-executor.ts`
   - Change: extract the loop body (`:129-156`) into a private `runJob(...)` and replace the loop with `await Promise.allSettled(jobs.map(...))` after the intent step (`:119-127`). Pre-work and `failAll` stay unchanged.
   - Acceptance: in an it-test, all agents reach "started" before the first finishes (spy on `MockLLMProvider.completeStructured` with a deferred promise). A failing agent leaves the others `done`.
   - Verify: `cd server && pnpm exec vitest run test/reviews.it.test.ts test/project-context-run.it.test.ts` · `pnpm typecheck`
4. **Multi-agent domain (pure).** Covers AC-22, AC-29 (data), AC-31 (order), AC-39 to AC-44 (data), SI1, SI2.
   - Owner: implementer
   - Lane: L1
   - Files: `server/src/modules/multi-agent/{grouping.ts,helpers.ts}`
   - Change:
     - `grouping.ts`:
       - `normalizeRange`: swap when `end < start`.
       - `groupFindings(columns)`: skip dismissed findings and severities outside `Severity`; per exact `file`, chain intersecting closed ranges transitively (sort by start, merge while `start <= currentEnd`).
       - Per column run, the verdict is `done` → highest severity and count, or `did_not_flag`; `failed`/`cancelled` → `did_not_run`; `running` → `pending`; `finding_ids` listed.
       - `is_conflict` per the spec *Definitions*.
       - Groups sorted by highest severity (CRITICAL > WARNING > SUGGESTION), then file, then start line.
     - `helpers.ts`:
       - `estimateFromRuns(rows, runCost)` per SI1;
       - `multiRunTotals(columns)`: duration null while any column is running, else the max; cost is the sum of known costs or null;
       - `sortColumns`: agent name case-insensitive, null names last, tie broken by `run_id`;
       - DTO mappers.
   - Acceptance: the unit tests in the Tests table pass with no DB.
   - Verify: `cd server && pnpm exec vitest run test/multi-agent-grouping.test.ts test/multi-agent-helpers.test.ts` · `pnpm typecheck`
5. **Multi-agent module: repository, service, routes, wiring.** Covers AC-22, AC-23, AC-24, AC-25, AC-26, AC-27, AC-46.
   - Owner: implementer
   - Lane: L1
   - Files: `server/src/modules/multi-agent/{repository.ts,service.ts,routes.ts}`, `server/src/platform/container.ts`, `server/src/modules/index.ts`
   - Change:
     - `repository.ts` (`MultiAgentRepository(db)`):
       - `estimateRows(ws)`: workspace agents left-joined with their last 5 `agent_runs` where `status='done' AND source='local'` (window function);
       - `getMultiRun(ws, id)`: row plus `pull_requests.number`;
       - `runsForBatch(ws, batchId)`: left join `agents` for the name;
       - `findingsForRuns(ws, runIds)`: `reviews` (kind `review`) join `findings`.
     - `service.ts`: `MultiAgentService({repo, runCost})`. `estimates(ws)`; `get(ws, id)` throws `NotFoundError` when the row is missing or foreign, and builds columns, sort, totals and groups.
     - `routes.ts`:
       - `GET /agents/estimates` → `response 200: z.array(AgentEstimate)`;
       - `GET /multi-agent-runs/:id` (`IdParams`) → `response 200: MultiAgentRun`.
     - `container.ts`: `ContainerOverrides.multiAgentService`, `_multiAgentService`, a getter built with `runCost: (r) => runCost(r, <existing estimator>)`.
     - `index.ts`: add `multiAgent`.
   - Acceptance: both routes answer 200 for an own id; an unknown or foreign id gives 404; a reaped run shows `failed`; a deleted agent shows `agent_id: null`.
   - Verify: `cd server && pnpm exec vitest run test/multi-agent.it.test.ts test/multi-agent-routes.test.ts test/routes-smoke.test.ts` · `pnpm typecheck` · `pnpm lint`
6. **Client foundation: contracts, toast, hooks, i18n, drawer move.** Covers AC-4 (toast), AC-13, AC-14, AC-28, AC-33, AC-34, AC-35, AC-36 (infra).
   - Owner: implementer
   - Lane: L2
   - Files: `client/src/vendor/shared/contracts/{platform,review-api,observability}.ts`, `client/src/lib/toast.tsx`, `client/src/lib/hooks/{keys.ts,multi-agent.ts,reviews.ts,index.ts}`, `client/src/components/run-trace-drawer/**` (moved), `client/src/app/repos/[repoId]/pulls/[number]/_components/RunTraceDrawer/**` (removed), `client/src/app/repos/[repoId]/pulls/[number]/_components/PrDetailView/PrDetailView.tsx`, `client/messages/en/{multiAgent.json,prReview.json}`
   - Change:
     - Contracts: copy the three server files byte-identically.
     - `toast.tsx`: optional `action {href,label}` rendered as a `next/link`; 8 s when an action is present, else 4 s.
     - `keys.ts`: `multiAgentKeys {estimates:['agent-estimates'], all:['multi-run'], run:(id)=>['multi-run',id]}`.
     - `multi-agent.ts`: `useAgentEstimates()`, and `useMultiRun(id)` with `refetchInterval` 4000 while any column is `running`.
     - `reviews.ts`:
       - `RunReviewInput.agentIds?`, posted as `{agentIds}`;
       - `useRunEvents(runIds, opts?)` with `toastErrors` (default true) and `onRunEnd(runId)`, called once per closing stream;
       - `useFindingAction` also invalidates `multiAgentKeys.all`.
     - `index.ts`: export the new hooks.
     - Drawer: move the whole folder (and its tests, unchanged) to `components/run-trace-drawer/`, add the prop `toastErrors?: boolean` passed to `useRunEvents`, and update the `PrDetailView.tsx:22` import.
     - i18n: `multiAgent.json` holds every page string; `prReview.json` gets `agentPicker.*` and the toast strings.
   - Acceptance: client typecheck passes; the moved drawer tests pass from their new path; PR Detail still opens the drawer.
   - Verify: `cd client && pnpm exec vitest run src/components/run-trace-drawer src/lib/hooks/useInvalidateAfterRun.test.tsx` · `pnpm typecheck` · `pnpm lint`
7. **PR Detail picker and entry button.** Covers AC-1, AC-2, AC-3, AC-4, AC-5, AC-6.
   - Owner: implementer
   - Lane: L3
   - Files: `client/src/lib/agent-order.ts`, `client/src/app/repos/[repoId]/pulls/[number]/_components/AgentPicker/{AgentPicker.tsx,index.ts,styles.ts}`, `client/src/app/repos/[repoId]/pulls/[number]/_components/RunReviewDropdown/**` (delete, incl. its smoke test), `client/src/app/repos/[repoId]/pulls/[number]/_components/PrDetailHeader/PrDetailHeader.tsx`
   - Change:
     - `sortAgentsByName` (case-insensitive).
     - `AgentPicker` keeps the `RunReviewDropdown` props (`prId`, `warnMerged`, `onRunStart`, `onRunsStarted`, `onRunSettled`):
       - a popover lists only enabled agents (`useAgents`) with `Checkbox`, plus Select all / Clear;
       - the run button shows the count and is disabled at 0;
       - it shows the merged warning, then sends `useRunReview` with `{agentIds}` in sorted order;
       - on success, one `notify.toast` with an action to `/repos/${repoId}/multi-agent?run=${multi_agent_run_id}` (`repoId` from `useParams`).
     - `PrDetailHeader` renders `AgentPicker` plus a `Button` link to `/repos/${repoId}/multi-agent?pr=${pr.number}`.
   - Acceptance: AC-1 to AC-6 are observable in the RTL test, and the user stays on PR Detail.
   - Verify: `cd client && pnpm exec vitest run "src/app/repos/[repoId]/pulls"` · `pnpm typecheck`
8. **Multi-Agent page and Configure run.** Covers AC-7 to AC-14, AC-28 (routing).
   - Owner: implementer
   - Lane: L3
   - Files: `client/src/app/repos/[repoId]/multi-agent/page.tsx`, `.../_components/MultiAgentView/{MultiAgentView.tsx,index.ts,useMultiAgentParams.ts}`, `.../_components/ConfigureRun/{ConfigureRun.tsx,index.ts,helpers.ts,styles.ts}`
   - Change:
     - `useMultiAgentParams` reads and writes `run`, `view`, `pr`.
     - `MultiAgentView` shows `ConfigureRun` without `run`, else `MultiRunResults` (step 9).
     - `ConfigureRun`:
       - PR `Dropdown` from `usePulls(repoId)`, preselected by `pr`;
       - empty state when no PR is chosen, and the run button disabled;
       - merged/closed warning;
       - sorted enabled agents with `Checkbox` and per-agent estimate (`"—"` when null or when the estimates query errored);
       - the run button "Run multi-agent review (N)".
     - `helpers.ts`: `estimateTotal(selected, estimates)` gives `{seconds: max|null, cost: sum|null, unknown: boolean}` and `formatEstimate`.
     - On success: `router.push('?run=<id>')`.
   - Acceptance: AC-7 to AC-14 in RTL; helper unit tests pass.
   - Verify: `cd client && pnpm exec vitest run "src/app/repos/[repoId]/multi-agent"` · `pnpm typecheck`
9. **Results: header, Columns, Tabs, drawer, live end.** Covers AC-25 (UI), AC-26, AC-28 to AC-38, AC-45.
   - Owner: implementer
   - Lane: L3
   - Files: `.../_components/MultiRunResults/{MultiRunResults.tsx,index.ts,helpers.ts,styles.ts}`, `.../_components/ColumnsView/{ColumnsView.tsx,index.ts}`, `.../_components/TabsView/{TabsView.tsx,index.ts}`
   - Change:
     - `MultiRunResults`:
       - `useMultiRun(run)`; on 404 or error, show `ErrorState` with a link to Configure run;
       - meta line from `total_duration_ms`/`total_cost_usd` ("—" when null);
       - `Columns|Tabs` switch written to `view`;
       - `useRunEvents(runningIds, {toastErrors:false, onRunEnd: refetch})`;
       - one toast when the last running column ends and any failed, detected by comparing the previous and current running sets (logic in `helpers.ts`);
       - `EvalCaseActionProvider` plus `EvalCaseModal`;
       - `RunTraceDrawer` (`toastErrors={false}`, `findings` mapped to `FindingRecord` in `helpers.ts`).
     - `ColumnsView`: header (name, or "Deleted agent"; status; cost), findings as compact rows, "View trace".
     - `TabsView`: `Tabs` per column; the selected tab lists `FindingCard`s (Accept/Dismiss via `useFindingAction` with `prId`) plus "View trace".
     - Long text is ellipsized with a `title` attribute. Everything is rendered as text or `FindingCard` Markdown.
   - Acceptance: AC-28 to AC-38 and AC-45 in RTL.
   - Verify: `cd client && pnpm exec vitest run "src/app/repos/[repoId]/multi-agent"` · `pnpm typecheck`
10. **"Where agents disagree" block.** Covers AC-39 to AC-44 (UI).
    - Owner: implementer
    - Lane: L3
    - Files: `.../_components/DisagreementBlock/{DisagreementBlock.tsx,index.ts,helpers.ts}`, `.../_components/MultiRunResults/MultiRunResults.tsx` (mount it)
    - Change:
      - hidden when there are fewer than 2 columns;
      - `Toggle` "Show only conflicts" (default off) filters `is_conflict`;
      - each row shows the file and range plus a verdict per column (severity plus `×count` when greater than 1, "did not flag", "did not run", pending);
      - empty state when `groups` is empty.
      - `helpers.ts`: `verdictLabelKey`, `visibleGroups`.
    - Acceptance: AC-39 to AC-44 in RTL.
    - Verify: `cd client && pnpm exec vitest run "src/app/repos/[repoId]/multi-agent"` · `pnpm typecheck` · `pnpm lint`
11. **e2e flow for Configure run.** Covers AC-7, AC-8, AC-10.
    - Owner: main session
    - Lane: —
    - Files: `e2e/specs/11-multi-agent-configure.flow.json` (new), `e2e/specs/README.md`
    - Change: on the seeded repo, open `/repos/:repoId/multi-agent`. Check the "Pick a pull request first" empty state and that the run button is disabled. Choose the seeded PR, see the agents with "—" estimates (no local runs in the seed), and the button showing the count. No seed changes.
    - Acceptance: `cd e2e && pnpm e2e:hermetic` passes.
    - Verify: `cd e2e && pnpm e2e:hermetic`
12. **Route map in the client README.** Covers docs only.
    - Owner: main session
    - Lane: —
    - Files: `client/README.md`
    - Change: add the `/repos/:repoId/multi-agent` node and edge (with `?run`/`?view`/`?pr`) to the mermaid route map (`client/README.md:26`).
    - Acceptance: the diagram renders.
    - Verify: —

## Lanes
| Lane | Package | Steps | Starts after | Why independent |
|------|---------|-------|--------------|-----------------|
| L1 | `server/` | 1, 2, 3, 4, 5 | step 0 | Server copy of the contracts plus the API. About 18 files. Touches no client file. |
| L2 | `client/` (foundation) | 6 | step 0 | Client contract copy, hooks, keys, toast, i18n, and the drawer move. It needs only the contract text, which step 0 fixes, so it runs in parallel with L1. About 12 edited files plus about 22 moved unchanged (`git mv`); the size cap is kept because the moves need no edits. `PrDetailView.tsx` is only in this lane. |
| L3 | `client/` (screens) | 7, 8, 9, 10 | L2 (hooks, keys, drawer, i18n), L1 (live API shape) | Disjoint files from L2: new route folder, `AgentPicker`, `PrDetailHeader`, the `RunReviewDropdown` removal, `lib/agent-order.ts`. About 26 paths including 5 deletions; it stays one lane because the four steps share `MultiRunResults.tsx`. |

Steps 11 and 12 (main session) run after L3. Step 0 (user) runs before L1 and L2.

## AC traceability
| AC | Steps | Tests | Note |
|----|-------|-------|------|
| AC-1 | 7 | `AgentPicker.test.tsx` | enabled only, sorted |
| AC-2 | 7 | `AgentPicker.test.tsx` | |
| AC-3 | 2, 7 | `AgentPicker.test.tsx`, `multi-agent.it.test.ts` | N=1 still sends `agentIds` |
| AC-4 | 6, 7 | `AgentPicker.test.tsx`, `toast.test.tsx` | |
| AC-5 | 7 | `AgentPicker.test.tsx` | |
| AC-6 | 7 | `PrDetailHeader.test.tsx` | `?pr=<number>` |
| AC-7 | 8, 11 | `ConfigureRun.test.tsx`, e2e 11 | |
| AC-8 | 8, 11 | `ConfigureRun.test.tsx`, e2e 11 | |
| AC-9 | 8 | `ConfigureRun.test.tsx` | |
| AC-10 | 8, 11 | `ConfigureRun.test.tsx`, e2e 11 | |
| AC-11 | 8 | `ConfigureRun/helpers.test.ts` | |
| AC-12 | 8 | `ConfigureRun/helpers.test.ts` | |
| AC-13 | 8 | `ConfigureRun.test.tsx` | |
| AC-14 | 8 | `ConfigureRun.test.tsx` | |
| AC-15 | 1, 2 | `multi-agent.it.test.ts`, `reviews-helpers.test.ts` | de-duplication |
| AC-16 | 2 | `multi-agent.it.test.ts` | no rows created |
| AC-17 | 2 | `reviews-helpers.test.ts`, `multi-agent.it.test.ts` | 400, not 422 |
| AC-18 | 2 | `multi-agent.it.test.ts`, `reviews.it.test.ts` (existing) | |
| AC-19 | 3 | `multi-agent.it.test.ts` | overlap plus isolation |
| AC-20 | 3, 9 | `multi-agent.it.test.ts`, `MultiRunResults.test.tsx` | |
| AC-21 | 2 | `multi-agent.it.test.ts` | |
| AC-22 | 4, 5 | `multi-agent-helpers.test.ts`, `multi-agent.it.test.ts` | CI excluded; SI1 |
| AC-23 | 5 | `multi-agent.it.test.ts` | |
| AC-24 | 5 | `multi-agent.it.test.ts`, `multi-agent-routes.test.ts` | |
| AC-25 | 1, 5, 9 | `multi-agent.it.test.ts`, `MultiRunResults.test.tsx` | |
| AC-26 | 5, 9 | `multi-agent.it.test.ts`, `MultiRunResults.test.tsx` | |
| AC-27 | 5 | `multi-agent.it.test.ts` | via `reapStaleRunningRuns` |
| AC-28 | 8, 9 | `MultiRunResults.test.tsx` | |
| AC-29 | 4, 9 | `multi-agent-helpers.test.ts`, `MultiRunResults.test.tsx` | SI2 |
| AC-30 | 9 | `MultiRunResults.test.tsx` | |
| AC-31 | 4, 9 | `multi-agent-helpers.test.ts`, `MultiRunResults.test.tsx` | name order (Q3) |
| AC-32 | 9 | `MultiRunResults.test.tsx` | Learn absent |
| AC-33 | 6, 9 | `multi-agent.test.tsx`, `multi-agent.it.test.ts` | |
| AC-34 | 6, 9 | `MultiRunResults.test.tsx`, moved `RunTraceDrawer.test.tsx` | |
| AC-35 | 6, 9 | `MultiRunResults.test.tsx`, `multi-agent.test.tsx` | |
| AC-36 | 6, 9 | `MultiRunResults.test.tsx`, `multi-agent.test.tsx` | one toast |
| AC-37 | 9 | `MultiRunResults.test.tsx` | `title` tooltip |
| AC-38 | 9 | `MultiRunResults.test.tsx` | |
| AC-39 | 10 | `DisagreementBlock.test.tsx` | |
| AC-40 | 4, 10 | `multi-agent-grouping.test.ts`, `DisagreementBlock.test.tsx` | |
| AC-41 | 4 | `multi-agent-grouping.test.ts` | |
| AC-42 | 10 | `DisagreementBlock.test.tsx` | |
| AC-43 | 4, 5 | `multi-agent-grouping.test.ts`, `multi-agent.it.test.ts` | |
| AC-44 | 4, 10 | `multi-agent-grouping.test.ts`, `DisagreementBlock.test.tsx` | |
| AC-45 | 9 | `MultiRunResults.test.tsx` | HTML title stays text |
| AC-46 | 2, 5 | `multi-agent.it.test.ts` | foreign workspace |

## Tests
| Owner | Path | What it pins |
|-------|------|--------------|
| implementer | `server/test/reviews.it.test.ts` (existing) | Legacy `{agentId}`/`{all}` launches and SSE still pass with the parallel executor (AC-18, AC-19). No assertion changes. |
| implementer | `server/test/run-cost.test.ts` (existing) | `latestRoundUsage` is unchanged with multi-run batches |
| implementer | `server/test/routes-smoke.test.ts`, `server/test/project-context-run.it.test.ts` (existing) | Module registration and per-agent run behaviour unchanged |
| implementer | `client/src/components/run-trace-drawer/RunTraceDrawer.test.tsx`, `.../_components/TraceBody/TraceBody.test.tsx` (existing, moved) | Drawer content unchanged after the move (AC-34) |
| implementer | `client/src/app/repos/[repoId]/pulls/[number]/_components/RunReviewDropdown/RunReviewDropdown.test.tsx` (existing, deleted) | Removed with the component it tests (AC-1 replaces it) |
| implementer | `client/src/lib/hooks/useInvalidateAfterRun.test.tsx` (existing) | PR caches still invalidated |
| test-writer | `server/test/multi-agent-grouping.test.ts` (new) | Reversed range, transitive chain, exact path, dismissed excluded, verdict per status, count, conflict rules, ordering, run/agent attribution (AC-40, AC-41, AC-43, AC-44) |
| test-writer | `server/test/multi-agent-helpers.test.ts` (new) | Estimate over 6 runs uses only the newest 5; null-cost runs are skipped in the average but counted in `sample_size`; all-null gives null (SI1, AC-22). Totals: X null while running, Y sum of known (SI2, AC-29). Name sort, deleted last (AC-31). |
| test-writer | `server/test/reviews-helpers.test.ts` (new cases) | `parseRunTargets`: de-duplication keeps order; empty, non-array, non-string and mixed bodies are invalid (AC-15, AC-17) |
| test-writer | `server/test/multi-agent.it.test.ts` (new) | AC-3, AC-15 to AC-27, AC-33 (dismiss leaves groups), AC-46: rows and `batch_id`; 404 and 400 create nothing; legacy unchanged; 2 concurrent launches; diff-load failure; reaped run; deleted agent; CI runs excluded; foreign workspace 404; concurrent start overlap |
| test-writer | `server/test/multi-agent-routes.test.ts` (new) | `app.inject` with `overrides.multiAgentService` and `fakeAuth`: 404 mapping, and an odd `category`/`severity` string serialises without a 500 (Q6, AC-24) |
| test-writer | `server/test/multi-agent-contract-identity.test.ts` (new) | Server and client copies of `platform.ts`, `review-api.ts` and `observability.ts` are byte-identical (precedent `server/test/eval-contract-identity.test.ts`) |
| test-writer | `client/src/lib/toast.test.tsx` (new) | A toast with an action renders the link and stays 8 s; a plain one closes at 4 s (AC-4, Q7) |
| test-writer | `client/src/lib/hooks/multi-agent.test.tsx` (new) | `useFindingAction` invalidates `multi-run`; `useRunEvents({toastErrors:false})` raises no toast and calls `onRunEnd` once per run (AC-33, AC-35, AC-36) |
| test-writer | `client/src/app/repos/[repoId]/pulls/[number]/_components/AgentPicker/AgentPicker.test.tsx` (new) | AC-1 to AC-5 |
| test-writer | `client/src/app/repos/[repoId]/pulls/[number]/_components/PrDetailHeader/PrDetailHeader.test.tsx` (new) | AC-6 link target |
| test-writer | `client/src/app/repos/[repoId]/multi-agent/_components/ConfigureRun/ConfigureRun.test.tsx` (new) | AC-7 to AC-10, AC-13, AC-14 |
| test-writer | `client/src/app/repos/[repoId]/multi-agent/_components/ConfigureRun/helpers.test.ts` (new) | AC-11, AC-12 |
| test-writer | `client/src/app/repos/[repoId]/multi-agent/_components/MultiRunResults/MultiRunResults.test.tsx` (new) | AC-20 (UI), AC-25, AC-26, AC-28 to AC-38, AC-45 |
| test-writer | `client/src/app/repos/[repoId]/multi-agent/_components/DisagreementBlock/DisagreementBlock.test.tsx` (new) | AC-39, AC-40, AC-42, AC-44 |
| main session | `e2e/specs/11-multi-agent-configure.flow.json` (new) + `e2e/specs/README.md` row | AC-7, AC-8, AC-10 on the existing seed |

- Final run per touched package: `cd server && pnpm test && pnpm typecheck && pnpm lint` · `cd client && pnpm test && pnpm typecheck && pnpm lint` · `cd e2e && pnpm e2e:hermetic` (or `scripts/verify.sh --full --e2e`). No reviewer-core prompt or pipeline change, so the prompt suites are not required.

## After implementation
- multi-agent: architecture-reviewer (+ implementer fix rounds) runs before test-writer. After test-writer: plan-verifier (`final`), then doc-writer, which updates `server/docs/architecture.md` (parallel executor, multi-run) and `client/docs/architecture.md` (new page, shared drawer), and marks SPEC-05 `implemented` with AC-to-code references. Caps: *Fix rounds and caps* in `.claude/agents/README.md`.
- Both: the user runs `/pr-self-review` before any PR, then `/workflow-retro deep label:sdd-multi-agent-review`.

## Risks & open questions
- **Concurrency side effects (inference).** Several agents now call repo-intel (`buildCallersDigest`/`buildRepoMapDigest`), project-docs `git cat-file`, and the LLM provider at the same time. This is untested under load; provider rate limits may fail some agents, and they fail in isolation (AC-19). Watch the known `reviews.it.test.ts` flake (`server/INSIGHTS.md:76,86`; `server/test/helpers/runs.ts:19`).
- **Stdout logs interleave.** Each line still carries its `runIds` context (`run-logger.ts:52`).
- **Reaped runs have no failure reason.** `reapStaleRunningRuns` leaves `error` null (`run.repo.ts:165-171`), so AC-27 columns show `failed` without one. This matches the spec; no change is planned.
- **Invalid severities.** `findings.severity` is free text in the DB, but values come from the Zod-validated `Review` (`server/src/vendor/shared/contracts/findings.ts:49`, Severity). Grouping skips any severity outside the enum, while the column still shows the finding.
- **Same-tick ordering.** Rows inserted in one transaction share `ran_at` (`runs.ts:15`). Order comes from the agent name (Q3), so this has no effect.
- **The 4 s poll** adds one read per open results page while runs are running. This is accepted (Q5).
- **The `RunReviewDropdown` smoke test is removed** with the component (`RunReviewDropdown.test.tsx:28`). `AgentPicker.test.tsx` replaces it.
- **Removed contract names.** `observability.ts` drops `MultiAgentRun`/`AgentColumn`/`Conflict`. Only the barrel re-exports them (`vendor/shared/index.ts:26`, both copies), and no code imports them (grep).
- **Non-blocking spec questions:** none left open (Q1 answered).

## Execution notes (`/sdd-run-lite`, 2026-12-19)
- Result: done. Fix rounds 1/2 (L1-R1, L2-R1, L3-R1 blocking; L2-R2, L3-R2 non-blocking, fixed by user choice). Final `scripts/verify.sh` and hermetic e2e (11/11) green.
- Files beyond Scope: `server/src/modules/multi-agent/deps.ts` (`MultiAgentStore` port for service tests); `client/src/lib/format-duration.ts` (+test), `client/src/lib/agent-order.test.ts`; `client/src/app/repos/[repoId]/multi-agent/helpers.ts` (shared by three sibling components); extra `styles.ts` files; `MultiAgentView/MultiAgentView.test.tsx` (fix round, AC-7/AC-8 URL-state test).
- L1-R1 root cause: `multi-agent.it.test.ts` mocked only the `openai` LLM provider, while seeded agents and the PR-intent resolver use `openrouter`, so runs called the live API. `run-executor.ts` was not at fault.
- Not done: the doc-writer pass in *After implementation* (`server/docs/architecture.md`, `client/docs/architecture.md`) — the lite pipeline runs it only when Scope lists `<pkg>/docs/**`, and Scope does not.
