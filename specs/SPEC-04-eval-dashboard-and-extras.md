# Spec: Eval Dashboard and extras (L06, tiers P1 and P2)
Spec ID: SPEC-04
Status: implemented
Packages: server, client (P2 also adds cases under the separate `evals/` harness)
Supersedes: —
Depends on: [SPEC-03 Eval Pipeline (L06)](SPEC-03-eval-pipeline.md)

Split from SPEC-03 at the user's request. This spec holds tier **P1** (the rest of the seven
design mockups, AC-42 to AC-56, plus AC-65 added in revision) and tier **P2** (the homework's
additional tasks, AC-57 to AC-61), plus AC-66 to AC-70 added in a later revision. AC ids are shared with SPEC-03 (which uses AC-1 to AC-41 and AC-62 to
AC-64); none is reused. SPEC-03 is implemented; this spec builds on it and reuses SPEC-03's
*Definitions* (expectation item, match, kept/dropped, metrics, full run, counted run), its case
and run contracts, the eval contract file, and AC-4 to AC-25.

## Problem and user
Same user as SPEC-03: a developer tuning a review agent or skill. SPEC-03 gives them cases,
runs, scoring, history and compare inside the AgentEditor. They still lack a cross-agent view,
a trend over time, a warning when a metric drops, a one-click way to keep the better config,
quick per-case runs while editing a case, hand-written cases, and evals for skills.

Current state relevant here:
- The sidebar has no Eval item (`client/src/vendor/ui/nav.ts:29-36`) although `/eval` already
  maps to the `eval` active key (`client/src/components/app-shell/helpers.ts:35`).
- The Skill editor has Config, Context, Preview, Stats and Versions tabs
  (`client/src/app/skills/_components/SkillEditor/constants.ts:14-19`).
- Agent version snapshots can be read through `GET /agents/:id/versions/:version`
  (`server/src/modules/agents/routes.ts:133-143`). A version row is written when an agent is
  created (`server/src/modules/agents/repository.ts:104`) and on every config change (`:144`),
  and the seed backfills them (`server/src/db/seed.ts:372`), so a run whose agent version has no
  row can come only from legacy data.
- A version snapshot's config holds the linked skills as skill ids
  (`server/src/vendor/shared/contracts/knowledge.ts:214` (`AgentVersionConfig.skills`)), but
  changing an agent's skill links does not create a new version
  (`server/src/modules/agents/service.ts:162` (`setSkills`)), so a snapshot's skill list can be
  stale; this is why Promote leaves skill links alone (AC-49).
- `eval_cases.owner_kind` already allows `skill` (`server/src/db/schema/eval.ts:35`).
- `POST /agents/:id/eval-runs` (`server/src/modules/eval/routes.ts:97`) takes an empty body and
  rejects any field, `case_id` included (`server/src/vendor/shared/contracts/eval.ts:137`
  (`EvalRunStart`)); the run scope enum already contains `single_case`
  (`server/src/vendor/shared/contracts/eval.ts:131` (`EvalRunScope`)), but SPEC-03 only creates
  `full` runs.
- The separate `evals/` harness already has `evals/skills/unit-testing/unit-testing.cases.ts`
  with 2 cases ("review-stale…" at `:22`, "review-sla-status…" at `:38`), each listing the
  practices it checks.

## Goals / Non-goals
**Goals**
- Eval Dashboard: sidebar entry, cross-agent overview, Run all agents, per-agent dashboard with
  trend, tooltips, dataset-version warning and drop alert.
- Promote a compared version to the agent's current config.
- Case modal extras: Files tab, Finding skeleton, last result, Run case, Run on save.
- Hand-written cases (Case Editor), skill-owned evals, more `unit-testing` skill eval cases.

**Non-goals**
- Everything SPEC-03 lists as a non-goal (LLM-as-judge matching, trials, cancel, SSE, replay
  without promote, cross-agent compare, Stats/CI tabs).
- Promote for skills (skill versions are not promoted from an eval).
- Running the `evals/` harness from the DevDigest UI or storing its results in Postgres.

## User stories
- As an agent author, I want one page showing every agent's latest eval metrics, so that I
  notice a regression without opening each agent.
- As an agent author, I want to promote the better of two compared versions, so that I keep the
  config that scored better without retyping it.
- As a skill author, I want eval cases owned by my skill, so that I can test the skill apart
  from any single agent.

## Acceptance criteria (EARS)
Terms *full run*, *counted run*, metrics and matching are defined in SPEC-03 (*Definitions*).

### P1: rest of the mockups
- **AC-42** (ubiquitous): The sidebar shall show one "Eval Dashboard" item under SKILLS LAB
  linking to `/eval` and highlighted on `/eval` routes.
- **AC-43** (ubiquitous): `/eval` shall show one card per agent with at least one case: name,
  model chip, last counted run time, recall, precision and citation accuracy, and a sparkline
  of the agent's last 10 counted runs; plus a table of the 20 newest agent-owned eval runs
  across agents, of both scopes (single-case runs marked "single case"), with agent, status,
  ran-at and metrics, newest first. Skill-owned runs are not listed in this table.
- **AC-44** (event-driven): WHEN the user clicks "Run all agents", the system shall start, at
  the same time, one full run for every enabled agent that has between 1 and 50 cases (SPEC-03
  AC-23) and no active run, and report how many runs started and which agents were skipped
  with the reason `disabled`, `no_cases`, `too_many_cases` (more than 50 cases) or
  `active_run`.
- **AC-45** (ubiquitous): The per-agent dashboard at `/eval/[agentId]` shall show the agent
  selector, a time-range filter offering 7, 30 and 90 days (default 30), metric tiles with
  deltas and per-metric sparklines, a trend chart of recall, precision and citation accuracy
  over counted runs in the range, and the recent-runs table with checkboxes and Compare
  (SPEC-03 AC-29, AC-30).
- **AC-46** (event-driven): WHEN the user hovers or focuses a trend point, the system shall
  show a tooltip with ran-at, agent version, dataset version and the three metric values.
- **AC-47** (unwanted): IF the trend in the selected range spans more than one dataset version,
  THEN the chart shall show a warning and mark where the dataset version changes.
- **AC-48** (event-driven): WHEN an agent's latest counted run has a metric at least 2
  percentage points below the newest earlier counted run with the same dataset version
  (searched over all of the agent's counted runs, not limited by the selected time range), the
  per-agent dashboard shall show an alert banner naming the metric, the drop and the agent
  version.
- **AC-49** (event-driven): WHEN the user clicks "Promote vN" in the compare view for a run
  whose agent version differs from the agent's current version, the system shall ask for
  confirmation in a dialog that states the agent's name, description and skill links stay
  unchanged, and then set the agent's config fields (provider, model, system prompt, output
  schema, strategy, CI fail-on, repo intel) to that version's snapshot values, always creating
  a new agent version (also when those values equal the current config), while leaving the
  agent's name, description and skill links unchanged.
- **AC-50** (unwanted): IF the run being promoted already uses the agent's current version,
  THEN the system shall disable Promote with the reason.
- **AC-65** (unwanted): IF a compared run's agent version has no stored agent version snapshot,
  THEN the compare view shall still show that run from the run's own frozen snapshot, and the
  system shall disable Promote for that run with the reason "version snapshot not found" (the
  run's frozen snapshot is never used as the Promote source).
- **AC-51** (ubiquitous): The case modal shall have Diff, Files and PR meta input tabs: Diff is
  the editable unified diff, Files lists the files parsed from the diff with additions and
  deletions (read only), PR meta holds the editable PR title and body.
- **AC-52** (ubiquitous): The case modal's expectation editor shall show whether the JSON is
  valid, and Save shall stay disabled with the reason while it is invalid or fails SPEC-03
  AC-7.
- **AC-53** (event-driven): WHILE the expectation JSON parses as an array, WHEN the user clicks
  "Finding skeleton", the system shall insert a template expectation item into the editor
  without discarding existing items.
- **AC-54** (ubiquitous): The case modal shall show the case's last result (passed, failed,
  error or never run) with "expected N, got M", duration and cost.
- **AC-55** (event-driven): WHEN the user clicks the run action on a case in the Evals list,
  clicks "Run case" in the case modal, or saves with "Run on save" on, the system shall start a
  single-case run of that case with the owner's current config; for a skill-owned case the
  run uses the same host-agent selector and rules as a skill full run (AC-59).
- **AC-56** (ubiquitous): Single-case runs shall follow SPEC-03 AC-14 to AC-25 (snapshot,
  scoring, status, limits, one active run per owner), appear in the case's last result and in
  the run history marked "single case", and never be counted runs: they are excluded from
  tiles, deltas, sparklines, trends and alerts.

### P2: additional tasks
- **AC-57** (ubiquitous): The "New eval case" action shall open the case modal empty, so the
  user can paste a diff, PR meta and expectation by hand (Case Editor), with the same rules as
  SPEC-03 AC-4, AC-7, AC-10 and AC-13.
- **AC-58** (ubiquitous): The Skill editor shall have an Evals tab listing the skill's own
  cases with the same list, run, edit, delete, "New eval case" and pass count as the agent
  Evals tab, plus run progress, run history and run results as in the agent Evals tab, and
  without metric tiles or Compare.
- **AC-59** (event-driven): WHEN the user starts a run of a skill's cases ("Run all evals"),
  the system shall require a host agent and run each case with the host agent's prompt, model
  and strategy plus only this skill at its current version, recording the host agent id, the
  host agent version and the skill version in the run's snapshot (not in a separate run
  field).
- **AC-60** (ubiquitous): Skill-owned cases and runs shall follow the same dataset-version,
  snapshot, scoring and limit rules as agent-owned ones (SPEC-03 AC-4 to AC-25), and deleting
  the skill shall delete its cases, runs, results and dataset version (as SPEC-03 AC-62 does
  for agents).
- **AC-61** (ubiquitous): `evals/skills/unit-testing/unit-testing.cases.ts` shall hold at
  least 4 cases in total (2 exist today), where every new case names the skill practices it
  checks and the new cases together cover at least 2 practices the existing two cases do not;
  each new case shall check mechanically (pattern match or grounding gate) whatever a substring
  or structure check settles and use the LLM judge only for practices that need semantic
  judgement (the existing two cases are not changed by this rule); the cases shall run with the
  `evals/` package's own commands, independent of the server and its database.

### Added in revision
- **AC-66** (unwanted): IF the dashboard range is not an integer number of days from 1 to 365,
  THEN the system shall respond 400.
- **AC-67** (unwanted): IF the expectation JSON does not parse as an array, THEN the case modal
  shall disable "Finding skeleton" and show the reason.
- **AC-68** (ubiquitous): A skill's evals shall be runnable (full and single-case) whether the
  skill's `enabled` flag is true or false.
- **AC-69** (unwanted): IF the user saves a case with "Run on save" on while the owner already
  has an active run, THEN the system shall keep the case saved, close the modal and show a
  toast saying a run is already in progress.
- **AC-70** (unwanted): IF a card's agent has cases but no counted run, THEN its `/eval` card
  shall show "n/a" for recall, precision and citation accuracy and "never run" as the last run
  time.

## Edge cases
- Agent with no cases on the dashboard → AC-43 (no card)
- Agent with cases but no counted run on the dashboard → AC-70
- Single-case and skill-owned runs in the `/eval` recent-runs table → AC-43
- Run all agents with disabled agents, agents with no cases, agents with more than 50 cases, or
  agents with an active run → AC-44
- Dashboard range outside 1–365 days or not an integer → AC-66
- Trend across dataset versions → AC-47
- Drop compared across different dataset versions → AC-48 (same dataset version only)
- Previous same-dataset counted run older than the selected range → AC-48 (still compared)
- Promote of a version whose config equals the current config → AC-49 (new version anyway)
- Promote with skill links changed since that version → AC-49 (links stay unchanged)
- Failed, running or single-case runs in trends and alerts → AC-56, SPEC-03 *Definitions*
  (counted run)
- Promote of the current version → AC-50
- Version snapshot missing for a run's agent version (legacy data) → AC-65
- Invalid expectation JSON while typing → AC-52
- Skeleton inserted into a non-empty list → AC-53
- Finding skeleton while the expectation JSON is not an array → AC-67
- Run case while another run of the owner is active → AC-56 (SPEC-03 AC-22)
- Run on save while the owner has an active run → AC-69
- Skill run with no host agent → AC-59
- Single-case run of a skill-owned case → AC-55 (host agent required, AC-59)
- Disabled skill's evals → AC-68
- Skill deleted → AC-60
- Hand-written case with an uncitable expectation → AC-57 (SPEC-03 AC-7)

## External contracts
All schemas go in SPEC-03's eval contract file (`contracts/eval.ts`, byte-identical in both
`vendor/shared` copies, new non-colliding names, zod-only imports).

| Contract | Change | Rules | On invalid input |
|----------|--------|-------|------------------|
| `POST /agents/:id/eval-runs` | changed: adds optional body field `case_id` (today the body must be empty and `case_id` is rejected) | Body `{ case_id?: uuid }`; absent = full run as SPEC-03; present = single-case run (`scope: 'single_case'`). Other unknown fields stay rejected. | 400 invalid uuid, unknown field, or case not owned by the agent; otherwise as SPEC-03 |
| Run all agents | new | No input; all eligible runs start at once; result lists started runs and skipped agents with a reason, enum `disabled`, `no_cases`, `too_many_cases` (more than 50 cases, SPEC-03 AC-23), `active_run`. | — |
| Eval dashboard | new | Per-agent cards (sparkline of the last 10 counted runs; "n/a" metrics and no last-run time when there is no counted run) and the 20 newest agent-owned runs of both scopes across the workspace (scope included; skill-owned runs excluded); per-agent trend points with ran-at, agent version, dataset version and metrics; counted runs only for cards, trends and alerts. Range: integer days, 1–365, default 30 (the UI offers 7, 30, 90). The drop alert's comparison run is not limited by the range (AC-48). | 400 range not an integer in 1–365 (AC-66) |
| `POST /agents/:id/versions/:version/promote` | new | Path: agent id, target agent version. No body. Copies the target snapshot's provider, model, system_prompt, output_schema, strategy, ci_fail_on and repo_intel onto the agent; name, description and skill links are not changed (the snapshot's `skills` ids are ignored). Always creates a new agent version, also when the copied values equal the current config. Result: the updated agent with its new current version. | 404 unknown agent or version, including a version with no stored snapshot (AC-65; no fallback to the run snapshot); 400 target is the current version (AC-50) |
| Skill case CRUD and skill eval run | new | Same case rules as SPEC-03 with `owner_kind: 'skill'`; a run (full, or single-case with `case_id`) requires `host_agent_id` (uuid, same workspace), stored in the run's snapshot with the host agent version and skill version; allowed whether the skill is enabled or not (AC-68). | 400 missing host; 404 skill or host not found; 409 `{ active_run_id }` |

Authorized exceptions to do-not-touch (user decisions, this spec only):
- one "Eval Dashboard" item in `client/src/vendor/ui/nav.ts` (AC-42);
- additive changes to `contracts/eval.ts` in both `server/src/vendor/shared` and
  `client/src/vendor/shared`, kept byte-identical between the two copies, importing only zod,
  and with no change to either barrel (both already have `export * from './contracts/eval.js'`,
  `server/src/vendor/shared/index.ts:25`, `client/src/vendor/shared/index.ts:25`).

## Non-functional requirements
- **Accessibility**: trend tooltips also open on keyboard focus (AC-46); the alert banner and
  deltas are not conveyed by colour alone; Promote's confirmation is keyboard operable.
- **Security**: every route is scoped to the caller's workspace (agent, skill, host agent,
  run, version).
- **Cost**: "Run all agents" starts at most one full run per agent, each capped as in SPEC-03
  AC-23; an agent over that cap is skipped, not truncated (AC-44).

## Inputs and provenance
| Input | Source | Trust | On error |
|-------|--------|-------|----------|
| Hand-written diff, PR meta, expectation | user | untrusted | 400 field errors |
| Version snapshot for Promote | `agent_versions` (config fields only; its `skills` ids, `server/src/vendor/shared/contracts/knowledge.ts:214`, are not applied) | trusted config | 404; Promote disabled when the row is missing (AC-65) |
| Skill body for skill runs | `skills` at run start | trusted config | run rejected if skill missing |
| Dashboard data | stored runs | — | error state |

## Untrusted inputs
Same rules as SPEC-03 *Untrusted inputs*: hand-written diffs and PR meta reach the model only
inside the engine's untrusted fences; the prompt diff in Compare and every case text are
rendered as plain text, never as HTML.

## Open questions
none

## Implementation
Implemented by `/sdd-run-lite` on 2026-12-12 (plan [2026-12-12-eval-dashboard-and-extras](../docs/plans/2026-12-12-eval-dashboard-and-extras.md), base `e97b902`). Paths: `EVAL` = `server/src/modules/eval`, `CE` = `client/src/components/eval`, `CM` = `client/src/components/eval-case-modal`, `DASH` = `client/src/app/eval/[agentId]/_components`. One reviewer per lane (server, client) read the core files in full; all ACs were marked met. AC-61's real-model run (`cd evals && pnpm eval:skills`, plan step 22) is the user's manual step and was not run in this session.

| AC | Where |
|----|-------|
| AC-42 | `client/src/vendor/ui/nav.ts` (SKILLS LAB item); test `client/src/components/app-shell/helpers.test.ts` |
| AC-43, AC-70 | `EVAL/service.ts:224` (`overview`), `EVAL/dashboard.ts:106` (`overviewCard`), `EVAL/repository.ts` (`listRecentRunsByKind`, `countCasesByOwner`, `listCountedRunsByKind`), `GET /eval/overview`; `client/src/app/eval/_components/EvalOverviewView/EvalOverviewView.tsx` (`AgentCard`, `RecentRuns`), `client/src/lib/hooks/eval.ts` (`useEvalOverview`); tests `server/test/eval-service.test.ts:666`, `server/test/eval-dashboard.test.ts:186,197`, `server/test/eval-routes.test.ts:199`, `EvalOverviewView.test.tsx` |
| AC-44 | `EVAL/service.ts:273` (`runAll`), `POST /eval/run-all`; `EvalOverviewView.tsx` (`RunAllSummary`, `role="status"`), `useRunAllAgents`; tests `server/test/eval-service.test.ts:792`, `server/test/eval-routes.test.ts:211`, `EvalOverviewView.test.tsx` |
| AC-45, AC-48, AC-66 | `EVAL/service.ts:246` (`dashboard`), `EVAL/dashboard.ts:27,41,75,100` (`parseRange`, `trendPoints`, `dropAlerts`, `latestAndPrevious`), `GET /agents/:id/eval-dashboard`; `DASH/AgentDashboardView/AgentDashboardView.tsx`, `DASH/AgentDashboardView/helpers.ts` (`parseDaysParam`); tests `server/test/eval-dashboard.test.ts`, `server/test/eval-service.test.ts:732`, `server/test/eval-routes.test.ts:223`, `server/test/eval.it.test.ts:247`, `AgentDashboardView.test.tsx`, `AgentDashboardView/helpers.test.ts` |
| AC-46, AC-47 | `EVAL/dashboard.ts:58` (`datasetChanges`); `DASH/TrendChart/TrendChart.tsx` (`TrendChart`); tests `server/test/eval-dashboard.test.ts:93`, `TrendChart.test.tsx`, `TrendChart/helpers.test.ts` |
| AC-49, AC-50, AC-65 | `server/src/modules/agents/repository.ts:190` (`promoteFromVersion`), `server/src/modules/agents/service.ts:158` (`promoteVersion`), `server/src/modules/agents/routes.ts:145`; `CE/CompareView/CompareView.tsx` (`PromoteBar`), `CE/helpers.ts` (`promoteState`), `client/src/lib/hooks/agents.ts` (`useAgentVersions`, `usePromoteAgentVersion`); tests `server/test/agents-promote.test.ts`, `server/test/agents-versions.it.test.ts:193`, `CE/CompareView/CompareView.test.tsx`, `CE/helpers.test.ts` |
| AC-51, AC-52, AC-53, AC-54, AC-67, AC-69 | `CM/_components/CaseForm.tsx`, `CM/_components/FilesTab.tsx`, `CM/_components/LastResult.tsx`, `CM/diff-files.ts`, `CM/helpers.ts` (`checkExpectation`, `canSave`, `insertSkeleton`); `EVAL/service.ts:136` and `EVAL/repository.ts` (last-result duration and cost); tests `CM/EvalCaseModal.test.tsx`, `CM/diff-files.test.ts`, `CM/helpers.test.ts`, `server/test/eval-service.test.ts:560`, `server/test/eval.it.test.ts:215` |
| AC-55, AC-56, AC-57 | `EVAL/service.ts:126,179,379` (`listCases`, `startRun`, `queueRun`), `EVAL/dashboard.ts:20` (`isCounted`); `CE/EvalSuitePanel/EvalSuitePanel.tsx`, `CE/CaseList/CaseList.tsx`, `CE/RunHistory/RunHistory.tsx`, `CE/helpers.ts` (`isCountedRun`, `passCount`), `client/src/lib/hooks/eval.ts` (`evalRunBody`, `useStartEvalRun`); tests `server/test/eval-service.test.ts:506`, `server/test/eval-routes.test.ts:179`, `CE/EvalSuitePanel/EvalSuitePanel.test.tsx`, `client/src/lib/hooks/eval.test.ts`, `CM/EvalCaseModal.test.tsx` |
| AC-58, AC-59, AC-68 | `EVAL/service.ts:352` (`skillRunConfig`), `/skills/:id/eval-cases` and `/skills/:id/eval-runs` in `EVAL/routes.ts`; `client/src/app/skills/_components/SkillEditor/_components/EvalsTab/EvalsTab.tsx`, `.../EvalsTab/helpers.ts` (`defaultHostId`), `client/src/lib/hooks/skills.ts` (`useAgentsSkillLinks`); tests `server/test/eval-service.test.ts:559`, `server/test/eval-routes.test.ts:247`, `server/test/eval.it.test.ts:285`, `SkillEvalsTab.test.tsx`, `CE/EvalSuitePanel/EvalSuitePanel.test.tsx` |
| AC-60 | `server/src/modules/skills/service.ts:131` (`delete`), `server/src/platform/container.ts:248` (`deleteEvalData`), `EVAL/repository.ts:383` (`deleteOwnerData`); tests `server/test/skills-delete-eval.test.ts`, `server/test/eval.it.test.ts:285` |
| AC-61 | `evals/skills/unit-testing/unit-testing.cases.ts` (cases "review-notifier …" and "eval-run-store …"), fixtures `evals/skills/unit-testing/fixtures/review-notifier.ts` and `eval-run-store.ts`; `cd evals && pnpm typecheck` green; real-model run is manual (`pnpm eval:skills`). Real-model run 2026-12-12: 4/4 pass, after the unit-testing skill gained the `MockLLMProvider` constructor example (rule 4) and the exact-value limit/default rule (*Always*), and the eval-run-store case was rewritten to accept a mocked `node:fs/promises` |
