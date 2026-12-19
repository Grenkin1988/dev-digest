# Spec: Multi-Agent Review
Spec ID: SPEC-05
Status: implemented
Packages: client, server
Supersedes: —

## Problem and user

The user is a developer reviewing a pull request with several DevDigest agents (for example a
security agent and a performance agent). Today the PR Detail page offers only "one agent or
all enabled agents": `RunReviewDropdown` calls `POST /pulls/:id/review` with `{ agentId }` or
`{ all: true }` (`client/src/app/repos/[repoId]/pulls/[number]/_components/RunReviewDropdown/RunReviewDropdown.tsx:41`,
`server/src/vendor/shared/contracts/platform.ts:374 (RunRequest)`). There is no way to pick an
arbitrary subset, no estimate of time or cost before launching, and no view that puts the
agents' results side by side.

What exists already:
- One request creates one `agent_runs` row per agent with a shared `batch_id`
  (`server/src/modules/reviews/service.ts:125-137 (runReview)`), and the work runs in the
  background with per-agent failure isolation, but the agents run one after another
  (`server/src/modules/reviews/run-executor.ts:129 (executeRuns)`). A diff-load failure fails
  every run of the request (`run-executor.ts:110-113`).
- Each run has a live SSE stream with a replay buffer (`server/src/modules/reviews/routes.ts:50`,
  `GET /runs/:id/events`) and a persisted trace (`routes.ts:123`, `GET /runs/:id/trace`),
  shown by `RunTraceDrawer`
  (`client/src/app/repos/[repoId]/pulls/[number]/_components/RunTraceDrawer/RunTraceDrawer.tsx:19 (RunTraceDrawerProps)`).
- Each review row knows the run that produced it (`server/src/db/schema/reviews.ts:20 (runId)`);
  findings carry `file`, `start_line`, `end_line`, `severity`, `confidence`, `suggestion` and
  accept/dismiss timestamps (`server/src/db/schema/reviews.ts:29-47`).
- The table `multi_agent_runs` (`id`, `workspace_id`, `pr_id`, `ran_at`) exists but nothing
  writes or reads it (`server/src/db/schema/runs.ts:45 (multiAgentRuns)`). Unused contracts
  `MultiAgentRun` / `AgentColumn` / `Conflict` exist
  (`server/src/vendor/shared/contracts/observability.ts:23-86`) but carry no end line and no
  "did not run" state.
- A stale `running` run is marked failed on server boot (`server/src/app.ts:81 (reapStaleRuns)`).

Design source: section "Multi-Agent Review — N4" and the "Pick agents to run" picker of the
"Core workflow" section of the DevDigest design. The user asked for a deliberately simple
implementation.

## Goals / Non-goals

**Goals**
- Pick any subset of enabled agents for one PR, from the PR Detail page or from a Multi-Agent
  Review page, and see a time and cost estimate before launching.
- Run the selected agents in parallel and group the launch as one multi-agent run.
- One Multi-Agent Review page with two result views (Columns, Tabs + detail), live per-agent
  status, and the existing Run Trace drawer for every agent.
- A "Where agents disagree" block that groups findings by code location across agents and
  shows each agent's verdict.

**Non-goals**
- The Compose Review drawer (curating findings before publishing a review).
- The "Learn" action (no Memory backend yet); it is hidden.
- A score circle, per-column cancel, a history list of multi-agent runs, a sidebar navigation
  item, an agent-count cap beyond the existing route rate limit.
- Grouping by semantic similarity of findings (location only); persisting groups.
- Any DB migration or schema change.
- Changes to the dashboard PR-list run button, `ci/`, `agent-runner/`, `mcp-server/`.
- Rejected UX proposals from the analysis (only "view mode in URL" was accepted).
- Concurrency cap or a "queued" state for parallel agents.

## User stories
- As a reviewer, I want to choose exactly which agents run on a PR and see roughly what it will
  cost and how long it takes, so that I don't spend money on agents I don't need.
- As a reviewer, I want to see where agents agree and disagree on the same lines, so that
  duplicates read as one issue and disagreements become visible.
- As a reviewer, I want each agent's live log and trace from the results page, so that I can
  understand why an agent flagged or missed something.

## Acceptance criteria (EARS)

### Definitions used by the ACs
- **Multi-run**: one launch of a set of agents on one PR, stored as one `multi_agent_runs` row.
  Its `id` is written as the `batch_id` of every `agent_runs` row of that launch.
- **Range**: a finding's closed line range `[start_line, end_line]`; if `end_line < start_line`
  the two are swapped (same normalisation as SPEC-03 *Definitions*).
- **Location group**: findings of one multi-run with the same file path (exact string) whose
  ranges intersect; intersections chain transitively (A overlaps B, B overlaps C → one group).
  Dismissed findings are not part of any group.
- **Agent verdict in a group**: for an agent whose run is `done`: the highest severity among its
  findings in the group plus their count, or "did not flag" when it has none; for an agent whose
  run is `failed` or `cancelled`: "did not run"; for a `running` agent: pending.
- **Conflict**: a group where at least one agent whose run is `done` did not flag it, or where
  the flagging agents' highest severities differ.
- **Estimate per agent**: average `duration_ms` and average `cost_usd` over that agent's last 5
  `agent_runs` with status `done` and `source = 'local'` on any PR; null when it has no such run.

### Picker on PR Detail
- **AC-1** (ubiquitous): The PR Detail page shall offer a "Pick agents to run" control in place
  of `RunReviewDropdown`, listing only the workspace's enabled agents, each with a checkbox, plus
  "Select all" and "Clear" actions and a run button showing the number of selected agents.
- **AC-2** (state-driven): WHILE no agent is selected, the picker's run button shall be disabled.
- **AC-3** (event-driven): WHEN the user runs the picker with N ≥ 1 selected agents, the system
  shall create one multi-run for that PR and start exactly those N agents, even when N = 1.
- **AC-4** (event-driven): WHEN a launch from the PR Detail picker succeeds, the client shall
  keep the user on PR Detail (the Agent runs tab streams the runs as today) and show one toast
  with a link to `/repos/:repoId/multi-agent?run=<multiRunId>`.
- **AC-5** (state-driven): WHILE the PR is merged or closed, the picker shall show the same
  merged/closed warning the current dropdown shows and still allow the launch
  (`RunReviewDropdown.tsx:64-68`).
- **AC-6** (ubiquitous): The PR Detail page shall have a button that opens the Multi-Agent Review
  page for that repo with the PR preselected in Configure run.

### Configure run
- **AC-7** (event-driven): WHEN the user opens `/repos/:repoId/multi-agent` without a `run`
  query parameter, the client shall show Configure run: a PR selector listing the repo's PRs,
  the enabled agents with checkboxes, each agent's estimate, a total estimate, and a button
  "Run multi-agent review (N)" where N is the number of selected agents.
- **AC-8** (state-driven): WHILE no PR is chosen, Configure run shall show an empty state asking
  to choose a PR and the run button shall be disabled; WHILE a PR is chosen and no agent is
  selected, the run button shall be disabled.
- **AC-9** (state-driven): WHILE the chosen PR is merged or closed, Configure run shall show the
  same merged/closed warning as PR Detail and still allow the launch.
- **AC-10** (ubiquitous): Each agent row shall show its estimated time and cost; an agent whose
  estimate is null shall show "—" (never 0).
- **AC-11** (ubiquitous): The total estimate shall read "≈ Xs · $Y · parallel fan-out", where X
  is the maximum estimated time and Y the sum of estimated costs over the selected agents with a
  known estimate.
- **AC-12** (unwanted): IF at least one selected agent has a null estimate, THEN the total shall
  show the known part plus an "unknown" marker; IF all selected agents have a null estimate,
  THEN the total shall show "—" for time and cost.
- **AC-13** (event-driven): WHEN the user clicks "Run multi-agent review (N)" and the launch
  succeeds, the client shall navigate to `?run=<multiRunId>` on the same page.
- **AC-14** (unwanted): IF the estimate request fails, THEN Configure run shall show "—" for
  every estimate and keep the run button usable.

### Launch and execution (server)
- **AC-15** (event-driven): WHEN `POST /pulls/:id/review` receives `agentIds`, the server shall
  de-duplicate the ids, verify that every id is an agent of the caller's workspace, create one
  `multi_agent_runs` row for the PR, create one `agent_runs` row per agent with
  `batch_id = multi_agent_runs.id`, and respond with the run list and `multi_agent_run_id`.
- **AC-16** (unwanted): IF any id in `agentIds` is not an agent of the caller's workspace,
  THEN the server shall respond 404 and create no multi-run and no agent run.
- **AC-17** (unwanted): IF `agentIds` is empty, not an array of strings, or sent together with
  `agentId` or `all`, THEN the server shall respond 400 and start nothing.
- **AC-18** (ubiquitous): `POST /pulls/:id/review` shall keep accepting `{ agentId }` and
  `{ all: true }` with the same response fields as today.
- **AC-19** (ubiquitous): The run executor shall start all agents of one request concurrently
  after the shared diff and intent pre-work, with no concurrency cap; one agent's failure or
  cancellation shall not stop or fail the others.
- **AC-20** (unwanted): IF the shared diff load fails, THEN every run of the request shall be
  marked failed with the same reason (current behaviour, `run-executor.ts:110-113`), and the
  Multi-Agent page shall show every column failed with that reason.
- **AC-21** (event-driven): WHEN two launches are made concurrently for the same PR, the server
  shall create two separate multi-runs, each linked only to its own agent runs.

### Estimates and multi-run reads (server)
- **AC-22** (event-driven): WHEN the client requests estimates for the workspace's agents, the
  server shall return, per agent, the estimate defined in *Definitions* (null time and null cost
  for an agent without a qualifying run). Runs with `source = 'ci'` shall never count.
- **AC-23** (event-driven): WHEN the client requests a multi-run by id, the server shall return
  the multi-run with its PR, launch time, agent count, totals, one column per agent run and the
  location groups, computed from the current DB state on every read.
- **AC-24** (unwanted): IF the multi-run id does not exist or belongs to another workspace, THEN
  the server shall respond 404.
- **AC-25** (ubiquitous): Each column shall carry the run id, agent id, agent name, status
  (`running`, `done`, `failed`, `cancelled`), failure reason, duration, cost and its findings with
  the fields the existing finding card needs (id, severity, category, title, rationale,
  suggestion, confidence, file, start line, end line, accepted/dismissed state).
- **AC-26** (unwanted): IF the agent of a column has been deleted, THEN the column shall carry a
  null agent id and the client shall label it "Deleted agent".
- **AC-27** (unwanted): IF a run of the multi-run was left `running` by a server restart and
  reaped as failed on boot, THEN the multi-run read shall show it as `failed`.

### Results page
- **AC-28** (event-driven): WHEN the user opens `/repos/:repoId/multi-agent?run=<id>`, the client
  shall show the results of that multi-run, including after a reload or from a deep link.
- **AC-29** (ubiquitous): The results header shall show a meta line
  "N agents · parallel · Xs · $Y" where X is the longest column duration and Y the sum of known
  column costs.
- **AC-30** (ubiquitous): The results page shall offer a Columns / Tabs switch whose value is kept
  in the URL as `view=columns|tabs`; without `view`, Columns is shown.
- **AC-31** (ubiquitous): In Columns view, the page shall show one column per agent, in the order
  the agents were listed in the picker, with the agent name, status and cost in the column
  header, the agent's findings below, and a "View trace" action.
- **AC-32** (ubiquitous): In Tabs view, the page shall show one tab per agent (same order); the
  selected tab lists that agent's findings, and a finding's detail shows its confidence and
  suggested fix with the Accept, Dismiss and "Turn into eval case" actions of the existing
  finding card; "Learn" shall not be shown. Each tab shall offer "View trace".
- **AC-33** (event-driven): WHEN the user accepts or dismisses a finding on the results page,
  the system shall apply it through the existing finding action routes and the page shall show
  the new state; a dismissed finding shall leave the location groups after the refetch.
- **AC-34** (event-driven): WHEN the user clicks "View trace" for an agent, the client shall open
  the existing Run Trace drawer for that run on the Multi-Agent page, with its existing content
  (live log while the run is running; trace, prompt assembly, configuration, stats and copy raw
  output once it ended).
- **AC-35** (state-driven): WHILE an agent's run is `running`, its column/tab header shall show a
  running status; WHEN that run's existing SSE stream ends, the client shall refetch the
  multi-run and show the final status, duration and cost. No new SSE event kind is added.
- **AC-36** (event-driven): WHEN the last running agent of a multi-run ends and at least one of
  its agents failed, the client shall show one toast for the multi-run (not one per agent).
- **AC-37** (unwanted): IF a finding title, agent name or failure reason exceeds the space of its
  column or tab, THEN the client shall truncate it and show the full text in a tooltip.
- **AC-38** (unwanted): IF the multi-run read returns 404 or fails, THEN the results page shall
  show an error state with a link back to Configure run.

### Where agents disagree
- **AC-39** (state-driven): WHILE at least 2 agent runs of the multi-run exist, the results page
  shall show a "Where agents disagree" block with one row per location group; WHILE fewer than 2
  exist, the block shall be hidden.
- **AC-40** (ubiquitous): Each group row shall show the file and the line range covered by the
  group and, per agent of the multi-run, its verdict as defined in *Definitions*:
  severity (plus count when more than 1), "did not flag", "did not run", or pending.
- **AC-41** (ubiquitous): Groups shall be ordered by their highest severity
  (CRITICAL, WARNING, SUGGESTION), then file path, then the group's first line.
- **AC-42** (event-driven): WHEN the user turns "Show only conflicts" on, the block shall show
  only conflict groups; WHEN it is off (the default), it shall show all groups.
- **AC-43** (ubiquitous): Every finding in a group shall stay attributed to the agent run that
  produced it in the response data (run id and agent id).
- **AC-44** (state-driven): WHILE no location group exists (no findings, or all dismissed), the
  block shall show an empty state instead of rows.

### Security
- **AC-45** (ubiquitous): LLM-produced text (finding titles, rationale, suggestions, failure
  reasons, trace content) shall be rendered only as escaped text or through the existing
  Markdown renderer, never as raw HTML.
- **AC-46** (ubiquitous): Every new read and the `agentIds` launch shall be scoped to the
  caller's workspace.

## Edge cases
- No PR chosen in Configure run → AC-8
- No agent selected → AC-2, AC-8
- Agent with no history (or only CI runs) → AC-10, AC-12, AC-22
- Estimate request fails → AC-14
- Duplicate ids in `agentIds` → AC-15
- Unknown, other-workspace or deleted-before-launch agent id → AC-16
- Empty / malformed `agentIds`, or mixed with `agentId`/`all` → AC-17
- Legacy callers (mcp-server `run_agent_on_pr` sends `{ agentId }`) → AC-18; whether a legacy
  call also creates a multi-run → open question Q1
- One agent fails or is cancelled while others continue → AC-19, AC-40 ("did not run")
- Diff load fails → AC-20
- Two launches at the same time / two tabs → AC-21
- Server restart during a run → AC-27
- Agent deleted after the run → AC-26
- Merged or closed PR → AC-5, AC-9
- One agent with several findings in one group → *Definitions*, AC-40
- Reversed range (`end_line < start_line`) and chained overlaps → *Definitions*, AC-40
- Dismissed findings → AC-33, *Definitions*
- Only 1 agent in the multi-run → AC-39
- No findings at all → AC-44
- Unknown or foreign multi-run id in the URL → AC-24, AC-38
- Long titles/names/reasons → AC-37
- Agent still running while groups are shown → AC-40 (pending)

## External contracts

Both copies of the shared contracts (`server/src/vendor/shared`, `client/src/vendor/shared`) get
the same additions; the user allowed these small changes. The unused `MultiAgentRun`,
`AgentColumn` and `Conflict` contracts may be revised or replaced.

| Contract | Change | Rules | On invalid input |
|----------|--------|-------|------------------|
| `POST /pulls/:id/review` | new optional body field `agentIds`; new response field `multi_agent_run_id` | `agentIds`: array of strings, at least 1 item, duplicates removed by the server; mutually exclusive with `agentId` and `all`. `{ agentId }` and `{ all: true }` stay valid and unchanged. `multi_agent_run_id` (string) is present when `agentIds` was sent. Existing rate limit (10/min) unchanged (`routes.ts:30`) | 400 for an invalid body; 404 for an unknown/foreign agent id or PR; nothing is created |
| Agent estimates read (new `GET` route, path chosen in the plan) | new | Response: one entry per workspace agent: `agent_id`, `avg_duration_ms` (number or null), `avg_cost_usd` (number or null), `sample_size` (0–5). Null, never 0, when unknown | — |
| Multi-run read (new `GET` route by multi-run id, path chosen in the plan) | new | Response: `id`, `pr_id`, `pr_number`, `ran_at`, `agent_count`, `total_duration_ms` (null while any run is running), `total_cost_usd` (null if no cost known), `columns[]` (AC-25, status enum `running`/`done`/`failed`/`cancelled`, `agent_id` and `agent_name` nullable), `groups[]`: `file`, `start_line`, `end_line`, `is_conflict` (boolean), `verdicts[]` per agent run: `run_id`, `agent_id` (nullable), `verdict` (`CRITICAL`/`WARNING`/`SUGGESTION`/`did_not_flag`/`did_not_run`/`pending`), `count`, `finding_ids[]` | 404 for unknown or foreign id |
| Client page `/repos/:repoId/multi-agent` | new | `run` (multi-run id, optional), `view` (`columns`/`tabs`, optional, default `columns`), PR preselection parameter for the PR Detail entry button (name chosen in the plan) | — |
| DB invariant | — | `agent_runs.batch_id` of a multi-run's runs equals `multi_agent_runs.id`; no migration | — |

## Non-functional requirements
- **Performance**: no numeric target was set; groups are computed on read (not persisted).
- **Security**: see AC-45, AC-46 and *Untrusted inputs*.
- **i18n**: every new UI string goes through next-intl.
- **Accessibility**: checkboxes, the view switch, the conflicts toggle and "View trace" are
  reachable and operable by keyboard, using the existing UI components.

## Inputs and provenance
| Input | Source | Trust | On error |
|-------|--------|-------|----------|
| Selected agent ids | Client request body | Untrusted | 400/404, nothing starts (AC-16, AC-17) |
| PR id | URL / route param | Untrusted | 404 (existing behaviour) |
| Multi-run id | URL `run` parameter | Untrusted | 404 → error state (AC-24, AC-38) |
| Past run durations/costs | `agent_runs` (local runs) | Trusted (own DB) | "—" in the UI (AC-14) |
| Findings, summaries, failure reasons | LLM output persisted in DB | Untrusted | Rendered as text (AC-45) |
| Live events | Existing SSE stream | Mixed (contains LLM text) | Existing drawer behaviour |

## Untrusted inputs
- Finding text, suggestions, failure reasons and trace content come from the LLM or from the PR
  diff; they are never executed and are rendered as escaped text or through the existing
  Markdown renderer (AC-45).
- File paths in groups come from findings; they are displayed only, never used to read files.
- `agentIds` and the multi-run id are validated and checked against the caller's workspace
  before any read or write (AC-16, AC-24, AC-46).

## Assumptions
- Worktree B (`claude/github-actions-agent-deploy-cda835`) does not change
  `server/src/modules/reviews`, `vendor/shared` or `agent_runs`; CI runs are excluded from
  estimates (AC-22).

## Verification
- Server integration tests (`*.it.test.ts`, mock LLM via `ContainerOverrides`) for AC-15 to
  AC-27 and AC-39 to AC-44 data rules; client component tests for the picker, Configure run,
  Columns, Tabs, the disagreement block and the drawer opening.
- e2e covers only Configure run states reachable with the existing seed (AC-7, AC-8, AC-10);
  no seed changes. Review runs cannot run in e2e (no LLM, no clone).

## Open questions
- [NEEDS CLARIFICATION] (non-blocking) Do the legacy bodies `{ agentId }` and `{ all: true }`
  (used by mcp-server) also create a multi-run, or only `agentIds`? Default if unanswered: only
  `agentIds` creates a multi-run; legacy calls behave exactly as today. — affects: AC-15,
  AC-18, External contracts (Q1)

## Implementation
Implemented by `/sdd-run-lite` on 2026-12-19 (plan [2026-12-19-multi-agent-review](../docs/plans/2026-12-19-multi-agent-review.md), base `d7c2b90`, lanes L1 server · L2 client foundation · L3 client screens, 1 fix round). Q1 was answered in planning: only `agentIds` creates a multi-run; `{agentId}` and `{all}` behave as before. Paths: `MA` = `server/src/modules/multi-agent`, `RV` = `server/src/modules/reviews`, `PAGE` = `client/src/app/repos/[repoId]/multi-agent`, `PRC` = `client/src/app/repos/[repoId]/pulls/[number]/_components`. Every row was checked by a lane reviewer against the code; `scripts/verify.sh --full` and the hermetic e2e (11/11 flows) were green after the fix round.

| AC | Where |
|----|-------|
| AC-1..AC-5 | `PRC/AgentPicker/AgentPicker.tsx` (`AgentPicker`); `client/src/lib/agent-order.ts` (`sortAgentsByName`); `client/src/lib/toast.tsx:11-19,64-71,130-137` (action link, 8 s); tests `PRC/AgentPicker/AgentPicker.test.tsx`, `client/src/lib/toast.test.tsx:39-75` |
| AC-3 (server), AC-15, AC-16, AC-17 | `RV/helpers.ts` (`parseRunTargets`); `RV/service.ts:73-91` (`startReview`); `RV/routes.ts` (`RunBody`); `server/src/modules/agents/repository.ts` (`listByIds`); `RV/repository/run.repo.ts:210-240` (`createMultiRun`); tests `server/test/multi-agent.it.test.ts:168,228,248`, `server/test/reviews-helpers.test.ts` |
| AC-6 | `PRC/PrDetailHeader/PrDetailHeader.tsx` (multi-agent button); test `PRC/PrDetailHeader/PrDetailHeader.test.tsx` |
| AC-7, AC-8 | `PAGE/_components/MultiAgentView/MultiAgentView.tsx:31` (`key={pr ?? "none"}`), `PAGE/_components/MultiAgentView/useMultiAgentParams.ts`, `PAGE/_components/ConfigureRun/ConfigureRun.tsx`; tests `PAGE/_components/MultiAgentView/MultiAgentView.test.tsx`, `PAGE/_components/ConfigureRun/ConfigureRun.test.tsx`; e2e `e2e/specs/11-multi-agent-configure.flow.json` |
| AC-9..AC-14 | `PAGE/_components/ConfigureRun/ConfigureRun.tsx`, `PAGE/_components/ConfigureRun/helpers.ts` (`estimateTotal`, `formatEstimate`); `client/src/lib/hooks/reviews.ts:157-171` (`useRunReview`, `agentIds`); `client/src/lib/hooks/multi-agent.ts:11-16` (`useAgentEstimates`); tests `ConfigureRun.test.tsx`, `ConfigureRun/helpers.test.ts`; AC-10 also e2e flow 11 |
| AC-18 | `RV/service.ts:86-90` (legacy path, no multi-run); test `server/test/multi-agent.it.test.ts:266` |
| AC-19, AC-20, AC-21 | `RV/run-executor.ts` (`runJob`, `Promise.allSettled`); `RV/service.ts:160`; tests `server/test/multi-agent.it.test.ts:284,299,321,352`; AC-20 UI in `PAGE/_components/ColumnsView/ColumnsView.tsx`, test `MultiRunResults.test.tsx` |
| AC-22 | `MA/repository.ts:16-60` (`estimateRuns`); `MA/helpers.ts:31-50` (`estimateFromRuns`); `MA/routes.ts:22-29`; tests `server/test/multi-agent.it.test.ts:461`, `server/test/multi-agent-helpers.test.ts` |
| AC-23..AC-27, AC-46 | `MA/service.ts:22-75` (`get`); `MA/repository.ts:62-115`; `MA/routes.ts:31-38`; `MA/helpers.ts:70-113`; `server/src/vendor/shared/contracts/observability.ts` (`MultiAgentRun`); tests `server/test/multi-agent.it.test.ts:195,228,377,406,443`, `server/test/multi-agent-routes.test.ts`; UI (AC-25, AC-26) `PAGE/_components/ColumnsView/ColumnsView.tsx`, `PAGE/helpers.ts` (`columnName`) |
| AC-28 | `PAGE/_components/MultiAgentView/MultiAgentView.tsx`; `client/src/lib/hooks/multi-agent.ts:19-27` (`useMultiRun`, 4 s poll); tests `client/src/lib/hooks/multi-agent.test.tsx:101-161`, `MultiRunResults.test.tsx` |
| AC-29, AC-31 | `MA/helpers.ts:57-78` (`multiRunTotals`, `sortColumns`); `PAGE/_components/MultiRunResults/MultiRunResults.tsx` (meta line); tests `server/test/multi-agent-helpers.test.ts`, `MultiRunResults.test.tsx` |
| AC-30, AC-32, AC-34..AC-38, AC-45 | `PAGE/_components/MultiRunResults/MultiRunResults.tsx`, `PAGE/_components/MultiRunResults/helpers.ts` (`failureToastFor`), `PAGE/_components/TabsView/TabsView.tsx`, `client/src/components/run-trace-drawer/RunTraceDrawer.tsx:27-28,44-46` (`toastErrors`); `client/src/lib/hooks/reviews.ts:221-268` (`useRunEvents` options); tests `PAGE/_components/MultiRunResults/MultiRunResults.test.tsx`, `client/src/lib/hooks/multi-agent.test.tsx:67-96`, moved `client/src/components/run-trace-drawer/RunTraceDrawer.test.tsx` |
| AC-33 | `client/src/lib/hooks/reviews.ts:204-205` (`useFindingAction` invalidates `multi-run`), `client/src/lib/hooks/keys.ts:40-46`; `PAGE/_components/TabsView/TabsView.tsx`; `MA/grouping.ts:97` (dismissed skipped); tests `client/src/lib/hooks/multi-agent.test.tsx:48-64`, `MultiRunResults.test.tsx:280`, `server/test/multi-agent.it.test.ts:424` |
| AC-39, AC-42 | `PAGE/_components/DisagreementBlock/DisagreementBlock.tsx`, `PAGE/_components/DisagreementBlock/helpers.ts` (`visibleGroups`); test `PAGE/_components/DisagreementBlock/DisagreementBlock.test.tsx` |
| AC-40, AC-41, AC-43, AC-44 | `MA/grouping.ts:31-33,54-91,93-130` (`groupFindings`); UI `DisagreementBlock.tsx`, `DisagreementBlock/helpers.ts` (`verdictLabelKey`); tests `server/test/multi-agent-grouping.test.ts`, `server/test/multi-agent.it.test.ts:424`, `DisagreementBlock.test.tsx` |

Post-run addition (2026-12-19, approved by the user after the run): a "Multi-Agent Review" sidebar item, which the Non-goals list excluded, now sits in a GLOBAL section, as in the design (`task-materials/design-src/chrome.jsx:17`). It is `client/src/vendor/ui/nav.ts` (key `multi-agent`, href `/repos/:repoId/multi-agent`), with the active state from `client/src/components/app-shell/helpers.ts` (`activeKeyFor`) and a test in `client/src/components/app-shell/helpers.test.ts`. This is a user-approved edit to the do-not-touch `vendor/ui` path. The server has no `vendor/ui` copy.

Post-run addition (2026-12-19, requested by the user after the run): PR Detail links back to the PR's newest multi-run, partly covering the "history list" the Non-goals excluded. `GET /pulls/:id/multi-agent-runs` returns the PR's newest 5 multi-runs (`{id, ran_at, agent_count}`, newest first; `[]` for a PR with none or one from another workspace). It lives in `server/src/modules/multi-agent/routes.ts` (`latestForPr`), `service.ts` (`LATEST_LIMIT`) and `repository.ts` (`latestForPr`), with the contract `MultiRunSummary` in `contracts/observability.ts` (server and client copies identical). The client side is the `useLatestMultiRuns` hook (`client/src/lib/hooks/multi-agent.ts`), which a multi-agent launch invalidates (`hooks/reviews.ts`, `useRunReview`), and the "Latest multi-agent run" button (`pulls/[number]/_components/LatestMultiRunLink`) in `PrDetailHeader.tsx`, hidden when the list is empty or fails to load. Tests are in `server/test/multi-agent-routes.test.ts`, `server/test/multi-agent.it.test.ts` (the ordering, agent count and workspace-scope case), `LatestMultiRunLink.test.tsx` and `PrDetailHeader.test.tsx`.
