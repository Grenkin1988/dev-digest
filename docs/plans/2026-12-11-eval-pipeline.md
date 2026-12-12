# Development Plan: Eval Pipeline (L06), P0

Status: done (2026-12-12; all steps, including the step 20 manual real-model run for AC-40)
Plan audit: ready for approval · 2026-12-11 · re-plans 1/2 (4 minor plan gaps found, all fixed)

Suggested file: `docs/plans/2026-12-11-eval-pipeline.md`
Spec: `specs/SPEC-03-eval-pipeline.md` (approved; P0 = AC-1..41, AC-62..64)
Execution mode: multi-agent (run with `/sdd-run-lite`), chosen by the user in review

## Goal
An agent author can turn an accepted or dismissed finding into a reviewed `must_find` / `must_not_flag` eval case and run the agent's current config over a frozen snapshot of its cases. The run is scored in code (recall, precision, citation accuracy, invalid citations, pass x/N), and the author can browse run history, compare two runs with their prompt diff and inspect per-case results in a new AgentEditor Evals tab. The seed provides a curated case set, agent versions v1/v2 and 2 runs, and `cd server && pnpm verify:l06` checks it hermetically.

## Context read
- `AGENTS.md`, `server/AGENTS.md`: modules are registered statically; relative ESM imports keep `.js`; contracts come from `vendor/shared`; migrations are not applied on boot; do-not-touch paths.
- `server/INSIGHTS.md`, top 3:
  1. Any ZodError becomes 422, so a 400 needs a loose route body plus service validation (2026-12-05, `project-context/routes.ts:38`).
  2. Services get narrow deps from the container; another module's data comes in as an injected function, and route tests use a `ContainerOverrides.<service>` override plus `fakeAuth` (2026-11-24, 2026-11-27, 2026-12-01).
  3. LLM errors can carry the raw reply, so store only `safeErrorSummary`. Spend survives only on `StructuredOutputError` (2026-12-05, 2026-11-29).
  Also relevant: seed prompts drift from `docs/agent-prompts/` (2026-11-26), and response schemas are enforced at runtime (2026-11-24).
- `client/INSIGHTS.md`, top 3:
  1. "No data" cost renders "—", never `$0.00` (`RunCostBadge`/`formatUsd`).
  2. A shared component must not need another feature's i18n namespace in existing tests, so the FindingCard strings stay in `prReview` (2026-12-05).
  3. Use `meta.silentError` for errors shown inline, test load errors with `retry:false`, use `fireEvent` (no `user-event` package), and give `NextIntlClientProvider` a `now`.
- `reviewer-core/INSIGHTS.md`: tests borrow the server tree. No reviewer-core change is planned.
- `server/docs/README.md`, `client/docs/README.md`, the `specs/README.md` indexes: no eval doc exists yet. `server/docs/eval-pipeline.md` is new (AC-40).
- `specs/SPEC-04-eval-dashboard-and-extras.md` (draft): read only for compatibility (owner-keyed design, `scope`, case results keep `case_id`).

## Review outcomes
| Id | Outcome | Effect on the plan |
|----|---------|--------------------|
| SI1 | Waived by the user: the spec wording stays | Every executor write is conditional on `status IN ('queued','running')`, and the executor stops quietly when its run is gone or no longer active (steps 6, 8). The false interrupt of a full run longer than 30 min is listed under Risks. |
| Q1 | `error.details` (`{field:'name'}`, `{active_run_id}`), loose route body plus service `safeParse` → `AppError` 400/409 | Steps 7–9, Constraints |
| Q2 | Re-seed adds cases only when the agent has 0 cases; the 2 runs only in the pass that creates v1/v2; otherwise log a skip | Step 10 (`planSeedEval` pure helper) |
| Q3 | Security Reviewer. The v2 prompt is pinned to `docs/agent-prompts/security-reviewer.md`; if they differ, regenerate the constant inside L1 | Step 10, test `eval-seed.test.ts` |
| Q4 | Last status = the result for that `case_id` in the newest run that has one | Steps 6, 7, 17 |
| Q5 | Disabled agents may be evaluated | Step 8 (no `enabled` check) |
| Q6 | Names are unique case-sensitively after trim, enforced by a DB unique index | Steps 3, 6, 7 |
| IMP1 | Accepted | AC-7 / AC-6 checks go through `groundFindings` (step 5) |
| IMP2 | Accepted | `parseDiff` is injected; bare `pr_files.patch` gets git headers added (steps 5, 7, 9) |
| IMP3 | Accepted | `formatSkillBlock` moves to `_shared/helpers.ts`; the snapshot holds skill `{id, version, name, description, body}` and the resolved strategy (steps 4, 8) |
| IMP4 | Accepted | `lineDiff` moves to `client/src/lib/line-diff.ts` (step 13) |
| IMP5 | Accepted | `server/src/db/seed-evals.ts` is a pure fixture shared by the seed and the AC-39 test (step 10) |
| IMP6 | Accepted | FindingCard optional callback via a context in `components/finding-card` (step 16) |
| IMP7 | Accepted | `AgentsService` gets an injected `deleteEvalData` (step 9) |
| IMP8 | Accepted | Abort on a vanished or inactive run (step 8) |
| Cost risk | Accepted | An errored case with no reported spend stores cost `null` (step 8) |

## Scope
| Path | New / modify | Owner (lane) | Why |
|------|--------------|--------------|-----|
| `server/src/vendor/shared/contracts/eval.ts` | new (gate) | implementer L1 | AC-38 contract file, imports only `zod` |
| `server/src/vendor/shared/index.ts` | modify, 1 line (gate) | implementer L1 | `export * from './contracts/eval.js';` |
| `server/src/db/schema/eval.ts` | modify | implementer L1 | new tables, columns and indexes |
| `server/src/db/schema.ts` | modify | implementer L1 | register the new tables (`:23`, `:37`, `:74`) |
| `server/src/db/rows.ts` | modify | implementer L1 | row types for the services |
| `server/src/db/migrations/0015_eval_pipeline.sql`, `meta/0015_snapshot.json`, `meta/_journal.json` | new/modify (generated, gate) | implementer L1 | `pnpm db:generate --name eval_pipeline` only |
| `server/src/modules/_shared/helpers.ts` | modify | implementer L1 | receives `formatSkillBlock` (IMP3) |
| `server/src/modules/skills/helpers.ts` | modify | implementer L1 | `formatSkillBlock` removed from here (moved) |
| `server/src/modules/reviews/run-executor.ts` | modify (import only) | implementer L1 | `:12` import from `_shared` |
| `server/test/skills-helpers.test.ts`, `server/test/conventions.it.test.ts` | modify (import path only) | implementer L1 | follow the move; assertions unchanged |
| `server/src/modules/eval/constants.ts` | new | implementer L1 | limits, fixed task line, interrupt window |
| `server/src/modules/eval/helpers.ts` | new | implementer L1 | pure matching, scoring, metrics, status, cost, interrupt, patch wrap, citability |
| `server/src/modules/eval/ports.ts` | new | implementer L1 | `EvalStore` port and `EvalDeps` |
| `server/src/modules/eval/repository.ts` | new | implementer L1 | Drizzle implementation of `EvalStore` |
| `server/src/modules/eval/service.ts` | new | implementer L1 | case CRUD, draft, run start/read/sweep |
| `server/src/modules/eval/run-executor.ts` | new | implementer L1 | executes a run from its snapshot |
| `server/src/modules/eval/routes.ts` | new | implementer L1 | thin routes |
| `server/src/modules/index.ts` | modify | implementer L1 | register `evalPipeline` |
| `server/src/platform/container.ts` | modify | implementer L1 | `evalRepo`, `evalService` getter and override, agents deps |
| `server/src/modules/agents/service.ts` | modify | implementer L1 | `deleteEvalData` dep (AC-62) |
| `server/src/db/seed-evals.ts` | new | implementer L1 | pure fixture plus `planSeedEval` |
| `server/src/db/seed.ts` | modify | implementer L1 | seed versions, cases and runs |
| `server/src/db/seed-prompts.ts` | modify only if the AC-64 check fails | implementer L1 | regenerate `SECURITY_REVIEWER_PROMPT` |
| `server/package.json` | modify (script only) | implementer L1 | `verify:l06` |
| `server/test/helpers/eval-fakes.ts` | new | implementer L1 | in-memory `EvalStore` plus fixture builders |
| `server/test/eval-helpers.test.ts` | new | implementer L1 | AC-17, AC-36, matching, metrics |
| `server/test/eval-service.test.ts` | new | implementer L1 | AC-37 and service ACs |
| `server/test/eval-routes.test.ts` | new | implementer L1 | HTTP statuses and details |
| `server/test/eval-contract-identity.test.ts` | new | implementer L1 | AC-38 |
| `server/test/eval-sensitivity.test.ts` | new | implementer L1 | AC-39 |
| `server/test/eval-seed.test.ts` | new | implementer L1 | AC-34, AC-64 |
| `server/test/agents-delete-eval.test.ts` | new | implementer L1 | AC-62 unit |
| `server/test/eval.it.test.ts` | new | implementer L1 | AC-41 (+ AC-4, AC-9, AC-16, AC-22, AC-62 on the DB) |
| `client/src/vendor/shared/contracts/eval.ts` | new (gate, byte copy) | implementer L2 | AC-38 |
| `client/src/vendor/shared/index.ts` | modify, 1 line (gate) | implementer L2 | barrel line |
| `client/src/lib/line-diff.ts` | new (moved) | implementer L2 | IMP4 |
| `client/src/lib/line-diff.test.ts` | new (moved tests) | implementer L2 | `lineDiff` cases moved from SkillEditor |
| `client/src/app/skills/_components/SkillEditor/helpers.ts`, `constants.ts`, `helpers.test.ts`, `_components/VersionDiffModal/VersionDiffModal.tsx`, `_components/VersionDiffModal/styles.ts` | modify | implementer L2 | drop the moved code and tests; import from `@/lib/line-diff` |
| `client/src/lib/hooks/keys.ts`, `client/src/lib/hooks/keys.test.ts` | modify | implementer L2 | `evalKeys` plus a prefix test |
| `client/src/lib/hooks/eval.ts` | new | implementer L2 | requests and hooks |
| `client/src/lib/hooks/index.ts` | modify | implementer L2 | named exports |
| `client/src/lib/hooks/agents.ts` | modify | implementer L2 | `useDeleteAgent` drops the eval caches |
| `client/messages/en/eval.json`, `client/messages/en/prReview.json`, `client/messages/en/agents.json` | modify | implementer L2 | i18n (AC-33) |
| `client/src/components/finding-card/FindingCard.tsx`, `index.ts`, `FindingCard.test.tsx` | modify | implementer L2 | action, AC-3, AC-63 |
| `client/src/components/finding-card/eval-case-action.tsx` | new | implementer L2 | context provider and hook |
| `client/src/components/eval-case-modal/` (`EvalCaseModal.tsx`, `helpers.ts`, `styles.ts`, `index.ts`, `EvalCaseModal.test.tsx`, `helpers.test.ts`) | new | implementer L2 | case modal, used by the PR detail screen and the Evals tab |
| `client/src/app/repos/[repoId]/pulls/[number]/_components/PrDetailView/PrDetailView.tsx` | modify | implementer L2 | provide the action and mount the modal |
| `client/src/app/repos/[repoId]/pulls/[number]/_components/FindingsPanel/FindingsPanel.test.tsx`, `.../DiffTab/DiffTab.test.tsx` | modify (new cases) | implementer L2 | AC-63 in both panels |
| `client/src/app/agents/[id]/_components/AgentEditor/constants.ts`, `AgentEditor.tsx` | modify | implementer L2 | Evals tab |
| `client/src/app/agents/[id]/_components/AgentDetailView/constants.ts`, `helpers.test.ts` | modify | implementer L2 | `VALID_TABS` gets `evals` |
| `client/src/app/agents/[id]/_components/AgentEditor/_components/EvalsTab/` (`EvalsTab.tsx`, `helpers.ts`, `helpers.test.ts`, `EvalsTab.test.tsx`, `styles.ts`, `index.ts`, `_components/{MetricTiles,CaseList,RunHistory,CompareView,CaseResultView}/`) | new | implementer L2 | AC-26..33 |
| `server/docs/eval-pipeline.md` | new | doc-writer (lite step 4) | AC-40 record, matching limitations |
| `server/docs/README.md` | modify (1 row) | doc-writer | index row |

## Out of scope
- All of SPEC-04 (dashboard, `/eval`, `vendor/ui/nav.ts`, Run all, trends and alerts, Promote, single-case runs and `case_id` in the body, Files tab, skeleton, Case Editor, skill-owned evals, `evals/skills/`).
- The legacy `eval_runs` table and the starter contracts in `eval-ci.ts` / `knowledge.ts` stay untouched and unused.
- No reviewer-core change, no e2e flow, no new dependency.
- The spec's non-goals: LLM-as-judge, multiple trials, replaying past versions, cancel, SSE, repo-intel/intent/project context in eval runs, cross-agent compare.
- Security review (`/security-review`) and `/pr-self-review` come after the run.

## UI & API map
```
PR detail → finding card (expanded)
[✓ Accept] [✕ Dismiss] [⧉ Turn into eval case]   ← disabled + tooltip unless accepted/dismissed (AC-3)

Case modal (dialog)
Name [__________]  Owner agent [select ▾] (required when the review has no agent, AC-5)
⚠ A case from this finding already exists (AC-11)  ⚠ Diff does not cover the finding lines (AC-6)
Input: (Diff | PR meta)   [textarea]
Expectation (JSON array)  [textarea]  ☐ I confirm this must_not_flag item (AC-2)
Notes [....]                                [Cancel] [Save]  (errors inline; fields kept, AC-13)

Agent → Evals tab
[Run eval]  Running 3/8 cases…  (polls ≤2 s, toast on finish)
Recall 75% ▲+5 · Precision 60% ▼−10 · Citation accuracy (grounding) 100% · Invalid 0 · Pass 6/8
Cases: name | expected N, got M | SEV·category / empty [] | passed/failed/error/never run | ✎ 🗑
History: ☐ ran at | agent v | dataset v | model | R | P | C | pass | cost | status   [Compare]
Compare: metrics+cost Δ, versions, models, dataset warning (AC-31), system-prompt diff
Case result: expected vs actual, matched pairs, dropped + grounding reason
```

| Method | Route | What it does, in plain words |
|--------|-------|------------------------------|
| GET | `/findings/:id/eval-case-draft` | Builds a draft case from a finding (diff with headers, PR meta, one item, owner agent, duplicate id). Saves nothing. |
| GET | `/agents/:id/eval-cases` | Lists the agent's cases, each with its last result. |
| POST | `/agents/:id/eval-cases` | Creates a case and bumps the dataset version in the same transaction. |
| GET | `/eval-cases/:id` | Reads one case. |
| PUT | `/eval-cases/:id` | Edits a case and bumps the dataset version. |
| DELETE | `/eval-cases/:id` | Deletes a case, bumps the dataset version, keeps past results. |
| POST | `/agents/:id/eval-runs` | Snapshots and queues a full run, answers 202 `{run_id,status:'queued'}`, then executes in process. |
| GET | `/agents/:id/eval-runs` | Run history, newest first (sweeps interrupted runs first). |
| GET | `/eval-runs/:id` | One run with its case results and snapshot system prompt (sweeps first). |

## Constraints
- Domain logic (matching, scoring, metrics, status, cost aggregate, interrupt check, patch wrapping, citability) lives in `eval/helpers.ts` with no I/O and no `Date.now()`; the clock is passed in. Source: skill `onion-architecture` §2.1, `server/eslint.config.mjs:67-75`.
- Only `eval/repository.ts` imports `drizzle-orm` / `db/schema`. Every method is workspace-scoped and named by intent. Each transaction lives inside one repository method (case write plus dataset bump; snapshot read). Source: skill `onion-architecture` §3, `drizzle-orm-patterns`.
- `EvalService` and `EvalRunExecutor` take narrow `EvalDeps`: `store: EvalStore`, `getAgent`, `enabledSkills`, `findingSource`, `llm`, `estimate`, `parseDiff`, `now`, `schedule`, `log`. They never import the Container, fastify, drizzle or adapters. Source: `server/INSIGHTS.md` 2026-11-24, `server/eslint.config.mjs:55-64`.
- Routes are thin: params schema, a loose body (`z.unknown()`), `getContext`, one service call. Bodies are validated in the service with `.strict()` contract schemas via `safeParse`. Failures → `AppError('invalid_input', msg, 400, { fields })`, duplicate name → `AppError('conflict', …, 409, { field: 'name' })`, active run → 409 `{ active_run_id }`. Response schemas come from `contracts/eval.ts`. Source: `server/INSIGHTS.md` 2026-12-05, `server/src/app.ts:129-160`, `project-context/service.ts:107`, Q1.
- The contract file imports only `zod` and its exported names are all new (e.g. `EvalExpectationItem`, `EvalCaseDto`, `EvalCaseSave`, `EvalCaseDraft`, `EvalCaseListItem`, `EvalSuiteRun`, `EvalSuiteRunDetail`, `EvalCaseResultDto`, `EvalRunStart`). It must not reuse `EvalCase|EvalRun|EvalCaseInput|EvalRunRecord|EvalRunResult|EvalTrendPoint|EvalDashboard|EvalPerTrace|EvalOwnerKind`. Contract enums must equal the stored text values. The client file is a byte copy. Source: spec *External contracts*, `server/INSIGHTS.md` 2026-11-24.
- Contract limits: name 1–120 trimmed; `input_diff` 1 B–200 KB and it must parse to ≥1 file; body ≤20 KB; 0–20 items with lines ≥1; notes ≤2 KB; unknown fields rejected. Run body: `{}` only; any field, `case_id` included, → 400. Source: spec *External contracts*.
- Migration 0015 is additive only and generated by `cd server && pnpm db:generate --name eval_pipeline`; never hand-edited.
  - `eval_cases` gets `source_finding_id uuid NULL` (no FK; AC-12) and `created_at`/`updated_at timestamptz NOT NULL DEFAULT now()`, plus a unique index `(owner_kind, owner_id, name)` and an index on `source_finding_id`.
  - New table `eval_datasets(workspace_id FK cascade, owner_kind, owner_id, version int NOT NULL DEFAULT 0, PK (owner_kind, owner_id))`.
  - New table `eval_suite_runs`: `workspace_id` FK cascade, `owner_kind`, `owner_id`, `scope text DEFAULT 'full'`, `status text`, progress done/total, `dataset_version`, `agent_version`, `skill_versions jsonb`, `provider`, `model`, `strategy`, `snapshot jsonb`, nullable metric doubles, `invalid_citations`, `passed`, `scored`, `cost_usd` nullable, `duration_ms`, `error`, `created_at`, `started_at`, `finished_at`. Indexes: a partial unique index on `(owner_kind, owner_id) WHERE status IN ('queued','running')`, and `(owner_kind, owner_id, created_at)`.
  - New table `eval_case_results(run_id FK → eval_suite_runs cascade, case_id uuid NULL` with no FK, plus `position`, `case_name`, `expectation jsonb`, `status`, `kept`/`dropped`/`matches jsonb`, `tokens_in`/`tokens_out`, `cost_usd` nullable, `duration_ms`, `error`), indexed on `run_id` and `case_id`.
  - Everything is keyed by `(owner_kind, owner_id)` so SPEC-04 needs no migration.
  - Source: skills `postgresql-table-design`, `drizzle-orm-patterns`; spec *External contracts* DB row.
- Concurrency:
  - The active-run limit is the partial unique index. The repository maps PG `23505` on that index to `{ conflict: activeRunId }`, and on the name index to a name conflict.
  - The case set and dataset version are read in one `repeatable read` transaction at run start.
  - Every executor write (`markRunning`, `saveCaseResult`, `finishRun`) is `UPDATE … WHERE id=? AND status IN ('queued','running')` and returns whether a row changed. `false` means stop quietly.
  - Source: AC-16, AC-22, SI1 waiver.
- Interrupt sweep: on list, detail and start, `UPDATE … SET status='failed', error='interrupted' WHERE owner AND status IN active AND created_at < now − 30 min`. Source: AC-24.
- Execution:
  - The run is fire-and-forget through the injected `schedule` (prod: `(fn) => void fn().catch(log)`; tests: capture and await). No `JobRunner`: it retries a throwing handler (`server/INSIGHTS.md` 2026-12-05).
  - Cases run one after another, each as one `reviewPullRequest` call. Its inputs are the snapshot's `systemPrompt`, `model` and `strategy`, plus the `skills` produced by `formatSkillBlock` over the snapshot skills. The `task` is the constant `EVAL_TASK_LINE`, and `prDescription` is `title + "\n\n" + body`, trimmed and omitted when empty. There are no callers, repoMap, specs or intent.
  - Source: AC-15, `reviewer-core/src/review/run.ts:110-160`, `reviewer-core/src/prompt.ts:147-155`.
- A case error stores `safeErrorSummary(err)`. Tokens and cost come from a `StructuredOutputError`, else tokens 0 and cost `null`. A case with no provider cost uses `estimate(model, in, out)`. The run cost is `null` if any case cost is `null`. Source: `server/INSIGHTS.md` 2026-12-05 and 2026-11-29, AC-20, AC-25.
- The draft diff is `diff --git a/<p> b/<p>\n--- a/<p>\n+++ b/<p>\n` + `pr_files.patch`; the parser drops header-less patches. AC-6 and AC-7 use `groundFindings` on items mapped to pseudo-findings and reuse its reasons. Source: `server/src/adapters/git/diff-parser.ts:32-44,78`, `reviewer-core/src/grounding.ts:51-87`, IMP1/IMP2.
- AC-5 owner preselect: the review's `agent_id` (`server/src/db/schema/reviews.ts:18`, no FK) counts only if `getAgent(ws, id)` finds it; otherwise `owner_agent_id: null`.
- Untrusted text (diffs, PR meta, finding text, model output) is stored as data and rendered as plain text, never HTML and never `Markdown`. It reaches the model only inside the engine fences. Source: skill `security`, spec *Untrusted inputs*.
- Workspace scope: every route checks that the agent, case, run and finding belong to the caller's workspace and answers 404 otherwise. Source: spec NFR Security, skill `security` A01.
- Client data flows only through `lib/hooks/eval.ts` + `evalKeys`, and components build no URLs or keys. Run polling is `refetchInterval: anyActive ? 2000 : false`. Mutations shown inline use `meta: { silentError: true }`. Source: skill `frontend-architecture` §7, `client/INSIGHTS.md` 2026-12-05.
- Placement:
  - The modal goes in `components/eval-case-modal` (used by two features).
  - The FindingCard stays hook-free apart from i18n and gets the action through the `eval-case-action` context.
  - The Evals tab is route-private under `AgentEditor/_components/EvalsTab`.
  - Pure display rules (latest counted run, deltas, "n/a", result line, last status, poll interval, finish transitions) live in `EvalsTab/helpers.ts`.
  - No `export *` in new client barrels.
  - Source: skill `frontend-architecture` §1, §3, §9.
- All UI text goes through next-intl. The FindingCard's strings go in `prReview.json` so existing FindingCard tests need no new namespace; everything else goes under `eval.json` (new `caseModal`, `evalsTab` keys; existing keys are kept). Cost renders through `formatUsd`/`RunCostBadge`, with "—" for `null`. Deltas show a sign or arrow plus text, not colour alone. Source: AC-33, AC-25, `client/INSIGHTS.md` 2026-11-20, spec NFR Accessibility.
- ESM relative imports in server code keep `.js`. Source: `AGENTS.md`.

## Skills for implementer
| Skill | Applies? | Files it governs | Key rules for this change / reason not applicable |
|-------|----------|------------------|----------------------------------------------------|
| onion-architecture | yes | `server/src/modules/eval/**`, `agents/service.ts`, `platform/container.ts`, `_shared/helpers.ts`, server tests | Ring per file (domain helpers, ports, repository, service/executor, routes); narrow deps; module registration; tests per ring (`references/testing.md`) |
| fastify-best-practices | yes | `eval/routes.ts`, `modules/index.ts`, `platform/container.ts` | Default-export plugin, service built once, thin handlers, errors through `AppError` and the global handler, `app.inject` tests |
| drizzle-orm-patterns | yes | `eval/repository.ts`, `db/schema/eval.ts`, `db/schema.ts`, `db/rows.ts`, `db/seed*.ts` | Transactions inside repository methods, `onConflictDoUpdate` for the dataset bump, `uniqueIndex().where(sql…)`, `$inferSelect` rows, `db:generate` only |
| postgresql-table-design | yes | `db/schema/eval.ts`, migration 0015 | `timestamptz`, `text` status (no PG enum), NOT NULL plus defaults, index the FK `run_id`, partial unique index, additive only |
| zod | yes | `vendor/shared/contracts/eval.ts`, service parsing, `client/src/lib/hooks/eval.ts` | `.strict()` request schemas, `safeParse` at the edge, `z.infer` types exported with schemas, `.nullable()` vs `.optional()` |
| typescript-expert | yes | every `.ts`/`.tsx` | Strict types, discriminated unions for case status, exhaustive switches, no `any` |
| security | yes | routes, service validation, executor error storage, seed fixture, modal and result rendering | Workspace ownership on every id, limits, no HTML rendering of untrusted text, `safeErrorSummary`, fake-only secrets |
| frontend-architecture | yes | all `client/src/**` changes | Placement per §1 and the DevDigest profile; hooks/keys per domain; move (not copy) `lineDiff`; no `export *` |
| react-best-practices | yes | `*.tsx`, `lib/hooks/eval.ts` | Derive, don't store (deltas, statuses); no effect for derived state; the toast effect only syncs to an external system; keys by id; a11y (dialog focus, labelled checkboxes, aria-live progress) |
| next-best-practices | yes | `app/agents/[id]/**`, `app/repos/.../PrDetailView.tsx` | `'use client'` at leaves only; `?tab=evals` via the existing `resolveTab`; no new route files |
| react-testing-library | yes | client `*.test.tsx` | Role queries, `fireEvent` (no user-event package), flow tests, real `NextIntlClientProvider` with `now`, `retry:false` QueryClient |
| unit-testing | yes | server `*.test.ts` (not `eval.it.test.ts`) | Fixed clock, cleanup, `MockLLMProvider` with `vi.spyOn(llm,'completeStructured')` for prompt-dependent or failing output, an expected-behaviour comment before each assertion, no dynamic snapshots |
| mermaid-diagram | no | — | The plan needs no diagram |
| engineering-insights | executor, at the end | `server/INSIGHTS.md`, `client/INSIGHTS.md` | Not invoked by the planner (it writes files) |
| pr-self-review | never | — | User-only |
| sdd-run | no | — | Orchestration skill for the full multi-agent pipeline, started by the user; this plan runs under `/sdd-run-lite`, and the implementer never invokes it |
| sdd-run-lite | no (orchestrates this run) | — | Started by the user for this plan; the main session follows it (`Pipeline: lite` briefs, `scripts/verify.sh --full`, one reviewer). The implementer only obeys the brief and does not invoke it |
| workflow-retro | no | — | Post-run retrospective started by the user (`/workflow-retro deep label:lite-eval-pipeline`); not part of implementation |
| unit-testing-workspace | no | — | The folder has no `SKILL.md`, so it is not a loadable skill |

## Steps
1. **Gate confirmation for do-not-touch edits** (covers AC-38, migration 0015)
   - Owner: user · Lane: —
   - Files: `server/src/vendor/shared/contracts/eval.ts`, `client/src/vendor/shared/contracts/eval.ts`, both `vendor/shared/index.ts` (one barrel line each), `server/src/db/migrations/0015_eval_pipeline.sql` + `meta/*` (generated only)
   - Change: none. The user confirms the authorization already given.
   - Acceptance: confirmation recorded in the run log.
   - Verify: —
2. **Eval contract (server copy) and barrel line** — covers: AC-38 and every API AC
   - Owner: implementer · Lane: L1
   - Files: `server/src/vendor/shared/contracts/eval.ts` (new), `server/src/vendor/shared/index.ts`
   - Change: define every request and response schema and type per *Constraints*. Run: `scope: 'full'|'single_case'`, `status: queued|running|done|partial|failed`, `progress {done,total}`, the spec's run fields, `skill_versions[{skill_id,version}]`. Detail: adds `system_prompt` and `case_results[]` (name, expectation copy, `status passed|failed|error`, kept, dropped `{finding,reason}`, matches `[{item_index,finding_index}]`, `cost_usd|null`, `duration_ms`, `error|null`). Case list item: adds `last_result {status, expected_count, got_count}|null`. Draft: `{name, input_diff|null, diff_notice:'no_patch'|'lines_not_covered'|null, input_meta, expected_output, owner_agent_id|null, existing_case_id|null, source_finding_id}`. Add the single barrel line.
   - Acceptance: `pnpm typecheck` green; no export name collides.
   - Verify: `cd server && pnpm typecheck`
3. **Schema and migration 0015** — covers: AC-4, AC-9, AC-12, AC-22, AC-62 (storage)
   - Owner: implementer · Lane: L1
   - Files: `server/src/db/schema/eval.ts`, `server/src/db/schema.ts`, `server/src/db/rows.ts`, generated `server/src/db/migrations/0015_eval_pipeline.sql`, `meta/0015_snapshot.json`, `meta/_journal.json`
   - Change: the columns, tables and indexes in *Constraints*, then run `cd server && pnpm db:generate --name eval_pipeline`.
   - Acceptance: the generated SQL has only `CREATE TABLE`, `ALTER TABLE … ADD COLUMN` and `CREATE [UNIQUE] INDEX` (no DROP or ALTER TYPE); the partial index carries the `WHERE status IN ('queued','running')` clause.
   - Verify: `cd server && pnpm typecheck`
4. **Promote `formatSkillBlock` to `_shared`** — covers: AC-15 (prompt parity)
   - Owner: implementer · Lane: L1
   - Files: `server/src/modules/_shared/helpers.ts`, `server/src/modules/skills/helpers.ts`, `server/src/modules/reviews/run-executor.ts`, `server/test/skills-helpers.test.ts`, `server/test/conventions.it.test.ts`
   - Change: move the function unchanged; update the imports; leave no re-export shim.
   - Acceptance: existing assertions unchanged and green.
   - Verify: `cd server && pnpm exec vitest run test/skills-helpers.test.ts` · `pnpm typecheck` · `pnpm lint`
5. **Eval domain** — covers: AC-6, AC-7, AC-17, AC-19, AC-24, AC-25, AC-36 (logic)
   - Owner: implementer · Lane: L1
   - Files: `server/src/modules/eval/constants.ts`, `server/src/modules/eval/helpers.ts` (new); tests: `server/test/eval-helpers.test.ts` (new; written first under lite)
   - Change: constants (`MAX_CASES_PER_RUN=50`, `INTERRUPT_AFTER_MS=30*60_000`, `EVAL_TASK_LINE`, the limits) and pure functions:
     - `normaliseItem`: a missing `end_line` takes `start_line`; a reversed range is swapped.
     - `matchCase(items, kept)`: one-to-one, earliest item first, then earliest finding; same path and intersecting closed ranges.
     - `scoreCase` → `{status, matches, mustFindTotal, mustFindMatched, kept, dropped}`; an empty list passes iff kept = 0.
     - `aggregateRun` → micro recall, precision, citation accuracy, invalid count, passed/scored, `null` rules; cost is `null` if any case cost is `null`.
     - `runStatus(scored, errored)` → done, partial or failed.
     - `isInterrupted(createdAt, now)`.
     - `wrapFilePatch(path, patch)`.
     - `uncitableItems(items, diff)` and `coversFinding(diff, file, start, end)` via `groundFindings`.
     - `prDescriptionOf(meta)`.
     - `toSnapshotSkill`.
   - Acceptance: no I/O imports; lint ring rules pass.
   - Verify: `cd server && pnpm exec vitest run test/eval-helpers.test.ts` · `pnpm typecheck` · `pnpm lint`
6. **Ports and repository** — covers: AC-4, AC-8, AC-9, AC-10, AC-12, AC-14, AC-16, AC-18, AC-22, AC-24, AC-28, AC-62
   - Owner: implementer · Lane: L1
   - Files: `server/src/modules/eval/ports.ts`, `server/src/modules/eval/repository.ts` (new)
   - Change: an `EvalStore` port with intent-named, workspace-scoped methods:
     - `listCases` (with `last_result` from the newest run holding that `case_id`, Q4), `getCase`, `findCaseBySourceFinding`;
     - `createCase` / `updateCase` / `deleteCase`, each in one transaction with an `eval_datasets` upsert `version+1`; the `23505` name violation maps to `{conflict:'name'}`;
     - `snapshotOwner` (repeatable-read: cases plus dataset version);
     - `insertRun` (the partial-index `23505` maps to `{activeRunId}`);
     - `sweepInterrupted(owner, now)`;
     - conditional `markRunning` / `saveCaseResult(runId, result, progress)` / `finishRun`, each returning a boolean;
     - `listRuns` (newest first), `getRun` (with results);
     - `deleteOwnerData(ws, 'agent', id)` (runs, which cascade to results; cases; dataset; one transaction).
   - Acceptance: only this file imports drizzle in the module.
   - Verify: `cd server && pnpm typecheck` · `pnpm lint` (DB behaviour in step 11's `eval.it.test.ts`)
7. **Service: cases and finding draft** — covers: AC-1, AC-2, AC-4..13
   - Owner: implementer · Lane: L1
   - Files: `server/src/modules/eval/service.ts` (new); tests: `server/test/helpers/eval-fakes.ts` (new), `server/test/eval-service.test.ts` (new, case and draft cases; written first under lite)
   - Change:
     - `draftFromFinding(ws, findingId)`: 404 if the finding is outside the workspace. Wrap the patch, or `input_diff: null` + `no_patch`. Set `lines_not_covered` when `coversFinding` is false. Build one item from the finding (`must_find` if accepted, `must_not_flag` if dismissed; otherwise 400, since AC-3 hides it), copy the PR title and body, resolve the owner per AC-5, set `existing_case_id` (AC-11) and a name from the finding title (≤120). Persist nothing.
     - `createCase` / `updateCase` / `deleteCase` / `listCases` / `getCase`: `safeParse` `.strict()`; `parseDiff` must yield ≥1 file; `uncitableItems` → 400 `{fields:{expected_output:[{index,reason}]}}` (AC-7); the agent must be in the workspace (404); a name conflict → 409 `{field:'name'}`. Store `source_finding_id` only (AC-12).
   - Acceptance: service unit tests green with the in-memory store.
   - Verify: `cd server && pnpm exec vitest run test/eval-service.test.ts` · `pnpm typecheck`
8. **Runs: start, sweep, read, executor** — covers: AC-14..25, AC-37 (behaviour)
   - Owner: implementer · Lane: L1
   - Files: `server/src/modules/eval/service.ts`, `server/src/modules/eval/run-executor.ts` (new); tests: `server/test/eval-service.test.ts` (run cases incl. AC-37 added to the step 7 file), `server/test/helpers/eval-fakes.ts` (extended); written first under lite
   - Change:
     - `startRun(ws, agentId, body)`: a non-empty body → 400. Then `sweepInterrupted`, agent lookup (404, no `enabled` check, Q5), `snapshotOwner` (0 cases → 400 "No eval cases"; >50 → 400 naming the limit), skills via `enabledSkills` mapped to `{id, version, name, description, body}`, strategy resolved (`agent.strategy ?? REVIEW_STRATEGY`; inject the default as a dep or constant, without importing reviews internals into domain). Then `insertRun` (queued; a conflict → 409 `{active_run_id}`), `schedule(() => executor.execute(runId))`, and return `{run_id, status:'queued'}`.
     - `listRuns` / `getRun`: sweep first.
     - `EvalRunExecutor.execute`: `markRunning` (`false` → return). For each snapshot case: `parseDiff` and `reviewPullRequest` per *Constraints*; score kept and dropped; on error store `safeErrorSummary`, `StructuredOutputError` spend or `null` cost (AC-20); then `saveCaseResult` (`false` → stop silently, IMP8/SI1). Finish with `aggregateRun` + `runStatus`. A missing provider key makes every case error, so the run ends `failed`.
   - Acceptance: an edit or delete through the store after start leaves the run's inputs and results unchanged (AC-37).
   - Verify: `cd server && pnpm exec vitest run test/eval-service.test.ts` · `pnpm typecheck` · `pnpm lint`
9. **Routes, registration, container, agent-delete hook** — covers: AC-21..23 (HTTP), AC-62, NFR Security
   - Owner: implementer · Lane: L1
   - Files: `server/src/modules/eval/routes.ts` (new), `server/src/modules/index.ts`, `server/src/platform/container.ts`, `server/src/modules/agents/service.ts`; tests: `server/test/eval-routes.test.ts` (new), `server/test/agents-delete-eval.test.ts` (new); written first under lite; `server/test/routes-smoke.test.ts` (existing, run unchanged)
   - Change:
     - Routes per the API map: `IdParams`, loose body, `reply.code(202)` for the run start, response schemas from the contract.
     - Container: `evalRepo`; `evalService` getter returning `overrides.evalService` first, with a `ContainerOverrides.evalService` field. Deps:
       - `getAgent` and `enabledSkills` → `agentsRepo`;
       - `findingSource` → `reviewRepo.findingContext` plus `new PullsRepository(db).listFiles(prId)` (`pulls/repository.ts:154`);
       - `llm` → `this.llm`; `estimate` → `this.estimateCost`; `parseDiff` → `parseUnifiedDiff`;
       - `schedule` → fire-and-forget with log; `now` → `() => new Date()`.
     - `AgentsServiceDeps.deleteEvalData`: `delete()` checks `getById`, then `deleteEvalData`, then `deleteById` (AC-62).
     - Register `evalPipeline` in `modules/index.ts`.
   - Acceptance: route tests green with `fakeAuth`; `pnpm lint` ring rules green.
   - Verify: `cd server && pnpm exec vitest run test/eval-routes.test.ts test/agents-delete-eval.test.ts test/routes-smoke.test.ts` · `pnpm typecheck` · `pnpm lint`
10. **Seed fixture and seed** — covers: AC-34, AC-64, AC-39 (fixture)
    - Owner: implementer · Lane: L1
    - Files: `server/src/db/seed-evals.ts` (new), `server/src/db/seed.ts`, `server/src/db/seed-prompts.ts` (only if the check fails); tests: `server/test/eval-seed.test.ts` (new), `server/test/eval-sensitivity.test.ts` (new); written first under lite
    - Change:
      - `seed-evals.ts` (pure): `SEED_EVAL_AGENT = 'Security Reviewer'`; `SEED_EVAL_V1_PROMPT` (a shorter baseline variant); ≥8 cases (≥5 `must_find`, ≥3 `must_not_flag`, ≥1 empty), whose diffs are full git diffs with headers and only obviously fake secrets (e.g. `sk_test_FAKE_DO_NOT_USE_…`); canned findings per case for the two seeded runs; `planSeedEval({hasVersionRows, caseCount}) → {versions, cases, runs}` (Q2).
      - `seed.ts`: for the chosen agent, when it has no `agent_versions` rows, insert v1 (baseline) and v2 (current prompt) and set `agents.version = 2`. Insert cases and the dataset version only when it has 0 cases. Insert 2 `done` runs (agent versions 1 and 2, scored by `eval/helpers.ts` from the canned findings, no model) only in the pass that created the versions; otherwise log a skip.
      - If `SECURITY_REVIEWER_PROMPT` ≠ `docs/agent-prompts/security-reviewer.md` (frontmatter stripped, CRLF normalised), regenerate the literal with the script method in `server/INSIGHTS.md` 2026-11-26.
    - Acceptance: `eval-seed.test.ts` green.
    - Verify: `cd server && pnpm exec vitest run test/eval-seed.test.ts test/eval-sensitivity.test.ts` · `pnpm typecheck`
11. **`verify:l06` script and server tests** — covers: AC-35..39, AC-41
    - Owner: implementer · Lane: L1
    - Files: `server/package.json` (script only); tests: `server/test/eval-contract-identity.test.ts` (new), `server/test/eval.it.test.ts` (new); the `verify:l06` script lists the test files written in steps 5, 7–10 plus `eval-contract-identity.test.ts`
    - Change: add `"verify:l06": "vitest run test/eval-helpers.test.ts test/eval-service.test.ts test/eval-routes.test.ts test/eval-contract-identity.test.ts test/eval-sensitivity.test.ts test/eval-seed.test.ts test/agents-delete-eval.test.ts"` (explicit files, no `*.it.test.ts`, no excludes).
    - Acceptance: the script passes with Docker stopped, except `eval-contract-identity` (red until L2; see Risks).
    - Verify: `cd server && pnpm verify:l06` · `pnpm typecheck` · `pnpm lint`
12. **Eval contract (client copy) and barrel line** — covers: AC-38
    - Owner: implementer · Lane: L2 (starts after L1)
    - Files: `client/src/vendor/shared/contracts/eval.ts` (new, byte copy of L1's file, same EOL), `client/src/vendor/shared/index.ts`
    - Change: copy byte for byte; add one barrel line.
    - Acceptance: `server/test/eval-contract-identity.test.ts` green.
    - Verify: `cd server && pnpm exec vitest run test/eval-contract-identity.test.ts` · `cd client && pnpm typecheck`
13. **Promote `lineDiff`** — covers: AC-30 (prompt diff)
    - Owner: implementer · Lane: L2
    - Files: `client/src/lib/line-diff.ts` (new), `client/src/lib/line-diff.test.ts` (new, moved cases), `SkillEditor/helpers.ts`, `SkillEditor/constants.ts`, `SkillEditor/helpers.test.ts`, `VersionDiffModal/VersionDiffModal.tsx`, `VersionDiffModal/styles.ts`
    - Change: move `lineDiff`, `isSameText`, `DiffLine`, `MAX_DIFF_CELLS`; update the imports; move the `lineDiff` test cases unchanged.
    - Acceptance: SkillEditor tests green.
    - Verify: `cd client && pnpm exec vitest run src/lib/line-diff.test.ts src/app/skills` · `pnpm typecheck`
14. **Data layer** — covers: AC-1, AC-4, AC-8, AC-9, AC-14, AC-26, AC-29, AC-30, AC-32
    - Owner: implementer · Lane: L2
    - Files: `client/src/lib/hooks/keys.ts`, `client/src/lib/hooks/eval.ts` (new), `client/src/lib/hooks/index.ts`, `client/src/lib/hooks/agents.ts`
    - Change:
      - `evalKeys` = {all, cases(agentId), runs(agentId), run(runId), draft(findingId)}.
      - Hooks: `useEvalCaseDraft`, `useEvalCases`, `useCreateEvalCase`, `useUpdateEvalCase`, `useDeleteEvalCase` (invalidate cases and runs; `silentError` for modal saves), `useStartEvalRun`, `useEvalRuns` (`refetchInterval` from the `EvalsTab` helper rule: 2000 while any run is active), `useEvalRun`.
      - `useDeleteAgent` removes the `evalKeys` caches for that agent.
    - Acceptance: typecheck; `keys.test.ts` prefix case green.
    - Verify: `cd client && pnpm exec vitest run src/lib/hooks/keys.test.ts` · `pnpm typecheck`
15. **i18n strings** — covers: AC-3, AC-33
    - Owner: implementer · Lane: L2
    - Files: `client/messages/en/prReview.json` (`finding.turnIntoEvalCase`, `finding.turnIntoEvalCaseDisabled`), `client/messages/en/eval.json` (new `caseModal`, `evalsTab` keys; existing keys kept), `client/messages/en/agents.json` (`editor.tabs.evals`)
    - Change: add the keys for every string of steps 16–17, including the loading, empty and error states.
    - Acceptance: no MISSING_MESSAGE in the step 16–17 tests.
    - Verify: covered by step 16–17 tests
16. **Turn into eval case: card action, context, modal** — covers: AC-1..13, AC-63, AC-33
    - Owner: implementer · Lane: L2
    - Files: `client/src/components/finding-card/eval-case-action.tsx` (new), `FindingCard.tsx`, `finding-card/index.ts`, `client/src/components/eval-case-modal/*` (new), `PrDetailView/PrDetailView.tsx`
    - Change:
      - The context exposes `openEvalCase(finding)`.
      - FindingCard renders a third button next to Accept/Dismiss whenever it renders them. It is disabled with a tooltip unless `accepted_at || dismissed_at` (AC-3), and calls the context.
      - `PrDetailView` wraps the tabs in the provider and mounts `EvalCaseModal`.
      - The modal loads the draft and shows its notices (AC-6, AC-11). An owner select is required when `owner_agent_id` is null (AC-5); a `must_not_flag` item needs a confirm checkbox (AC-2); there are Diff and PR meta inputs, an expectation JSON textarea and notes.
      - Save calls create or update. A 400 maps `details.fields` to field errors (AC-7), a 409 `{field:'name'}` to a Name error (AC-10); other failures keep every field and show the error (AC-13).
      - The same modal edits an existing case from the Evals tab (AC-8).
      - Text is shown as plain text in a dialog with focus handling and Escape.
    - Acceptance: modal and card tests green.
    - Verify: `cd client && pnpm exec vitest run src/components/finding-card src/components/eval-case-modal "src/app/repos/[repoId]/pulls/[number]/_components"` · `pnpm typecheck` · `pnpm lint`
17. **AgentEditor Evals tab** — covers: AC-9, AC-26..33
    - Owner: implementer · Lane: L2
    - Files: `AgentEditor/constants.ts`, `AgentEditor/AgentEditor.tsx`, `AgentDetailView/constants.ts`, `AgentDetailView/helpers.test.ts`, `AgentEditor/_components/EvalsTab/**` (new)
    - Change:
      - Add the `evals` tab.
      - Pure rules in `helpers.ts`: `latestCountedRuns`, `metricDeltas`, `formatMetric` ("n/a"), `resultLine`, `lastStatusLabel`, `pollInterval`, `finishedRuns(prev, next)`.
      - The UI:
        - Run button, with progress "k/N cases" (aria-live) and a `notify` toast when a run leaves an active state.
        - MetricTiles with signed deltas.
        - CaseList with result line, badge, status, edit (opens the modal) and delete (`confirm-dialog`).
        - RunHistory with checkboxes, Compare enabled at exactly 2, and cost via `formatUsd`, "—" when `null`.
        - CompareView: metrics, cost Δ, versions, models, the AC-31 warning, and the prompt diff via `lineDiff` from the two `useEvalRun` details.
        - CaseResultView: expected vs actual, matches, dropped with reason.
        - Loading, empty and error states.
    - Acceptance: Evals tab tests green.
    - Verify: `cd client && pnpm exec vitest run "src/app/agents/[id]"` · `pnpm typecheck` · `pnpm lint`
18. **Apply the migration and seed** — covers: AC-34, AC-64 (on the dev DB)
    - Owner: user · Lane: — (after L1; parallel to L2)
    - Command: `cd server && pnpm db:migrate && pnpm db:seed`
    - Acceptance: the seed log shows the eval seed for Security Reviewer (or a logged skip on a re-run).
19. **Full verification plus `verify:l06`** — covers: AC-35 and every test row
    - Owner: main session · Lane: — (after L1 and L2)
    - Command: `scripts/verify.sh --full`, then `cd server && pnpm verify:l06`
    - Acceptance: both summaries green; `eval.it.test.ts` runs if Docker is up, else skipped.
20. **Manual real-model check** — covers: AC-40
    - Owner: user · Lane: — (after 18–19; needs an API key and the app running)
    - Change: on the seeded Security Reviewer, run eval with the baseline (v2) prompt, then a modified prompt, then a deliberately bad prompt, each via an agent edit + Run eval. Note each run's recall, precision, citation accuracy, pass, cost, model and date.
    - Acceptance: at least one metric changes visibly; the numbers are handed to step 21.
21. **Eval pipeline doc** — covers: AC-40 record, matching limitations, SI1 limitation
    - Owner: doc-writer (run by the main session in lite step 4 because Scope lists `server/docs/**`) · Lane: —
    - Files: `server/docs/eval-pipeline.md` (new), `server/docs/README.md` (row)
    - Change: data flow, metric definitions and limitations, the routes, `verify:l06`, and the step 20 table (three runs, model, date).
    - Acceptance: doc plus index row present.

## Lanes
| Lane | Package | Steps | Starts after | Why independent |
|------|---------|-------|--------------|-----------------|
| L1 | `server/` | 2, 3, 4, 5, 6, 7, 8, 9, 10, 11 | step 1 | Contract, schema, API, seed and server tests: everything the client consumes |
| L2 | `client/` | 12, 13, 14, 15, 16, 17 | L1 | Needs L1's contract file (byte copy) and routes; shares no file with L1 |

Steps 1, 18, 19, 20 and 21 are outside the lanes (user, main session, doc-writer).

## AC traceability
| AC | Steps | Tests | Note |
|----|-------|-------|------|
| AC-1 | 7, 14, 16 | `eval-service.test.ts`, `EvalCaseModal.test.tsx` | headers added to the patch |
| AC-2 | 7, 16 | `eval-service.test.ts`, `EvalCaseModal.test.tsx` | confirm checkbox |
| AC-3 | 15, 16 | `FindingCard.test.tsx` | |
| AC-4 | 3, 6, 7 | `eval-service.test.ts`, `eval.it.test.ts` | transaction on the DB |
| AC-5 | 7, 16 | `eval-service.test.ts`, `EvalCaseModal.test.tsx` | deleted agent → null |
| AC-6 | 5, 7, 16 | `eval-helpers.test.ts`, `eval-service.test.ts`, `EvalCaseModal.test.tsx` | |
| AC-7 | 5, 7, 16 | `eval-helpers.test.ts`, `eval-routes.test.ts`, `EvalCaseModal.test.tsx` | |
| AC-8 | 6, 7, 16, 17 | `eval-service.test.ts`, `eval.it.test.ts`, `EvalsTab.test.tsx` | |
| AC-9 | 6, 7, 17 | `eval-service.test.ts`, `eval.it.test.ts`, `EvalsTab.test.tsx` | results kept |
| AC-10 | 3, 6, 7, 16 | `eval-service.test.ts`, `eval-routes.test.ts`, `eval.it.test.ts`, `EvalCaseModal.test.tsx` | |
| AC-11 | 7, 16 | `eval-service.test.ts`, `EvalCaseModal.test.tsx` | |
| AC-12 | 3, 6, 7 | `eval-service.test.ts`, `eval.it.test.ts` | |
| AC-13 | 16 | `EvalCaseModal.test.tsx` | |
| AC-63 | 16 | `FindingCard.test.tsx`, `FindingsPanel.test.tsx`, `DiffTab.test.tsx` | |
| AC-14 | 2, 6, 8, 9 | `eval-service.test.ts`, `eval-routes.test.ts` | |
| AC-15 | 4, 5, 8 | `eval-service.test.ts` | asserts on `MockLLMProvider.calls` |
| AC-16 | 6, 8 | `eval-service.test.ts`, `eval.it.test.ts` | |
| AC-17 | 5 | `eval-helpers.test.ts` | |
| AC-18 | 5, 6, 8 | `eval-service.test.ts`, `eval.it.test.ts` | |
| AC-19 | 5, 8 | `eval-helpers.test.ts`, `eval-service.test.ts` | |
| AC-20 | 8 | `eval-service.test.ts` | |
| AC-21 | 8, 9 | `eval-service.test.ts`, `eval-routes.test.ts` | |
| AC-22 | 3, 6, 8, 9 | `eval-service.test.ts`, `eval-routes.test.ts`, `eval.it.test.ts` | |
| AC-23 | 5, 8, 9 | `eval-service.test.ts`, `eval-routes.test.ts` | |
| AC-24 | 5, 6, 8 | `eval-helpers.test.ts`, `eval-service.test.ts` | SI1 limitation |
| AC-25 | 5, 8, 17 | `eval-helpers.test.ts`, `eval-service.test.ts`, `EvalsTab/helpers.test.ts` | |
| AC-62 | 6, 9 | `agents-delete-eval.test.ts`, `eval.it.test.ts` | |
| AC-26 | 14, 17 | `EvalsTab/helpers.test.ts`, `EvalsTab.test.tsx` | |
| AC-27 | 17 | `EvalsTab/helpers.test.ts`, `EvalsTab.test.tsx` | |
| AC-28 | 6, 7, 17 | `eval-service.test.ts`, `EvalsTab.test.tsx` | |
| AC-29 | 17 | `EvalsTab.test.tsx` | |
| AC-30 | 13, 17 | `line-diff.test.ts`, `EvalsTab.test.tsx` | |
| AC-31 | 17 | `EvalsTab.test.tsx` | |
| AC-32 | 17 | `EvalsTab.test.tsx` | |
| AC-33 | 15, 16, 17 | `EvalsTab.test.tsx`, `EvalCaseModal.test.tsx` | |
| AC-34 | 10, 18 | `eval-seed.test.ts` | |
| AC-64 | 10, 18 | `eval-seed.test.ts` | |
| AC-35 | 11, 19 | `pnpm verify:l06` run in step 19 | |
| AC-36 | 5 | `eval-helpers.test.ts` | |
| AC-37 | 8 | `eval-service.test.ts` | |
| AC-38 | 2, 12 | `eval-contract-identity.test.ts` | |
| AC-39 | 10 | `eval-sensitivity.test.ts` | |
| AC-40 | 20, 21 | manual run, recorded in `server/docs/eval-pipeline.md` | |
| AC-41 | 11 | `eval.it.test.ts` | skipped without Docker |

## Tests
Under `/sdd-run-lite`, the lane implementer writes each step's new test files (named in that step's Files line) before its code, from the AC text; rows marked `test-writer` below are written by the L1/L2 implementer in lite. Server test files by step: 5 → `eval-helpers.test.ts`; 7–8 → `helpers/eval-fakes.ts`, `eval-service.test.ts`; 9 → `eval-routes.test.ts`, `agents-delete-eval.test.ts`; 10 → `eval-seed.test.ts`, `eval-sensitivity.test.ts`; 11 → `eval-contract-identity.test.ts`, `eval.it.test.ts`.

| Owner | Path | What it pins |
|-------|------|--------------|
| implementer | `server/test/skills-helpers.test.ts`, `server/test/conventions.it.test.ts` (existing) | Import path change only; assertions unchanged |
| implementer | `client/src/app/skills/_components/SkillEditor/helpers.test.ts` (existing) | `lineDiff` cases moved out; the rest unchanged |
| implementer | `server/test/routes-smoke.test.ts`, `agents-versions.it.test.ts`, `reviews.it.test.ts` (existing) | Run unchanged (registration, agent delete, executor import move) |
| test-writer | `server/test/eval-helpers.test.ts` (new) | AC-36 (overlap, partial overlap, missing `end_line`, reversed range, other file and disjoint lines not matched; a `must_not_flag` hit lowers precision and fails the case); one-to-one ties; AC-17 (spy provider never called); AC-19, AC-24 (fixed clock), AC-25, AC-6/AC-7 citability, `wrapFilePatch` |
| test-writer | `server/test/helpers/eval-fakes.ts` (new) | In-memory `EvalStore` (conditional writes, version bump, active-run conflict) and builders |
| test-writer | `server/test/eval-service.test.ts` (new) | AC-37 (edit and delete after start leave inputs and results unchanged); AC-1, 2, 4, 5, 7–12, 14–16, 18–24, 28; AC-15 via `MockLLMProvider.calls` (system prompt, `EVAL_TASK_LINE`, fenced `pr-description`, no repo-intel); AC-20 via `vi.spyOn(llm,'completeStructured')` rejecting once; abort when the run is swept mid-execution |
| test-writer | `server/test/eval-routes.test.ts` (new) | `app.inject` with `overrides.evalService` + `fakeAuth`: 202 body, 400 (unknown field, `case_id`, no cases, >50, AC-7 details), 409 `error.details` (`{field:'name'}`, `{active_run_id}`), 404 cross-workspace |
| test-writer | `server/test/agents-delete-eval.test.ts` (new) | AC-62: `AgentsService.delete` calls `deleteEvalData` for an existing agent and not for an unknown one |
| test-writer | `server/test/eval-contract-identity.test.ts` (new) | AC-38: `eval.ts` byte-identical in the two `vendor/shared` copies (that file only) |
| test-writer | `server/test/eval-sensitivity.test.ts` (new) | AC-39: the `seed-evals` case set run three times with a prompt-dependent fake (spy on `completeStructured` reading the system prompt); recall and/or precision lower for the bad prompt; at least one metric differs for the modified prompt |
| test-writer | `server/test/eval-seed.test.ts` (new) | AC-34 counts and kinds, every item citable (AC-7), no real-looking secrets; AC-64 `planSeedEval` branches and v2 prompt === `docs/agent-prompts/security-reviewer.md` (frontmatter stripped, EOL normalised) |
| test-writer | `server/test/eval.it.test.ts` (new) | AC-41 (skipped when `!dockerAvailable()`): migrations applied, case and run routes end to end with a fake LLM; AC-4 version bump, AC-9 results kept, AC-16, AC-22 (two concurrent starts → one 202 + one 409), AC-62 cleanup |
| test-writer | `client/src/lib/line-diff.test.ts` (new, moved) | AC-30 diff basis |
| test-writer | `client/src/lib/hooks/keys.test.ts` (new case) | `evalKeys` prefixes |
| test-writer | `client/src/components/finding-card/FindingCard.test.tsx` (new cases) | AC-3 disabled + tooltip; enabled for accepted/dismissed; calls the context |
| test-writer | `client/src/components/eval-case-modal/EvalCaseModal.test.tsx`, `helpers.test.ts` (new) | AC-1, 2, 5, 6, 7, 10, 11, 13, 33 |
| test-writer | `FindingsPanel.test.tsx`, `DiffTab.test.tsx` (new cases) | AC-63: action offered in both places that offer Accept/Dismiss |
| test-writer | `client/src/app/agents/[id]/_components/AgentEditor/_components/EvalsTab/helpers.test.ts`, `EvalsTab.test.tsx` (new); `AgentDetailView/helpers.test.ts` (new case) | AC-25–33, AC-9 delete, AC-8 edit opens the modal; `?tab=evals` resolves |
| user | manual run (step 20) | AC-40 |

- Final run per touched package (step 19): `scripts/verify.sh --full` covers `pnpm test` · `pnpm typecheck` · `pnpm lint` in `server/` and `client/`, then `cd server && pnpm verify:l06`.

## After implementation
- Lite (`/sdd-run-lite`): one `reviewer` checks ACs, tests and architecture against the start commit, with up to 2 implementer fix rounds (`Pipeline: lite`). The main session then sets the spec to `implemented` with the reviewer's AC map and runs doc-writer for `server/docs/**` (step 21).
- The executor records insights at the end (`engineering-insights`).
- The user then runs `/workflow-retro deep label:lite-eval-pipeline`, `/security-review` and `/pr-self-review` before any PR.

## Risks & open questions
- **SI1 (waived, known limitation):** AC-24 measures 30 min from creation. A 50-case full run can take longer (~47 s per case, `reviewer-core/INSIGHTS.md` 2026-12-02). A read or start after 30 min then marks it `failed`/"interrupted". The executor's conditional writes stop it without corrupting the row, but its remaining cases are lost and a new run is allowed. Recorded in `server/docs/eval-pipeline.md`.
- **Cost of errored cases:** non-`StructuredOutputError` provider failures report no tokens. The case stores cost `null` (unknown), which makes the run's total cost `null` (AC-25) even when a real spend happened and was not reported.
- **AC-38 test ordering:** `eval-contract-identity.test.ts` is red after L1 alone and only goes green after L2 step 12. In the lite flow, `verify.sh --full` runs after both lanes, so L1's own report should note it as expected.
- **Draft diffs:** `pr_files.patch` is often missing (GitHub truncation, files only in the clone diff, `server/INSIGHTS.md` 2026-11-29). AC-6's paste fallback will be common. A hunk line starting with `+++ ` or `--- ` (content like `++ x`) is misread by the minimal parser (`diff-parser.ts:39-45`); this is an existing parser limitation and is not fixed here.
- **Seed prompt:** if `SECURITY_REVIEWER_PROMPT` drifted from its doc, step 10 regenerates it, which also changes live reviews of fresh seeds (intended by AC-64).
- **PG error mapping:** detecting `23505` needs the constraint name through Drizzle's wrapped postgres error (`err.cause?.code` / `constraint_name`). This is pinned only by `eval.it.test.ts` (Docker).
- **Precision and noise:** an incomplete dataset makes precision pessimistic, and one trial per case can make small deltas noise. Both are documented limitations (spec Q15).
- **Agent deleted mid-run:** the run rows disappear and the executor's next conditional write returns `false`, so it stops quietly (IMP8). Nothing is shown to the user, by design.
- Non-blocking spec open questions (SPEC-03 *Open questions*, all "default taken"). The plan follows each default as written:
  - Q4 — scoring lives in a pure domain function in the server eval module, not in reviewer-core → `server/src/modules/eval/helpers.ts` (step 5); affects placement only (AC-17, AC-36).
  - Q5 — the frozen diff is the finding file's `pr_files.patch` only (wrapped with git headers), with a manual paste as fallback → steps 7, 16; AC-1, AC-6.
  - Q6 — eval context = system prompt, model, strategy, skills, the fixed `EVAL_TASK_LINE`, and PR title/body through the fenced `prDescription`; no repo-intel, intent or project context → step 8; AC-15.
  - Q7 — version identity = agent version + skill id→version list + model + full snapshot; per-owner integer dataset version in `eval_datasets`, bumped in the same transaction as each case create, edit or delete → steps 3, 6, 7, 8; AC-4, AC-8, AC-9, AC-14.
  - Q9 — seed fixture with ≥ 8 cases on one built-in agent (Security Reviewer, the user's choice) and 2 seeded runs on agent versions 1 and 2 → step 10; AC-34, AC-64.
  - Q13 — case names unique per owner, case-sensitive after trim (409 `{field:'name'}` in `error.details`); edit covers name, diff, PR meta, expectation and notes → steps 3, 6, 7, 16; AC-8, AC-10.
  - Q14 — compare only within one owner; runs always use the current config (no replay of past versions) → steps 8, 17; AC-30, Non-goals.
  - Q15 — one trial per case; small deltas may be model noise (documented in `server/docs/eval-pipeline.md`) → steps 8, 20, 21; AC-39, AC-40.
  - Q17 — no cancel; 50-case cap; 30-minute interrupt applied on read and on run start (SI1 limitation above); one active run per owner enforced by the partial unique index; the run executes in process after the 202; no USD cap; run cost `null` if any case cost is unknown → steps 3, 5, 6, 8; AC-22 to AC-25.
  - Q18 — progress by polling every ≤ 2 s (`refetchInterval` 2000 while a run is active), no SSE → steps 14, 17; AC-26.
  - Q20 — cases are independent of later finding changes (`source_finding_id` with no FK); a duplicate from the same finding is allowed with a warning → steps 3, 7, 16; AC-11, AC-12.
  - Q21 — expectation item schema and empty-list semantics as in *Definitions* (missing `end_line` = `start_line`, reversed range swapped; an empty list passes iff zero kept findings) → steps 2, 5; AC-7, AC-17.
  - Q3 — deleting an agent deletes its cases, runs, results and dataset version (injected `deleteEvalData`); deleting a case keeps its past results (`eval_case_results.case_id` has no FK) → steps 3, 6, 7, 9; AC-9, AC-62.

Self-check: lanes ok · scope ok · ACs 44/44 · review ids 15/15 (SI1, Q1–Q6, IMP1–IMP8). Q3 is accounted for even though it was a seed-choice question. The cost-null decision is recorded too.
