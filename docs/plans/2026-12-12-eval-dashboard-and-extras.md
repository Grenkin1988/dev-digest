# Development Plan: Eval Dashboard and extras (L06, P1 + P2)

Status: approved
Plan audit: ready for approval · 2026-12-12 · re-plans 1/2 (2 minor plan gaps found, both fixed)

Suggested file: `docs/plans/2026-12-12-eval-dashboard-and-extras.md`
Spec: `specs/SPEC-04-eval-dashboard-and-extras.md` (approved, revised; AC-42..61, AC-65..70)
Execution mode: multi-agent, run with `/sdd-run-lite` (the lane implementer writes each step's tests first, then the code; one `reviewer`; `scripts/verify.sh --full` from the main session). Chosen by the user in review.

## Goal
The user gets:
- an "Eval Dashboard" sidebar item;
- an `/eval` overview: one card per agent that has cases, "Run all agents", and the 20 newest agent-owned runs;
- a per-agent dashboard at `/eval/[agentId]`: range filter, tiles with deltas and sparklines, an accessible trend chart with dataset-change markers, a drop-alert banner, and the runs table with Compare;
- "Promote vN" in Compare;
- case modal extras: Files tab, JSON validity, "Finding skeleton", last result, "Run case", "Run on save";
- hand-written cases;
- an Evals tab in the Skill editor that runs on a host agent;
- at least 2 more `unit-testing` cases in the `evals/` harness.

Single-case runs never count toward metrics.

## Context read
- `AGENTS.md`, `server/AGENTS.md`, `client/AGENTS.md`:
  - modules are registered statically, and relative ESM imports keep `.js`;
  - data flows only through `lib/hooks/*`, and UI text goes through next-intl;
  - the do-not-touch paths apply, and migrations are not applied on boot.
- `server/INSIGHTS.md`, top 3:
  1. Any ZodError becomes 422, so a 400 needs a loose route body or query plus a service `safeParse` (2026-12-05; pattern at `server/src/modules/eval/routes.ts:33` `LooseBody`).
  2. Every eval executor write is conditional on `status IN ('queued','running')`. "One active run per owner" is the partial unique index `eval_suite_runs_active_uq` (2026-12-12, `server/src/db/schema/eval.ts:118`).
  3. Services take narrow deps built in `platform/container.ts`. Another module's data comes in as an injected function (`container.ts:193` `deleteEvalData`).
- `client/INSIGHTS.md`, top 3:
  1. Runtime Zod values come only from `@devdigest/shared/contracts/eval`, never from the barrel, because webpack breaks on `.js` (2026-12-12, `client/src/components/eval-case-modal/helpers.ts:5`).
  2. A test that mocks `@/lib/hooks/eval` must spread `importOriginal()`, because the pure poll rules live there (2026-12-12, `EvalsTab.test.tsx:19`).
  3. Use `meta.silentError` for inline errors, `fireEvent` (no user-event package), `NextIntlClientProvider` with a `now`, and a native `<textarea aria-label>` for labelled inputs (2026-12-05, 2026-12-12).
- Docs and specs:
  - `server/docs/eval-pipeline.md` (the SPEC-03 record) gets a SPEC-04 section.
  - `client/docs/README.md`: nothing relevant.
  - `specs/SPEC-03-eval-pipeline.md`: the counted-run definition, the AC-7 citability rule and the reserved starter names (`EvalDashboard`, `EvalTrendPoint`, …).
- `docs/plans/2026-12-11-eval-pipeline.md`: the SPEC-03 plan this one extends (same module, fakes and lane split).
- Requirements Reviews, pass 1 and pass 2 (ids SI1..SI10, Q1..Q11, IMP1..IMP11).

## Review outcomes
| Id | Outcome | Effect on the plan |
|----|---------|--------------------|
| SI1 | spec updated (authorized exceptions: both `contracts/eval.ts`, `vendor/ui/nav.ts`) | Gate step 1; contract edits in steps 2 and 11, nav in step 11 |
| SI2 | spec updated (`too_many_cases`) | Step 6 run-all skip reasons |
| SI3 | spec updated (newest earlier same-dataset counted run, not range-limited) | Step 4 `dropAlerts` |
| SI4 | spec updated (AC-66: 1–365, default 30; UI 7/30/90) | Steps 4, 6, 7, 19 |
| SI5 | spec updated (10 points, 20 rows, AC-70 "n/a"/"never run") | Steps 4, 6, 18 |
| SI6 | spec updated (AC-55/58/59/68) | Steps 5, 15, 20 |
| SI7 | spec updated (Promote copies 7 config fields; name, description and links stay) | Steps 8, 17 |
| SI8 | spec updated (AC-67) | Step 15 |
| SI9 | spec updated ("each new case") | Step 21 |
| SI10 | spec updated (agent-owned runs of both scopes; skill runs excluded) | Steps 3, 6, 18 |
| Q1 | One plan, one PR for all of SPEC-04, including AC-61 | Single plan; the `evals/` work is a main-session step outside the lanes |
| Q2 | `/eval/[agentId]` | Step 19 route folder |
| Q3 | `POST /agents/:id/versions/:version/promote` | Step 8 |
| Q4 | Client mirror of the AC-7 check; the server stays final | Step 15 `diff-files.ts` |
| Q5 | App-owned SVG trend chart with focusable points | Step 19 `TrendChart` |
| Q6 | Run all starts every eligible run at once | Step 6: all `insertRun` calls first, then `schedule` each |
| Q7 | Host agent stored in the run snapshot | Step 3 (`EvalRunSnapshot` gets optional host fields, no column); the DTO exposes `host_agent_id` read from the snapshot |
| Q8 | Host selector in the Skill Evals tab | Step 20 |
| Q9 / AC-69 | Run on save + 409: the case stays saved, the modal closes, a toast is shown | Step 15 |
| Q10 | (a) `agent_version` = host version; `skill_versions` = `[{skill_id, version}]`; host id, host version and skill version also go in the snapshot | Steps 3, 5 |
| Q11 | (a) A disabled host agent may host a run | Step 5 (no `enabled` check) |
| IMP1 | accepted: no migration | No `db:migrate` gate; step 3 checks that `pnpm db:generate` reports no schema change |
| IMP2 | accepted: one coordinated contract edit, byte copy, identity test | Steps 2, 11 |
| IMP3 | accepted: service, routes and hooks generalised by `OwnerRef` | Steps 3, 5, 13 |
| IMP4 / IMP11 | accepted: `AgentsRepository.promoteFromVersion` in one transaction, always bumps the version | Step 8 |
| IMP5 | accepted: reusable eval UI promoted to `client/src/components/eval/` | Step 12 (pure move) |
| IMP6 | accepted: vendor `Sparkline` for cards and tiles | Steps 18, 19 |
| IMP7 | accepted: workspace-wide interrupted sweep on dashboard reads and before Run all | Steps 3, 6 |
| IMP8 | accepted: pure server `eval/dashboard.ts`; threshold compared on values rounded to 1e-9 | Step 4 |
| IMP9 | accepted: security checks (case owned, host in workspace, version read only after the agent check, plain-text rendering) | Steps 5, 7, 8, 15 |
| IMP10 | accepted: one pure client diff module | Step 15 |
| AUD1 | fixed | Constraints "Range" now cites `server/src/modules/eval/ports.ts:179` (`now`); Context read cites `server/src/modules/eval/routes.ts:33` (`LooseBody`) |
| AUD2 | fixed | The shared eval UI path is `client/src/components/eval/` throughout (Review outcomes, Scope, Constraints, Steps 12–20, AC traceability, Tests) |

## Scope
| Path | New / modify | Owner (lane) | Why |
|------|--------------|--------------|-----|
| `server/src/vendor/shared/contracts/eval.ts` | modify (gate) | implementer L1 | New and changed schemas (step 2) |
| `server/src/db/schema/eval.ts` | modify (TS type only) | implementer L1 | `EvalRunSnapshot` optional host/skill fields (Q7, Q10); no SQL change |
| `server/src/modules/eval/constants.ts` | modify | implementer L1 | Dashboard constants, `SKILL_OWNER` |
| `server/src/modules/eval/dashboard.ts` | new | implementer L1 | Pure counted-run, trend, marker, alert, card and range logic (IMP8) |
| `server/src/modules/eval/helpers.ts` | modify | implementer L1 | `toRunDto` adds `host_agent_id`; `toSnapshotSkill` reused |
| `server/src/modules/eval/ports.ts` | modify | implementer L1 | New store methods, `NewRun.scope`, `CaseLastResult` cost/duration, `EvalDeps.getSkill/listAgents` |
| `server/src/modules/eval/repository.ts` | modify | implementer L1 | `scope` from the input, new intent-named methods |
| `server/src/modules/eval/service.ts` | modify | implementer L1 | Owner-generic methods, single-case, skill runs, overview, dashboard, run-all |
| `server/src/modules/eval/routes.ts` | modify | implementer L1 | New and changed routes |
| `server/src/platform/container.ts` | modify | implementer L1 | `getSkill` and `listAgents` deps; skills `deleteEvalData` |
| `server/src/modules/agents/repository.ts`, `service.ts`, `routes.ts` | modify | implementer L1 | Promote |
| `server/src/modules/skills/service.ts` | modify | implementer L1 | `deleteEvalData` dep (AC-60) |
| `server/package.json` | modify (script only) | implementer L1 | `verify:l06` lists the new hermetic files |
| `server/test/helpers/eval-fakes.ts` | modify | test-writer (lite: L1 implementer) | In-memory store for the new methods, fake skills and agents list |
| `server/test/eval-dashboard.test.ts` | new | test-writer (lite: L1) | Pure dashboard logic |
| `server/test/eval-service.test.ts` | modify (new cases) | test-writer (lite: L1) | Single-case, skill, overview, dashboard, run-all |
| `server/test/eval-routes.test.ts` | modify (new cases) | test-writer (lite: L1) | HTTP statuses of new and changed routes |
| `server/test/agents-promote.test.ts` | new | test-writer (lite: L1) | Promote service rules |
| `server/test/skills-delete-eval.test.ts` | new | test-writer (lite: L1) | AC-60 unit |
| `server/test/agents-versions.it.test.ts` | modify (new cases) | test-writer (lite: L1) | Promote on Postgres |
| `server/test/eval.it.test.ts` | modify (new cases) | test-writer (lite: L1) | New repository queries, skill owner delete, `single_case` scope |
| `server/test/eval-contract-identity.test.ts` | existing, run | implementer L1/L2 | AC-38 identity after both copies change |
| `server/docs/eval-pipeline.md` | modify | doc-writer (lite: main session after reviewer) | SPEC-04 section: dashboard, promote, single-case and skill runs |
| `client/src/vendor/shared/contracts/eval.ts` | modify (gate, byte copy) | implementer L2 | Identity with the server copy |
| `client/src/vendor/ui/nav.ts` | modify, 1 item (gate) | implementer L2 | AC-42 |
| `client/src/components/eval/` (`index.ts`, `helpers.ts`, `helpers.test.ts`, `constants.ts`, `styles.ts`, `EvalSuitePanel/`, `CaseList/`, `CompareView/`, `MetricTiles/`, `RunHistory/`, `RunResults/`) | new (moved from `app/agents/[id]/_components/AgentEditor/_components/EvalsTab/{helpers.ts,helpers.test.ts,constants.ts,_components/*}`) | implementer L2 | IMP5 shared eval UI |
| `client/src/components/eval/CompareView/CompareView.test.tsx` | new | test-writer (lite: L2) | AC-49, AC-50, AC-65 |
| `client/src/components/eval/EvalSuitePanel/EvalSuitePanel.test.tsx` | new | test-writer (lite: L2) | AC-55, AC-56, AC-57 list actions |
| `client/src/app/agents/[id]/_components/AgentEditor/_components/EvalsTab/` (`EvalsTab.tsx`, `EvalsTab.test.tsx`, `index.ts`; the moved files are deleted) | modify | implementer L2 | Thin wrapper over `EvalSuitePanel` |
| `client/src/lib/hooks/keys.ts`, `keys.test.ts` | modify | implementer L2 | Owner-keyed `evalKeys`, `overview`, `dashboard`, `agentKeys.versions` |
| `client/src/lib/hooks/eval.ts`, `index.ts` | modify | implementer L2 | Owner-generic hooks, new hooks |
| `client/src/lib/hooks/agents.ts` | modify | implementer L2 | `useAgentVersions`, `usePromoteAgentVersion`, `useDeleteAgent` key change |
| `client/src/lib/hooks/skills.ts` | modify | implementer L2 | `useDeleteSkill` drops the skill's eval caches |
| `client/messages/en/eval.json`, `client/messages/en/skills.json` | modify | implementer L2 | i18n |
| `client/src/components/eval-case-modal/` (`EvalCaseModal.tsx`, `_components/CaseForm.tsx`, new `_components/FilesTab.tsx`, new `_components/LastResult.tsx`, `helpers.ts`, new `diff-files.ts`, `styles.ts`, `index.ts`) | modify / new | implementer L2 | AC-51..55, 57, 67, 69 |
| `client/src/components/eval-case-modal/diff-files.test.ts` | new | test-writer (lite: L2) | AC-51, AC-52 |
| `client/src/components/eval-case-modal/helpers.test.ts`, `EvalCaseModal.test.tsx` | modify (new cases) | test-writer (lite: L2) | AC-52..55, 57, 67, 69 |
| `client/src/app/eval/page.tsx` | new | implementer L2 | `/eval` route |
| `client/src/app/eval/_components/EvalOverviewView/` (`EvalOverviewView.tsx`, `helpers.ts`, `styles.ts`, `index.ts`, `_components/AgentCard/`, `_components/RecentRunsTable/`) | new | implementer L2 | AC-43, AC-44, AC-70 |
| `client/src/app/eval/_components/EvalOverviewView/EvalOverviewView.test.tsx`, `helpers.test.ts` | new | test-writer (lite: L2) | AC-43, AC-44, AC-70 |
| `client/src/app/eval/[agentId]/page.tsx` | new | implementer L2 | Per-agent route |
| `client/src/app/eval/[agentId]/_components/AgentDashboardView/` (`AgentDashboardView.tsx`, `helpers.ts`, `styles.ts`, `index.ts`, `_components/DropAlert/`, `_components/RangeFilter/`) | new | implementer L2 | AC-45, AC-48 |
| `client/src/app/eval/[agentId]/_components/TrendChart/` (`TrendChart.tsx`, `helpers.ts`, `styles.ts`, `index.ts`) | new | implementer L2 | AC-45..47 |
| `client/src/app/eval/[agentId]/_components/AgentDashboardView/AgentDashboardView.test.tsx`, `helpers.test.ts`, `.../TrendChart/TrendChart.test.tsx`, `.../TrendChart/helpers.test.ts` | new | test-writer (lite: L2) | AC-45..48 |
| `client/src/app/skills/_components/SkillEditor/constants.ts`, `SkillEditor.tsx`, `helpers.test.ts` | modify | implementer L2 | Evals tab key |
| `client/src/app/skills/_components/SkillEditor/_components/EvalsTab/` (`SkillEvalsTab.tsx`, `helpers.ts`, `useDefaultHost.ts`, `styles.ts`, `index.ts`) | new | implementer L2 | AC-58, AC-59, AC-68 |
| `client/src/app/skills/_components/SkillEditor/_components/EvalsTab/SkillEvalsTab.test.tsx`, `helpers.test.ts` | new | test-writer (lite: L2) | AC-58, AC-59, AC-68 |
| `client/src/components/app-shell/helpers.test.ts` | modify (new case) | test-writer (lite: L2) | AC-42 |
| `evals/skills/unit-testing/unit-testing.cases.ts` | modify (append cases only) | main session | AC-61 |
| `evals/skills/unit-testing/fixtures/review-notifier.ts`, `fixtures/eval-run-store.ts` | new | main session | Fixture sources for the new cases |

## Out of scope
- SPEC-03 and SPEC-04 non-goals:
  - LLM-as-judge matching in the app, trials, cancel and SSE;
  - replay without promote, cross-agent compare, and Stats/CI tabs;
  - Promote for skills;
  - running `evals/` from the UI or storing its results in Postgres.
- Any DB migration or change to `server/src/db/migrations/` (IMP1).
- Changes to either `vendor/shared/index.ts` barrel (spec *Authorized exceptions*), and to any other `vendor/ui` file.
- New dependencies and reviewer-core changes.
- An e2e flow: not required by the spec; a later `e2e/specs/11-*.flow.json` is noted under Risks.
- Security review (`/security-review`) and `/pr-self-review`: they come after the run.

## UI & API map
```
Sidebar ▸ SKILLS LAB:  Skills · Agents · Conventions · [⚗ Eval Dashboard]   (active on /eval and /eval/*, AC-42)

/eval  (AC-43, AC-44, AC-70)
+----------------------------------------------------------------------------+
| Eval Dashboard                                         [▶ Run all agents]  |
| ✓ Started 2 runs. Skipped: Perf (no_cases), Legacy (disabled)   (status)   |
| +------------------------+ +------------------------+                      |
| | Security Reviewer      | | Test Quality           |                      |
| | [gpt-4o]  2 h ago      | | [sonnet]  never run    |                      |
| | Recall 82% ~~~~~       | | Recall n/a             |                      |
| | Precision 71% ~~~~     | | Precision n/a          |                      |
| | Citation 95% ~~~~~     | | Citation n/a           |                      |
| +------------------------+ +------------------------+                      |
| Recent runs (20 newest, agent-owned)                                       |
| agent             | scope        | status | ran at   | R   | P   | C         |
| Security Reviewer | single case  | done   | 10:02    | 100%| 100%| 100%      |
| Security Reviewer | full         | done   | 09:40    | 82% | 71% | 95%       |
+----------------------------------------------------------------------------+

/eval/<agentId>?days=30  (AC-45..48, AC-66)
+----------------------------------------------------------------------------+
| Agent [Security Reviewer ▾]          Range ( 7 d | •30 d | 90 d )          |
| ⚠ Alert: Recall dropped 4 pp in v5 (vs the earlier run on dataset v3)       |
| [Recall 82% ▲+3 pp ~~~] [Precision 71% ▼−4 pp ~~~] [Citation 95% = ~~~]     |
| Trend (counted runs in range)   ── recall ● ‒‒ precision ■ ·· citation ▲   |
| 100%|      ●──●                ┆                                           |
|  50%|  ●──●     ■──■──■        ┆ dataset v2 → v3                           |
|     +---------------------------------------------- ran at                 |
| ⚠ This range spans 2 dataset versions; scores across the line differ       |
|   [focus/hover a point] → tooltip: 12 Dec 09:40 · agent v5 · dataset v3 ·  |
|                            R 82% · P 71% · C 95%                           |
| Runs: ☐ ran at | scope | agent v | dataset v | model | R | P | C | status   |
|                                                         [Compare]          |
+----------------------------------------------------------------------------+

Compare with Promote  (AC-49, AC-50, AC-65)
+----------------------------------------------------------------------------+
| Compare                                   run A (v3)   run B (v5)   Δ      |
| Recall / Precision / Citation / Invalid / Pass / Cost rows ...              |
| [Promote v3]                              [Promote v5] disabled:            |
|                                             "v5 is already the current      |
|                                              version"                      |
| (legacy v1 run) [Promote v1] disabled: "version snapshot not found"         |
| System prompt diff (plain text, from each run's frozen snapshot)            |
+----------------------------------------------------------------------------+
 → click "Promote v3" → dialog:
   "Set Security Reviewer's config (provider, model, system prompt, output
    schema, strategy, CI fail-on, repo intel) to v3? This creates a new
    version. The agent's name, description and skill links stay unchanged."
                                                   [Cancel] [Promote]

Case modal  (AC-51..55, AC-57, AC-67, AC-69)
+----------------------------------------------------------------------------+
| Edit eval case / New eval case                                        [×]  |
| Name [__________________]                                                  |
| Last result: failed · expected 2, got 1 · 4.1 s · $0.003  (or "never run") |
| Input: ( Diff | Files | PR meta )                                          |
|   Files: src/auth.ts   +12 −3                                              |
|          src/db.ts      +4 −0          (read only, plain text)             |
| Expectation (JSON array)   ✓ Valid JSON | ✕ Not valid JSON: <reason>       |
|   [+ Finding skeleton]  (disabled: "The expectation must be a JSON array") |
|   [textarea]                                                               |
| Notes [....]                                                               |
| ☐ Run on save     [▶ Run case]                      [Cancel] [Save]       |
|   Save disabled: "Item 2: lines 40-44 are not in the diff of src/db.ts"    |
+----------------------------------------------------------------------------+

Skill editor ▸ Evals tab  (AC-58, AC-59, AC-68)
+----------------------------------------------------------------------------+
| [Config][Context][Preview][Stats][Versions][Evals]                         |
| Host agent [Test Quality Reviewer ▾]   [▶ Run all evals]  Pass 3/4         |
|   (no host: Run disabled, "Pick a host agent")   Running 2/4 cases…        |
| [+ New eval case]                                                          |
| case name           expected 1, got 1   passed      [▶] [✎] [🗑]          |
| Run history: ran at | scope (single case) | host v | skill v | status | ... |
| Results panel (expected vs actual, dropped + reason)  (no tiles/Compare)   |
+----------------------------------------------------------------------------+
```

| Method | Route | What it does, in plain words |
|--------|-------|------------------------------|
| GET | `/eval/overview` | Sweeps interrupted runs first. Returns one card per agent that has cases (latest counted metrics, last 10 counted runs for the sparklines) and the 20 newest agent-owned runs of both scopes. |
| GET | `/agents/:id/eval-dashboard?days=30` | Returns the tiles (latest and previous counted run), trend points in the last N days, where the dataset version changes, and the drop alerts. A bad `days` value gives 400. |
| POST | `/eval/run-all` | Starts one full run for each enabled agent that has 1–50 cases and no active run. Answers 202 with the started runs and the skipped agents with their reasons. |
| POST | `/agents/:id/eval-runs` | Changed: the body may carry `case_id` to run just that case (single-case run). An empty body is still a full run. |
| POST | `/agents/:id/versions/:version/promote` | Copies that stored version's 7 config fields onto the agent as a new version. Name, description and skill links stay. 400 for the current version, 404 when there is no snapshot. |
| GET | `/agents/:id/versions` | Existing. The client uses it to know which versions have a snapshot (AC-65). |
| GET | `/skills/:id/eval-cases` | Returns the skill's cases, each with its last result. |
| POST | `/skills/:id/eval-cases` | Creates a skill-owned case (same rules as agent cases). |
| POST | `/skills/:id/eval-runs` | Starts a skill run on a host agent: `{host_agent_id, case_id?}`. 400 without a host, 404 for an unknown skill or host, 409 when a run is active. |
| GET | `/skills/:id/eval-runs` | Returns the skill's run history, newest first. |
| PUT / DELETE / GET | `/eval-cases/:id`, `/eval-runs/:id` | Existing; they already work for any owner (`service.ts:114-142`, `:213`). |

## Constraints
- **Contract.**
  - Edits go only into `contracts/eval.ts` and are additive, except the spec's changed `EvalRunStart`.
  - The file imports only `zod`. The client file is a byte copy with the same EOL, and no barrel changes.
  - New names: `EvalSkillRunStart`, `EvalDashboardQuery`, `EvalOverviewCard`, `EvalOverviewRun`, `EvalOverview`, `EvalTrendPointDto`, `EvalDatasetChange`, `EvalDropAlert`, `EvalAgentDashboard`, `EvalRunAllSkipReason`, `EvalRunAllResponse`, `EvalSparkPoint`.
  - Never reuse `EvalDashboard|EvalTrendPoint|EvalCase|EvalRun|EvalCaseInput|EvalRunRecord|EvalRunResult|EvalPerTrace|EvalOwnerKind`.
  - Sources: spec *External contracts*, `specs/SPEC-03-eval-pipeline.md` (reserved names), `server/src/vendor/shared/index.ts:25`.
- **400, not 422.**
  - New bodies and the dashboard query are `z.unknown()` / loose at the route and `safeParse`d in the service.
  - A failure becomes `AppError('invalid_input', …, 400, { fields })`; an active run becomes 409 `{ active_run_id }`.
  - Sources: `server/INSIGHTS.md` 2026-12-05, `server/src/modules/eval/routes.ts:33`, `server/src/modules/eval/service.ts:147-153`, AC-66.
- **Counted run.**
  - A run counts when `scope === 'full'` and `status ∈ {done, partial}`. The rule lives on the server (`dashboard.ts`) and on the client (`isCountedRun`, today at `EvalsTab/helpers.ts:10`, moving to `client/src/components/eval/helpers.ts`).
  - Single-case and skill runs never reach cards, tiles, deltas, sparklines, trends or alerts.
  - Sources: AC-56, SPEC-03 *Definitions*.
- **Drop alert.**
  - Take the latest counted run L and the newest earlier counted run P with `P.dataset_version === L.dataset_version`, searched over all counted runs (not the range).
  - Raise one alert per metric when both values are non-null and `round((P − L) × 1e9) / 1e9 ≥ 0.02`.
  - The alert is `{metric, drop_points, agent_version: L.agent_version, previous_agent_version, dataset_version}`.
  - Sources: AC-48, IMP8.
- **Range.** `days` is an integer in 1..365, default 30; `since = now − days·86_400_000`. The clock is injected (`deps.now`, `server/src/modules/eval/ports.ts:179`). Source: AC-66.
- **Single-case run.**
  - `case_id` must belong to the route's owner and workspace; otherwise 400 `{fields:{case_id}}`.
  - The snapshot holds that one case, with `scope: 'single_case'` and `progress.total = 1`.
  - The same partial unique index keeps it to one active run per owner.
  - Sources: spec contract row, AC-55, AC-56, `server/src/modules/eval/repository.ts:194` (scope hardcoded today).
- **Skill run.**
  - `host_agent_id` is required (400). The host must be in the same workspace (404), and so must the skill (404).
  - No `enabled` check on the skill (AC-68) or on the host (Q11).
  - Config: the host's `systemPrompt`, `provider`, `model` and `strategy ?? defaultStrategy`, plus exactly this skill at its current version (`toSnapshotSkill`).
  - Stored: `agent_version` = the host version; `skill_versions = [{skill_id, version}]`; the snapshot gets `{hostAgentId, hostAgentVersion, skillId, skillVersion}`.
  - Sources: AC-59, Q10, `server/src/modules/eval/service.ts:169-170`.
- **Promote.**
  - `promoteFromVersion` runs in one transaction:
    1. `UPDATE agents SET provider, model, system_prompt, output_schema, strategy, ci_fail_on, repo_intel, version = version + 1 WHERE workspace_id AND id RETURNING`;
    2. insert into `agent_versions` (version = the new version), with the current skill ids read inside the same `tx`.
  - It never goes through `update()`, which uses `isConfigChange` (`server/src/modules/agents/helpers.ts:61`) and snapshots outside a transaction (`server/src/modules/agents/repository.ts:121-144`).
  - The service checks, in order:
    1. the agent is in the workspace (404);
    2. `version === agent.version` → 400 (AC-50);
    3. `getVersion` returns nothing → 404 (AC-65). It never falls back to a run snapshot.
  - Sources: IMP4/IMP11, spec contract row.
- **Run all.**
  - List the workspace's agents (new dep `listAgents` → `agentsRepo.list`) and the case counts per agent in one query.
  - Skip reasons, in order: `disabled`, `no_cases`, `too_many_cases` (>50), then `active_run` (from the `insertRun` conflict).
  - Sweep interrupted runs workspace-wide first (IMP7), insert every eligible run, then `schedule` each (Q6).
  - Sources: AC-44, `server/src/modules/eval/constants.ts:4` (`MAX_CASES_PER_RUN`).
- **Onion rings.**
  - `dashboard.ts` and `helpers.ts` are pure: no I/O, no `Date.now()`.
  - Only `repository.ts` imports drizzle. New repository methods are intent-named and workspace-scoped.
  - Routes stay thin. No `process.env`.
  - Services take narrow deps (`getSkill` and `listAgents`, injected in `container.ts`), never the Container. `SkillsService` gets `deleteEvalData` like `AgentsService` (`container.ts:193`).
  - Sources: skill `onion-architecture` §2, §5; `server/eslint.config.mjs` ring rules.
- **No schema SQL change.** `EvalRunSnapshot` is a TS-only `$type` on a jsonb column (`server/src/db/schema/eval.ts:70,102`). Sources: IMP1, skill `drizzle-orm-patterns`.
- **Security.**
  - Every id is checked against the workspace: agent, skill, host, case, run and version.
  - Hand-written diffs, PR meta, prompts and case text render as plain text.
  - The Files tab parses the text and never renders HTML or Markdown.
  - Sources: spec NFR Security and *Untrusted inputs*, skill `security` A01/A05, IMP9.
- **Client data.**
  - All server state goes through `lib/hooks/eval.ts` / `agents.ts`, with key factories in `keys.ts`. Components build no URLs or keys.
  - The eval keys become owner-keyed: `cases({kind,id})` → `["eval","cases",kind,id]`, and the same for `runs`.
  - The overview, dashboard and runs queries poll every 2 s while any listed run is active (`evalPollInterval`, `client/src/lib/hooks/eval.ts:36`).
  - A run finishing invalidates the cases, the overview and the agent's dashboard.
  - Sources: skill `frontend-architecture` §7, `client/INSIGHTS.md` 2026-12-12.
- **Runtime Zod on the client** is imported only from `@devdigest/shared/contracts/eval`; types come from the barrel. Source: `client/INSIGHTS.md` 2026-12-12 (line 53).
- **Placement.**
  - The shared eval UI lives in `client/src/components/eval/`, used by the agent tab, the skill tab and the dashboard. Its `index.ts` uses named exports, no `export *`.
  - Route screens go in `app/eval/**/_components`; `TrendChart` is route-private to `app/eval/[agentId]`.
  - Pure display rules go in sibling `helpers.ts` files.
  - The range lives in the URL (`?days=`).
  - `'use client'` goes on the leaf views. Page files stay thin, like `client/src/app/agents/[id]/page.tsx:1-10`.
  - Sources: skills `frontend-architecture` §1, §3, §7, §8, §9 and `next-best-practices`.
- **Trend chart (AC-46/47).**
  - Points are SVG elements with `tabIndex=0`, `role="img"` and an `aria-label`.
  - The tooltip opens on `mouseenter` and `focus`, and hides on `blur`, `mouseleave` and Escape.
  - Hit targets are at least 8 px.
  - The 3 series differ by marker shape and dash, not colour alone, and the chart has a legend.
  - There is one y-axis (0–100 %).
  - Dataset changes are dashed vertical lines with a text label. When more than one dataset version is shown, a text warning (`role="alert"`) appears.
  - Sources: skill `dataviz` (marks, one axis, legend, hover/focus), spec NFR Accessibility.
- **Alert and deltas** carry text (an arrow plus "pp" words), not colour alone. The Promote confirmation uses the existing keyboard-operable `useConfirm` dialog (`client/src/app/agents/[id]/_components/AgentEditor/_components/EvalsTab/EvalsTab.tsx:32`). Source: spec NFR Accessibility.
- **Client AC-7 mirror.**
  - Rule: the item's file is in the parsed diff, and its normalised range intersects that file's new-side line set. This mirrors `groundFindings`/`buildLineIndex` (`reviewer-core/src/grounding.ts:51-87`) as used by `uncitableItems` (`server/src/modules/eval/helpers.ts:195`).
  - Save stays disabled and shows the first reason.
  - The server's 400 stays final and still maps inline (`fieldErrorsFromApi`, `client/src/components/eval-case-modal/helpers.ts:121`).
  - Sources: Q4, AC-52.
- **i18n.**
  - Every string goes through next-intl. New keys go under `eval.overview.*`, `eval.dashboard.*`, `eval.promote.*` and `eval.skillEvals.*`, plus the extended `eval.caseModal.*` and `eval.evalsTab.*`, and `skills.editor.tabs.evals`. Existing keys are kept.
  - Cost goes through `formatUsd`, with "—" for `null`.
  - Sources: `client/AGENTS.md`, `client/INSIGHTS.md` 2026-11-20.
- **ESM.** Server relative imports keep `.js`. Source: `AGENTS.md`.

## Skills for implementer
| Skill | Applies? | Files it governs | Key rules for this change / reason not applicable |
|-------|----------|------------------|----------------------------------------------------|
| onion-architecture | yes | `server/src/modules/{eval,agents,skills}/**`, `platform/container.ts`, server tests | Pure `dashboard.ts`; intent-named repository methods; narrow deps (`getSkill`, `listAgents`, `deleteEvalData`); one service call per route; tests per ring (`references/testing.md`) |
| fastify-best-practices | yes | `eval/routes.ts`, `agents/routes.ts`, `platform/container.ts` | Thin handlers; `reply.code(202)` for run starts; params/query/response schemas; errors via `AppError` and the global handler; `app.inject` tests |
| drizzle-orm-patterns | yes | `eval/repository.ts`, `agents/repository.ts`, `db/schema/eval.ts` | Transaction inside `promoteFromVersion`; `sql\`version + 1\``; `selectDistinctOn`/`inArray` for counts; no leaked query builders; no migration |
| postgresql-table-design | yes (check only) | `db/schema/eval.ts` | Only a TS `$type` change on jsonb; reuse the existing indexes (`eval_suite_runs_owner_created_idx`); no new index (local scale, see Risks) |
| zod | yes | `contracts/eval.ts`, service parsing, `client/src/lib/hooks/eval.ts`, modal helpers | `.strict()` requests; `z.coerce.number().int().min(1).max(365).default(30)` for days; `safeParse` at the edge; export schema plus `z.infer` type; `.nullable()` for absent metrics |
| typescript-expert | yes | every `.ts`/`.tsx` | Discriminated owner union `{kind:'agent'|'skill', id}`; exhaustive switches over skip reasons and metrics; no `any` |
| security | yes | eval/agents/skills routes and services, case modal, Files tab | Ownership check on every id; 404 vs 400 per contract; untrusted text as plain text; no secrets in fixtures |
| frontend-architecture | yes | all `client/src/**` changes (profile `references/devdigest.md`) | Promote the eval UI to `components/eval` on its 2nd/3rd use (move, not copy); route-private dashboard parts; hooks and keys per domain; no `export *` |
| react-best-practices | yes | `*.tsx`, `lib/hooks/*` | Derive validity, skeleton enablement, Promote state and the default host; effects only for the toast and opener focus; keys by id; a11y labels on icon buttons; `count > 0 &&` |
| next-best-practices | yes | `app/eval/**`, `app/skills/**` | Thin `page.tsx`; `useParams`/`useSearchParams` in client leaves (Suspense is already at the root, `client/INSIGHTS.md` 2026-11-24); no route handlers |
| react-testing-library | yes | client `*.test.tsx` | Role queries; `fireEvent`; flow tests; a `retry:false` QueryClient for errors; `NextIntlClientProvider` with `now`; `vi.mock` of hooks with `importOriginal` |
| unit-testing | yes | server `*.test.ts` (not `*.it.test.ts`) | Fixed clock (range, sweep); cleanup; fakes only for the store and the LLM (`MockLLMProvider`); an expected-behaviour comment before each assertion; no dynamic snapshots |
| dataviz (bundled, not under `.claude/skills/`) | yes | `TrendChart`, cards, tiles | One axis; marker and dash carry identity; legend; hover/focus tooltip; recessive grid; text uses text tokens |
| mermaid-diagram | no | — | The plan needs no diagram; doc-writer may add one to `server/docs/eval-pipeline.md` |
| engineering-insights | executor, at the end | `server/INSIGHTS.md`, `client/INSIGHTS.md` | Not invoked by the planner, because it writes files |
| pr-self-review | never | — | User-only |
| sdd-run | no | — | Full pipeline; this plan runs under `/sdd-run-lite` |
| sdd-run-lite | no (it orchestrates this run) | — | The main session follows it; the implementer obeys the `Pipeline: lite` briefs |
| workflow-retro | no | — | Post-run: `/workflow-retro deep label:lite-eval-dashboard-and-extras` |
| unit-testing-workspace | no | — | Has no `SKILL.md`, so it can't be loaded |

## Steps
1. **Gate: confirm do-not-touch edits** — covers: AC-42, every contract AC
   - Owner: user · Lane: —
   - Files: `server/src/vendor/shared/contracts/eval.ts`, `client/src/vendor/shared/contracts/eval.ts`, `client/src/vendor/ui/nav.ts` (one item). No barrel, no migration.
   - Change: none. The user confirms the spec's *Authorized exceptions*.
   - Acceptance: the confirmation is recorded in the run log.
   - Verify: —
2. **Contract (server copy)** — covers: AC-43..45, 48, 54..56, 59, 66
   - Owner: implementer · Lane: L1
   - Files: `server/src/vendor/shared/contracts/eval.ts`
   - Change:
     - Changed schemas:
       - `EvalRunStart` becomes `z.object({ case_id: z.string().uuid().optional() }).strict()`;
       - `EvalCaseLastResult` adds `duration_ms` and `cost_usd|null`;
       - `EvalSuiteRun` adds `host_agent_id: uuid|null`.
     - New request schemas:
       - `EvalSkillRunStart = { host_agent_id: uuid, case_id?: uuid }.strict()`;
       - `EvalDashboardQuery = { days: coerce int 1..365, default 30 }`.
     - New overview schemas:
       - `EvalSparkPoint {ran_at, recall|null, precision|null, citation_accuracy|null}`;
       - `EvalOverviewCard {agent_id, agent_name, provider, model, last_counted_at|null, recall|null, precision|null, citation_accuracy|null, sparkline: EvalSparkPoint[]}`, with at most 10 sparkline points, oldest first;
       - `EvalOverviewRun = EvalSuiteRun.extend({agent_name})`;
       - `EvalOverview {cards, recent_runs}`, with at most 20 recent runs.
     - New dashboard schemas:
       - `EvalTrendPointDto {run_id, ran_at, agent_version, dataset_version, recall, precision, citation_accuracy}`;
       - `EvalDatasetChange {index, from, to}`;
       - `EvalDropAlert {metric: 'recall'|'precision'|'citation_accuracy', drop_points, agent_version, previous_agent_version, dataset_version}`;
       - `EvalAgentDashboard {agent_id, days, latest: EvalSuiteRun|null, previous: EvalSuiteRun|null, trend, dataset_changes, alerts}`.
     - New run-all schemas:
       - `EvalRunAllSkipReason = enum(disabled, no_cases, too_many_cases, active_run)`;
       - `EvalRunAllResponse {started: [{agent_id, run_id}], skipped: [{agent_id, agent_name, reason}]}`.
   - Acceptance: no export name collides. `pnpm typecheck` is green except at the call sites that steps 3–7 fix; the lane's typecheck gate comes after all of L1.
   - Verify: `cd server && pnpm typecheck`
3. **Snapshot type, ports, repository** — covers: AC-43, 54, 56, 59, 60 (storage); IMP1, IMP3, IMP7
   - Owner: implementer · Lane: L1
   - Files: `server/src/db/schema/eval.ts`, `server/src/modules/eval/ports.ts`, `server/src/modules/eval/repository.ts`, `server/src/modules/eval/helpers.ts`, `server/src/modules/eval/constants.ts`. Tests, written first: `server/test/helpers/eval-fakes.ts`, `server/test/eval.it.test.ts` (new cases).
   - Change:
     - `EvalRunSnapshot` gets optional `hostAgentId`, `hostAgentVersion`, `skillId`, `skillVersion`.
     - `NewRun.scope` is passed through `insertRun`.
     - `CaseLastResult` and `listCases` select `durationMs` and `costUsd`.
     - New store methods:
       - `countCasesByOwner(ws, kind)` → `Map<ownerId, n>`;
       - `listCountedRuns(ws, owner)`: scope full, status done or partial, newest first;
       - `listCountedRunsByKind(ws, kind)`;
       - `listRecentRunsByKind(ws, kind, limit)`;
       - `sweepInterruptedAll(ws, cutoff, now)`.
     - `toRunDto` sets `host_agent_id` from `snapshot.hostAgentId ?? null`.
     - Add a `SKILL_OWNER` constant.
   - Acceptance:
     - Only `repository.ts` imports drizzle.
     - `cd server && pnpm db:generate` reports nothing to migrate and writes no file. If it writes one, stop: the lane is blocked and the plan needs a re-plan.
   - Verify: `cd server && pnpm typecheck` · `pnpm lint` · `pnpm db:generate` (no-change check) · `pnpm exec vitest run test/eval.it.test.ts` (Docker)
4. **Dashboard domain** — covers: AC-43, 45, 47, 48, 56, 66, 70
   - Owner: implementer · Lane: L1
   - Files: `server/src/modules/eval/dashboard.ts` (new); `server/src/modules/eval/constants.ts` (`SPARKLINE_RUNS=10`, `RECENT_RUNS=20`, `DROP_ALERT_THRESHOLD=0.02`, `RANGE_DEFAULT_DAYS=30`, `RANGE_MAX_DAYS=365`). Tests, written first: `server/test/eval-dashboard.test.ts` (new).
   - Change: pure functions:
     - `isCounted(run)`;
     - `parseRange(raw)` → days or issues;
     - `trendPoints(counted, since)`, oldest first;
     - `datasetChanges(points)`;
     - `dropAlerts(counted)`, per *Constraints*;
     - `overviewCard(agent, countedNewestFirst)`: at most 10 points; when there is no counted run, every metric is null and `last_counted_at` is `null` (AC-70);
     - `latestAndPrevious(counted)`.
   - Acceptance: no I/O imports. The tests show that:
     - 0.70→0.68 raises an alert, and 1.9 pp doesn't;
     - a different dataset version is skipped in favour of the older same-dataset run;
     - a same-dataset run outside the range is still compared;
     - single-case and failed runs are excluded;
     - days of `0`, `366`, `7.5` and `abc` are rejected.
   - Verify: `cd server && pnpm exec vitest run test/eval-dashboard.test.ts` · `pnpm typecheck` · `pnpm lint`
5. **Service: owner-generic, single-case, skill runs** — covers: AC-55, 56, 57 (server), 59, 60 (rules), 68
   - Owner: implementer · Lane: L1
   - Files: `server/src/modules/eval/service.ts`; `server/src/modules/eval/ports.ts` (`EvalDeps.getSkill(ws,id)`, `listAgents(ws)`). Tests, written first: `server/test/eval-service.test.ts` (new cases), `server/test/helpers/eval-fakes.ts`.
   - Change:
     - `listCases`, `createCase`, `listRuns` and `startRun` take an `OwnerRef`. `requireOwner` looks up the agent or the skill (404).
     - `startRun(ws, owner, body)`:
       - an agent parses `EvalRunStart`;
       - a skill parses `EvalSkillRunStart`: a missing host is 400 `{fields:{host_agent_id}}`, and the host lookup can 404;
       - `case_id` filters the snapshot to that case, using `scope:'single_case'` and total 1. A case the owner doesn't have is 400 `{fields:{case_id}}`;
       - the 0-case and >50-case checks apply only to full runs;
       - skill config follows *Constraints*. There are no `enabled` checks (AC-68, Q11).
     - Existing agent behaviour is unchanged. The existing assertions stay; only the call signatures in the test file change (the owner argument).
   - Acceptance:
     - A skill single-case run's snapshot holds one case, the host's prompt and model, and only this skill.
     - A second start while a run is active returns 409.
   - Verify: `cd server && pnpm exec vitest run test/eval-service.test.ts` · `pnpm typecheck`
6. **Service: overview, dashboard, run-all** — covers: AC-43, 44, 45, 47, 48, 66, 70; IMP7
   - Owner: implementer · Lane: L1
   - Files: `server/src/modules/eval/service.ts`. Tests, written first: `server/test/eval-service.test.ts` (new cases).
   - Change:
     - `overview(ws)`:
       - calls `sweepInterruptedAll`;
       - builds one card per agent with ≥1 case, from `listCountedRunsByKind` sliced per agent;
       - takes `listRecentRunsByKind(ws,'agent',20)` and joins the agent names.
     - `dashboard(ws, agentId, query)`:
       - `parseRange` (400), `requireOwner`, sweep, `listCountedRuns`;
       - builds the trend, the dataset changes and the alerts with the `dashboard.ts` functions.
     - `runAll(ws)`: follows *Constraints* and returns an `EvalRunAllResponse`.
   - Acceptance:
     - An agent with cases but no counted run gets an "n/a" card.
     - Skill runs never appear in `recent_runs`.
     - Two eligible agents give 2 `started` entries and 2 `schedule` calls before either run executes.
   - Verify: `cd server && pnpm exec vitest run test/eval-service.test.ts` · `pnpm typecheck`
7. **Routes and container wiring** — covers: AC-43..45, 55, 58..60, 66; NFR Security
   - Owner: implementer · Lane: L1
   - Files: `server/src/modules/eval/routes.ts`, `server/src/platform/container.ts`. Tests, written first: `server/test/eval-routes.test.ts` (new cases). Also runs the existing `server/test/routes-smoke.test.ts`.
   - Change:
     - Routes per the API map.
     - `days` arrives through a loose `querystring` and is parsed in the service.
     - The agent routes pass `{kind:'agent'}`; the new skill routes pass `{kind:'skill'}`.
     - Run starts and run-all answer 202.
     - Response schemas come from the contract.
     - Container: `getSkill: (ws,id) => this.skillsRepo.getById(ws,id)` and `listAgents: (ws) => this.agentsRepo.list(ws)`.
   - Acceptance:
     - `?days=0` → 400.
     - An unknown body field → 400.
     - A skill or host from another workspace → 404.
     - A skill run without a host → 400.
     - An active run → 409 `{active_run_id}`.
   - Verify: `cd server && pnpm exec vitest run test/eval-routes.test.ts test/routes-smoke.test.ts` · `pnpm typecheck` · `pnpm lint`
8. **Promote** — covers: AC-49, 50, 65
   - Owner: implementer · Lane: L1
   - Files: `server/src/modules/agents/repository.ts` (`promoteFromVersion`), `server/src/modules/agents/service.ts` (`promoteVersion`), `server/src/modules/agents/routes.ts` (route and header comment). Tests, written first: `server/test/agents-promote.test.ts` (new), `server/test/agents-versions.it.test.ts` (new cases).
   - Change: per *Constraints*. The route uses the existing `VersionParams` (`server/src/modules/agents/routes.ts:13`) and the `Agent` response schema. An `undefined` result becomes a `NotFoundError`.
   - Acceptance (it test):
     - Promoting v1 creates version current+1 with a snapshot, even when v1's config equals the current config.
     - Name, description and skill links are unchanged.
     - Promoting the current version → 400.
     - A missing snapshot → 404.
   - Verify: `cd server && pnpm exec vitest run test/agents-promote.test.ts` · `pnpm exec vitest run test/agents-versions.it.test.ts` (Docker) · `pnpm typecheck` · `pnpm lint`
9. **Skill delete removes its eval data** — covers: AC-60
   - Owner: implementer · Lane: L1
   - Files:
     - `server/src/modules/skills/service.ts`: add `SkillsServiceDeps.deleteEvalData`; `delete` becomes `getById` → `deleteEvalData` → `deleteById`.
     - `server/src/platform/container.ts`: wire it at `:245` with `{kind:'skill'}`.
     - Tests, written first: `server/test/skills-delete-eval.test.ts` (new), `server/test/eval.it.test.ts` (skill owner delete case).
   - Change: mirror `AgentsService.delete` (`server/src/modules/agents/service.ts:81-85`).
   - Acceptance: a skill id from another workspace wipes nothing. Deleting a skill removes its cases, runs, results and dataset row.
   - Verify: `cd server && pnpm exec vitest run test/skills-delete-eval.test.ts` · `pnpm typecheck`
10. **Hermetic script** — covers: verification of the server side of AC-43..60
    - Owner: implementer · Lane: L1
    - Files: `server/package.json` (`verify:l06` += `test/eval-dashboard.test.ts test/agents-promote.test.ts test/skills-delete-eval.test.ts`)
    - Acceptance: the script passes with Docker stopped, except `eval-contract-identity`, which stays red until step 11 (see Risks).
    - Verify: `cd server && pnpm verify:l06` · `pnpm test` · `pnpm typecheck` · `pnpm lint`
11. **Contract (client copy) and nav item** — covers: AC-42; AC-38 identity
    - Owner: implementer · Lane: L2 (starts after L1)
    - Files:
      - `client/src/vendor/shared/contracts/eval.ts`: a byte copy of step 2's file.
      - `client/src/vendor/ui/nav.ts`: add `{ key: "eval", label: "Eval Dashboard", icon: "FlaskConical", href: "/eval" }` to SKILLS LAB.
      - Test, written first: `client/src/components/app-shell/helpers.test.ts`. New case: `activeKeyFor("/eval/x") === "eval"`, and the SKILLS LAB group holds an `/eval` item.
    - Acceptance: `server/test/eval-contract-identity.test.ts` is green.
    - Verify: `cd server && pnpm exec vitest run test/eval-contract-identity.test.ts` · `cd client && pnpm exec vitest run src/components/app-shell/helpers.test.ts` · `pnpm typecheck`
12. **Move the eval UI to `client/src/components/eval/`** — covers: IMP5 (no behaviour change)
    - Owner: implementer · Lane: L2
    - Files:
      - Move `EvalsTab/{helpers.ts,helpers.test.ts,constants.ts,_components/{CaseList,CompareView,MetricTiles,RunHistory,RunResults}}` to `client/src/components/eval/`, with an `index.ts` of named exports.
      - Extract the body of `EvalsTab.tsx` into `client/src/components/eval/EvalSuitePanel/EvalSuitePanel.tsx`, with props `owner`, `features: { metrics, compare }`, optional `runBody` and `promote`.
      - `EvalsTab.tsx` then just renders the panel for the agent.
    - Acceptance: `EvalsTab.test.tsx` and the moved `helpers.test.ts` are green with only their import paths changed. No `export *`.
    - Verify: `cd client && pnpm exec vitest run src/components/eval src/app/agents` · `pnpm typecheck` · `pnpm lint`
13. **Data layer** — covers: AC-43..45, 49, 55, 58, 59, 65
    - Owner: implementer · Lane: L2
    - Files:
      - `client/src/lib/hooks/keys.ts` and `keys.test.ts` (an intended change): the eval keys become owner-keyed; add `overview`, `dashboard(agentId, days)`, `dashboardAll(agentId)` and `agentKeys.versions(id)`.
      - `client/src/lib/hooks/eval.ts`, `client/src/lib/hooks/index.ts`, `client/src/lib/hooks/agents.ts`, `client/src/lib/hooks/skills.ts`.
    - Change:
      - Owner-generic hooks:
        - `useEvalCases(owner)`;
        - `useEvalRuns(owner)`: when a run finishes, it invalidates the cases, `overview` and `dashboardAll`;
        - `useCreateEvalCase(owner)`;
        - `useStartEvalRun` takes `{owner, caseId?, hostAgentId?}`. Skill runs go to `/skills/:id/eval-runs`. It uses `silentError`, so callers can handle the 409.
      - New eval hooks: `useEvalOverview` (polls while a recent run is active), `useEvalDashboard(agentId, days)`, `useRunAllAgents`.
      - New agent hooks: `useAgentVersions`, and `usePromoteAgentVersion`, which invalidates the agent detail, its versions and its runs.
      - `useDeleteAgent` and `useDeleteSkill` remove the owner's eval caches.
    - Acceptance: `keys.test.ts` is green.
    - Verify: `cd client && pnpm exec vitest run src/lib/hooks` · `pnpm typecheck`
14. **i18n strings** — covers: the text of every client AC
    - Owner: implementer · Lane: L2
    - Files: `client/messages/en/eval.json`, `client/messages/en/skills.json` (`editor.tabs.evals`)
    - Change: add the keys for steps 15–20:
      - loading, empty and error states;
      - the skip reasons;
      - the Promote dialog text, which says that name, description and skill links stay unchanged;
      - the disabled reasons: "already the current version", "version snapshot not found", "Pick a host agent", "The expectation must be a JSON array";
      - "single case", "never run", "n/a";
      - the 409 toast.
    - Acceptance: no MISSING_MESSAGE in the step 15–20 tests.
    - Verify: covered by the step 15–20 tests.
15. **Case modal extras and Case Editor** — covers: AC-51, 52, 53, 54, 55, 57, 67, 69
    - Owner: implementer · Lane: L2
    - Files: `client/src/components/eval-case-modal/{EvalCaseModal.tsx,_components/CaseForm.tsx,_components/FilesTab.tsx (new),_components/LastResult.tsx (new),diff-files.ts (new),helpers.ts,styles.ts,index.ts}`. Tests, written first: `diff-files.test.ts` (new), `helpers.test.ts`, `EvalCaseModal.test.tsx` (new cases).
    - Change:
      - **Modal inputs.**
        - The source union adds `{kind:"new", owner}`. The `case` source carries `owner` and an `EvalCaseListItem`.
        - In `create` mode, `findingId` becomes `string | null`. `needsConfirm` (SPEC-03 AC-2) applies only when there is a finding.
      - **`diff-files.ts` (Q4).** `parseDiffFiles(text)` returns `[{path, additions, deletions, lines:Set}]`, and `uncitableItems(items, files)` applies the mirrored AC-7 rule.
      - **Tabs.** Diff, Files (read only, plain text), PR meta.
      - **Validity.** A validity line from `parseExpectation`. Save is disabled and shows the first reason: invalid JSON, a contract issue or an uncitable item.
      - **Finding skeleton.** `insertSkeleton(text)` appends `{kind:"must_find", file:<first file or "">, start_line:1}` to the parsed array without dropping items (AC-53). The button is disabled with a reason when the text is not a JSON array (AC-67).
      - **Last result.** `LastResult` shows the status, "expected N, got M", the duration and the cost (`formatUsd`), or "never run". It reads the live item from `useEvalCases(owner)` and falls back to the prop.
      - **Run case (edit only).** For a skill, it is disabled without a host.
      - **Run on save.** A checkbox; a successful save starts a single-case run. If that start gets a 409, `notify.toast` says a run is already in progress, the case stays saved and the modal closes (AC-69).
    - Acceptance: the AC-7 rule gives the same results as the server examples (file not in the diff, range outside the hunks, item in range). Untrusted text renders only as text nodes.
    - Verify: `cd client && pnpm exec vitest run src/components/eval-case-modal` · `pnpm typecheck`
16. **Suite panel: new case, per-case run, single-case marking** — covers: AC-55, 56, 57
    - Owner: implementer · Lane: L2
    - Files: `client/src/components/eval/{EvalSuitePanel/EvalSuitePanel.tsx,CaseList/CaseList.tsx,RunHistory/RunHistory.tsx,RunResults/RunResults.tsx,helpers.ts}`. Tests, written first: `client/src/components/eval/EvalSuitePanel/EvalSuitePanel.test.tsx` (new); `client/src/components/eval/helpers.test.ts` (new cases: `passCount`, and `isCountedRun` excludes single-case runs).
    - Change:
      - A "New eval case" button opens the modal empty.
      - Each case row gets a run action that starts a single-case run. It is disabled while a run is active, or for a skill without a host.
      - RunHistory shows a "single case" scope label.
      - The panel header shows "Pass x/N" from the latest counted run.
      - Tiles and Compare render only when `features` allows them.
    - Acceptance: a single-case run never changes the tiles or deltas.
    - Verify: `cd client && pnpm exec vitest run src/components/eval src/app/agents` · `pnpm typecheck`
17. **Promote in Compare** — covers: AC-49, 50, 65
    - Owner: implementer · Lane: L2
    - Files: `client/src/components/eval/{CompareView/CompareView.tsx,helpers.ts}`. Tests, written first:
      - `client/src/components/eval/CompareView/CompareView.test.tsx` (new);
      - `client/src/components/eval/helpers.test.ts`: `promoteState(run, agent, versions)` → `enabled | current | missing_snapshot`.
    - Change:
      - An optional `promote: { agent }` prop (agent-owned compare only), backed by `useAgentVersions`.
      - Each run gets a "Promote vN" button. It is disabled with a reason for the current version or a missing snapshot.
      - Clicking it opens the `useConfirm` dialog, which says name, description and links stay unchanged. Confirming calls `usePromoteAgentVersion` and shows a success toast.
      - The run still renders from its own detail (AC-65).
    - Acceptance: confirm sends exactly one POST to `/agents/:id/versions/:v/promote`; cancel sends none.
    - Verify: `cd client && pnpm exec vitest run src/components/eval/CompareView` · `pnpm typecheck`
18. **`/eval` overview** — covers: AC-43, 44, 70
    - Owner: implementer · Lane: L2
    - Files: `client/src/app/eval/page.tsx` (new), `client/src/app/eval/_components/EvalOverviewView/**` (new). Tests, written first: `EvalOverviewView.test.tsx`, `helpers.test.ts`.
    - Change:
      - Each card links to `/eval/<agentId>` and shows:
        - the model chip (`Badge`);
        - the relative time of the last counted run, or "never run";
        - the 3 metrics, or "n/a";
        - a vendor `Sparkline` per metric when there are at least 2 points.
      - The recent-runs table shows agent, scope label, status, ran-at and metrics.
      - "Run all agents" puts a summary in a `role="status"` region: the started count, and each skipped agent with its translated reason.
      - Loading, empty ("no agent has cases") and error states.
    - Acceptance: an agent with no counted run shows "n/a" three times and "never run".
    - Verify: `cd client && pnpm exec vitest run src/app/eval/_components` · `pnpm typecheck`
19. **`/eval/[agentId]` dashboard and trend chart** — covers: AC-45, 46, 47, 48, 66 (client)
    - Owner: implementer · Lane: L2
    - Files: `client/src/app/eval/[agentId]/page.tsx` (new), `.../_components/AgentDashboardView/**`, `.../_components/TrendChart/**` (new). Tests, written first:
      - `AgentDashboardView.test.tsx`;
      - `AgentDashboardView/helpers.test.ts`: `parseDaysParam` accepts 7, 30 and 90, anything else becomes 30;
      - `TrendChart/TrendChart.test.tsx`;
      - `TrendChart/helpers.test.ts`: scales and marker x.
    - Change:
      - An agent selector (`useAgents`) that navigates.
      - A range radio group bound to `?days=`.
      - `MetricTiles` (latest vs previous), each with a per-metric `Sparkline` from the trend.
      - A `DropAlert` banner (`role="alert"`); its text names the metric, the drop in pp and the agent version.
      - `TrendChart` per *Constraints*, with the dataset-change warning.
      - `RunHistory` and Compare (with Promote), from the `client/src/components/eval` pieces, using `useEvalRuns({kind:'agent'})`.
      - An agent that 404s shows the error state.
    - Acceptance: the tests focus a point and read the tooltip text (ran-at, agent version, dataset version, 3 metrics). Two dataset versions show the warning and a marker.
    - Verify: `cd client && pnpm exec vitest run src/app/eval` · `pnpm typecheck` · `pnpm lint`
20. **Skill Evals tab** — covers: AC-58, 59, 68
    - Owner: implementer · Lane: L2
    - Files: `client/src/app/skills/_components/SkillEditor/{constants.ts,SkillEditor.tsx,helpers.test.ts}`, `.../_components/EvalsTab/**` (new). Tests, written first: `SkillEvalsTab.test.tsx`, `EvalsTab/helpers.test.ts`.
    - Change:
      - `TAB_KEYS`/`TABS` add `evals` (icon `FlaskConical`).
      - The tab has a host selector listing every workspace agent, disabled ones included.
      - `useDefaultHost` picks the default: the first enabled agent whose links include the skill, found with `useQueries` over the existing `GET /agents/:id/skills`; otherwise no default.
      - Below it, `EvalSuitePanel` with `owner={kind:'skill'}`, `runBody={host_agent_id}` and `features={metrics:false, compare:false}`.
      - "Run all evals" is disabled with "Pick a host agent" while no host is chosen. There is no `enabled` gate on the skill.
    - Acceptance: a disabled skill can run, and the run request carries the host id.
    - Verify: `cd client && pnpm exec vitest run src/app/skills` · `pnpm typecheck` · `pnpm lint`
21. **More `unit-testing` eval cases** — covers: AC-61
    - Owner: main session · Lane: —
    - Files: `evals/skills/unit-testing/unit-testing.cases.ts` (append only); `evals/skills/unit-testing/fixtures/review-notifier.ts` and `fixtures/eval-run-store.ts` (new)
    - Change:
      - Add at least 2 new cases. Each lists its `practices`.
      - Together they cover at least 2 practices the existing cases don't:
        - (a) the LLM only through `MockLLMProvider`, with no `vi.mock` of an SDK;
        - (b) cleanup with `vi.restoreAllMocks()` and `vi.unstubAllEnvs()`, and closing what was opened;
        - optionally (c) no Drizzle mocks.
      - Checks that a substring settles go in `grounding` (e.g. `"MockLLMProvider"`, `"vi.restoreAllMocks()"`, `"vi.unstubAllEnvs()"`).
      - Only semantic practices go to the judge (e.g. "no SDK mocked", "comments state behaviour").
      - The existing 2 cases stay unchanged. Field shape: `evals/src/dsl/case.ts:21-33`.
    - Acceptance: at least 4 cases in total, and the `evals` typecheck is green.
    - Verify: `cd evals && pnpm typecheck`
22. **Real model run of the skill cases** — covers: AC-61 (manual)
    - Owner: user · Lane: —
    - Command: `cd evals && pnpm eval:skills`. It uses the Claude Code subscription, is not hermetic, and doesn't need the server or the DB.
    - Acceptance: the new cases run with the `evals/` package's own commands. Record the result in the run log.
23. **Full verification and wrap-up** (lite)
    - Owner: main session · Lane: —
    - Change:
      - Run `scripts/verify.sh --full`, then the `reviewer`.
      - doc-writer (or the main session under lite) updates `server/docs/eval-pipeline.md`.
      - Set the spec to `implemented` with the reviewer's AC map.
      - Record insights with `engineering-insights`.
    - Verify: `.verify/summary.md` is green for server and client.

## Lanes
| Lane | Package | Steps | Starts after | Why independent |
|------|---------|-------|--------------|-----------------|
| L1 | `server/` | 2–10 | step 1 | Owns the server contract copy, the eval module, Promote and the skill delete |
| L2 | `client/` | 11–20 | L1 | Byte-copies L1's contract and calls L1's routes; shares no file with L1 |

Steps 1, 21, 22 and 23 are `user` / `main session` steps outside the lanes. Step 21 may run at any time; it shares nothing with L1 or L2.

## AC traceability
| AC | Steps | Tests | Note |
|----|-------|-------|------|
| AC-42 | 1, 11 | `client/src/components/app-shell/helpers.test.ts` | |
| AC-43 | 2, 3, 4, 6, 7, 13, 18 | `server/test/eval-dashboard.test.ts`, `server/test/eval-service.test.ts`, `server/test/eval.it.test.ts`, `client/src/app/eval/_components/EvalOverviewView/EvalOverviewView.test.tsx` | Skill runs excluded |
| AC-44 | 6, 7, 13, 18 | `server/test/eval-service.test.ts`, `server/test/eval-routes.test.ts`, `EvalOverviewView.test.tsx` | All 4 skip reasons |
| AC-45 | 2, 4, 6, 7, 13, 19 | `eval-service.test.ts`, `client/src/app/eval/[agentId]/_components/AgentDashboardView/AgentDashboardView.test.tsx` | |
| AC-46 | 19 | `client/src/app/eval/[agentId]/_components/TrendChart/TrendChart.test.tsx` | Hover and focus |
| AC-47 | 4, 19 | `eval-dashboard.test.ts`, `TrendChart.test.tsx`, `TrendChart/helpers.test.ts` | |
| AC-48 | 4, 6, 19 | `eval-dashboard.test.ts`, `AgentDashboardView.test.tsx` | Same dataset version, not range-limited |
| AC-49 | 8, 13, 17 | `server/test/agents-promote.test.ts`, `server/test/agents-versions.it.test.ts`, `client/src/components/eval/CompareView/CompareView.test.tsx` | New version even when the config is equal |
| AC-50 | 8, 17 | `agents-promote.test.ts`, `CompareView.test.tsx` | |
| AC-65 | 8, 13, 17 | `agents-promote.test.ts`, `CompareView.test.tsx` | |
| AC-51 | 15 | `client/src/components/eval-case-modal/diff-files.test.ts`, `EvalCaseModal.test.tsx` | |
| AC-52 | 15 | `diff-files.test.ts`, `client/src/components/eval-case-modal/helpers.test.ts`, `EvalCaseModal.test.tsx` | The server stays final |
| AC-53 | 15 | `helpers.test.ts`, `EvalCaseModal.test.tsx` | |
| AC-54 | 2, 3, 15 | `server/test/eval.it.test.ts`, `eval-service.test.ts`, `EvalCaseModal.test.tsx` | |
| AC-55 | 2, 5, 7, 13, 15, 16 | `eval-service.test.ts`, `eval-routes.test.ts`, `EvalCaseModal.test.tsx`, `client/src/components/eval/EvalSuitePanel/EvalSuitePanel.test.tsx` | |
| AC-56 | 3, 4, 5, 16 | `eval-dashboard.test.ts`, `eval-service.test.ts`, `client/src/components/eval/helpers.test.ts`, `EvalSuitePanel.test.tsx` | |
| AC-57 | 5, 15, 16 | `EvalCaseModal.test.tsx`, `EvalSuitePanel.test.tsx`, `eval-service.test.ts` | |
| AC-58 | 5, 7, 13, 16, 20 | `client/src/app/skills/_components/SkillEditor/_components/EvalsTab/SkillEvalsTab.test.tsx`, `eval-routes.test.ts` | |
| AC-59 | 3, 5, 7, 20 | `eval-service.test.ts`, `eval-routes.test.ts`, `SkillEvalsTab.test.tsx` | Host and skill versions in the snapshot |
| AC-60 | 5, 9 | `server/test/skills-delete-eval.test.ts`, `eval.it.test.ts`, `eval-service.test.ts` | |
| AC-61 | 21, 22 | `cd evals && pnpm typecheck` (automated); `pnpm eval:skills` (manual) | Needs a real model run |
| AC-66 | 2, 4, 6, 7, 19 | `eval-dashboard.test.ts`, `eval-routes.test.ts`, `AgentDashboardView/helpers.test.ts` | |
| AC-67 | 15 | `helpers.test.ts`, `EvalCaseModal.test.tsx` | |
| AC-68 | 5, 20 | `eval-service.test.ts`, `SkillEvalsTab.test.tsx` | |
| AC-69 | 15 | `EvalCaseModal.test.tsx` | |
| AC-70 | 4, 6, 18 | `eval-dashboard.test.ts`, `EvalOverviewView.test.tsx` | |

## Tests
Under `/sdd-run-lite` the lane implementer owns every row of its package and writes it before the code, from the AC text. Under `/sdd-run`, the `test-writer` rows would go to test-writer.

| Owner | Path | What it pins |
|-------|------|--------------|
| implementer L1 | `server/test/eval-helpers.test.ts`, `eval-seed.test.ts`, `eval-sensitivity.test.ts`, `agents-delete-eval.test.ts`, `routes-smoke.test.ts` (existing) | SPEC-03 behaviour unchanged; run only |
| implementer L1 | `server/test/eval-service.test.ts`, `eval-routes.test.ts` (existing assertions) | Intended change: owner-generic call signatures only; assertions kept |
| test-writer (lite: L1, test-first) | `server/test/helpers/eval-fakes.ts` (modify) | Fake store methods, `getSkill`, `listAgents` |
| test-writer (lite: L1) | `server/test/eval-dashboard.test.ts` (new) | AC-43, 47, 48, 56, 66, 70 |
| test-writer (lite: L1) | `server/test/eval-service.test.ts` (new cases) | AC-43..45, 54..57, 59, 60, 68 |
| test-writer (lite: L1) | `server/test/eval-routes.test.ts` (new cases) | HTTP statuses for AC-44, 55, 58, 59, 66 |
| test-writer (lite: L1) | `server/test/agents-promote.test.ts` (new) | AC-49, 50, 65 |
| test-writer (lite: L1) | `server/test/agents-versions.it.test.ts` (new cases) | AC-49 on Postgres |
| test-writer (lite: L1) | `server/test/skills-delete-eval.test.ts` (new) | AC-60 |
| test-writer (lite: L1) | `server/test/eval.it.test.ts` (new cases) | Queries for AC-43, 54, 56, 60 |
| implementer L2 | `server/test/eval-contract-identity.test.ts` (existing) | Byte identity after step 11 |
| implementer L2 | `client/src/app/agents/[id]/_components/AgentEditor/_components/EvalsTab/EvalsTab.test.tsx`; moved `client/src/components/eval/helpers.test.ts` (existing) | Import paths only (step 12); hook call args become owner objects |
| implementer L2 | `client/src/lib/hooks/keys.test.ts` (existing) | Intended change: eval keys are owner-keyed |
| test-writer (lite: L2) | `client/src/components/app-shell/helpers.test.ts` (new case) | AC-42 |
| test-writer (lite: L2) | `client/src/components/eval-case-modal/diff-files.test.ts` (new) | AC-51, 52 |
| test-writer (lite: L2) | `client/src/components/eval-case-modal/helpers.test.ts`, `EvalCaseModal.test.tsx` (new cases) | AC-52..55, 57, 67, 69 |
| test-writer (lite: L2) | `client/src/components/eval/helpers.test.ts` (new cases), `client/src/components/eval/EvalSuitePanel/EvalSuitePanel.test.tsx` (new) | AC-55..57 |
| test-writer (lite: L2) | `client/src/components/eval/CompareView/CompareView.test.tsx` (new) | AC-49, 50, 65 |
| test-writer (lite: L2) | `client/src/app/eval/_components/EvalOverviewView/EvalOverviewView.test.tsx`, `helpers.test.ts` (new) | AC-43, 44, 70 |
| test-writer (lite: L2) | `client/src/app/eval/[agentId]/_components/AgentDashboardView/AgentDashboardView.test.tsx`, `helpers.test.ts`, `.../TrendChart/TrendChart.test.tsx`, `.../TrendChart/helpers.test.ts` (new) | AC-45..48, 66 |
| test-writer (lite: L2) | `client/src/app/skills/_components/SkillEditor/_components/EvalsTab/SkillEvalsTab.test.tsx`, `helpers.test.ts` (new); `SkillEditor/helpers.test.ts` (new case: the `evals` tab) | AC-58, 59, 68 |
| main session | `cd evals && pnpm typecheck`; the user runs `pnpm eval:skills` | AC-61 |

- Final run per touched package:
  - `server` and `client`: `pnpm test` · `pnpm typecheck` · `pnpm lint` (via `scripts/verify.sh --full`);
  - `evals`: `pnpm typecheck`.

## After implementation
- Lite (chosen), in order:
  1. `scripts/verify.sh --full`.
  2. One `reviewer`. Code, test and scope findings go to an implementer fix round (max 2).
  3. The main session marks the spec `implemented` with the reviewer's AC map, and doc-writer updates `server/docs/eval-pipeline.md` (in Scope).
  4. `/workflow-retro deep label:lite-eval-dashboard-and-extras`, then `/security-review`.
- Both pipelines: the user runs `/pr-self-review` before the PR.

## Risks & open questions
- **AC-7 mirror drift (Q4).** The client copy of the AC-7 rule can drift from `groundFindings`. Its test table copies the server examples, and the server's 400 stays final.
- **`host_agent_id` reading (Q7).** The DTO's `host_agent_id` is read from the snapshot; no run column is added. That matches AC-59's "not in a separate run field", but the reviewer should confirm this reading.
- **No index for workspace-wide queries.** `listCountedRunsByKind` and `listRecentRunsByKind` scan the workspace without a `(workspace_id, created_at)` index. That's fine at local scale (IMP1); add the index in a later migration if it gets slow.
- **Run all vs rate limits (Q6).** Run all starts many runs in parallel against provider rate limits. Errors become per-case `error` results, so a run can end `partial` or `failed`.
- **`useDefaultHost` request count.** It makes one `GET /agents/:id/skills` per enabled agent. That's fine for a handful of agents.
- **Expected red test between lanes.** `eval-contract-identity.test.ts` fails from the end of L1 until step 11. Judge `verify:l06` after L2.
- **Windows CRLF.** The client contract must be a byte copy, not a retype (`server/INSIGHTS.md` 2026-12-07).
- **`pnpm db:generate` check (step 3).** It should change nothing. If drizzle-kit ever writes a file, the lane stops, because no migration is authorized.
- **AC-61 judge noise.** AC-61 depends on a real model run (step 22). If the judge is noisy, the practice wording may need changes, which is a main-session step.
- **No e2e flow.** None is planned for `/eval`. If one is wanted later, it would be `e2e/specs/11-*.flow.json`, owned by the main session.

## Save as (for the caller — do this before showing the plan)
- File: `docs/plans/2026-12-12-eval-dashboard-and-extras.md` (add `Status: draft` under the title)
- Row for `docs/plans/README.md`:
  `| [2026-12-12-eval-dashboard-and-extras](2026-12-12-eval-dashboard-and-extras.md) | draft | 2026-12-12 | SPEC-04: Eval Dashboard (/eval, /eval/[agentId], trend, drop alert, Run all), Promote, case modal extras, single-case and skill evals, unit-testing eval cases (lite, L1 server → L2 client) |`
- Then run `plan-verifier` in `plan-audit` mode (spec path, plan path, the Requirements Review text of both passes). Once the audit is done, add under `Status: draft`:
  `Plan audit: <ready for approval | gaps (<n> plan, <n> spec)> · 2026-12-12 · re-plans 1/2`

Self-check: lanes ok · scope ok (shared UI path `client/src/components/eval/` everywhere) · ACs 26/26 · review ids 32/32 (SI1–10, Q1–11, IMP1–11) + AUD 2/2
