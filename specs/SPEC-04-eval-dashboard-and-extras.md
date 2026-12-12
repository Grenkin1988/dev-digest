# Spec: Eval Dashboard and extras (L06, tiers P1 and P2)
Spec ID: SPEC-04
Status: draft
Packages: server, client (P2 also adds cases under the separate `evals/` harness)
Supersedes: —
Depends on: [SPEC-03 Eval Pipeline (L06)](SPEC-03-eval-pipeline.md)

Split from SPEC-03 at the user's request. This spec holds tier **P1** (the rest of the seven
design mockups, AC-42 to AC-56) and tier **P2** (the homework's additional tasks, AC-57 to
AC-61). AC ids are unchanged from the original draft and shared with SPEC-03; none is reused.
It cannot be implemented before SPEC-03: it reuses SPEC-03's *Definitions* (expectation item,
match, kept/dropped, metrics, full run, counted run), its case and run contracts, the eval
contract file, and AC-4 to AC-25.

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
  (`server/src/modules/agents/routes.ts:133-142`).
- `eval_cases.owner_kind` already allows `skill` (`server/src/db/schema/eval.ts:12`).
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
  of recent counted runs; plus a table of recent eval runs across agents with agent, status,
  ran-at and metrics, newest first.
- **AC-44** (event-driven): WHEN the user clicks "Run all agents", the system shall start one
  full run for every enabled agent that has cases and no active run, and report how many runs
  started and which agents were skipped and why.
- **AC-45** (ubiquitous): The per-agent dashboard shall show the agent selector, a time-range
  filter (default 30 days), metric tiles with deltas and per-metric sparklines, a trend chart of
  recall, precision and citation accuracy over counted runs in the range, and the recent-runs
  table with checkboxes and Compare (SPEC-03 AC-29, AC-30).
- **AC-46** (event-driven): WHEN the user hovers or focuses a trend point, the system shall
  show a tooltip with ran-at, agent version, dataset version and the three metric values.
- **AC-47** (unwanted): IF the trend in the selected range spans more than one dataset version,
  THEN the chart shall show a warning and mark where the dataset version changes.
- **AC-48** (event-driven): WHEN an agent's latest counted run has a metric at least 2
  percentage points below the previous counted run of the same dataset version, the per-agent
  dashboard shall show an alert banner naming the metric, the drop and the agent version.
- **AC-49** (event-driven): WHEN the user clicks "Promote vN" in the compare view for a run
  whose agent version differs from the agent's current version, the system shall ask for
  confirmation and then set the agent's current config to that version's snapshot, creating a
  new agent version.
- **AC-50** (unwanted): IF the run being promoted already uses the agent's current version,
  THEN the system shall disable Promote with the reason.
- **AC-51** (ubiquitous): The case modal shall have Diff, Files and PR meta input tabs: Diff is
  the editable unified diff, Files lists the files parsed from the diff with additions and
  deletions (read only), PR meta holds the editable PR title and body.
- **AC-52** (ubiquitous): The case modal's expectation editor shall show whether the JSON is
  valid, and Save shall stay disabled with the reason while it is invalid or fails SPEC-03
  AC-7.
- **AC-53** (event-driven): WHEN the user clicks "Finding skeleton", the system shall insert a
  template expectation item into the editor without discarding existing items.
- **AC-54** (ubiquitous): The case modal shall show the case's last result (passed, failed,
  error or never run) with "expected N, got M", duration and cost.
- **AC-55** (event-driven): WHEN the user clicks the run action on a case in the Evals list,
  clicks "Run case" in the case modal, or saves with "Run on save" on, the system shall start a
  single-case run of that case with the owner's current config.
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
  Evals tab.
- **AC-59** (event-driven): WHEN the user starts a run of a skill's cases ("Run all evals" or
  "Run on evals"), the system shall require a host agent and run each case with the host
  agent's prompt, model and strategy plus only this skill at its current version, recording
  the skill version and host agent version in the snapshot.
- **AC-60** (ubiquitous): Skill-owned cases and runs shall follow the same dataset-version,
  snapshot, scoring and limit rules as agent-owned ones (SPEC-03 AC-4 to AC-25), and deleting
  the skill shall delete its cases, runs, results and dataset version (as SPEC-03 AC-62 does
  for agents).
- **AC-61** (ubiquitous): `evals/skills/unit-testing/unit-testing.cases.ts` shall hold at
  least 4 cases in total (2 exist today), where every new case names the skill practices it
  checks and the new cases together cover at least 2 practices the existing two cases do not;
  each case shall check mechanically (pattern match or grounding gate) whatever a substring or
  structure check settles and use the LLM judge only for practices that need semantic
  judgement; the cases shall run with the `evals/` package's own commands, independent of the
  server and its database.

## Edge cases
- Agent with no cases on the dashboard → AC-43 (no card)
- Run all agents with disabled agents, agents with no cases, or agents with an active run →
  AC-44
- Trend across dataset versions → AC-47
- Drop compared across different dataset versions → AC-48 (same dataset version only)
- Failed, running or single-case runs in trends and alerts → AC-56, SPEC-03 *Definitions*
  (counted run)
- Promote of the current version → AC-50
- Version snapshot missing for a run's agent version → open question Q24
- Invalid expectation JSON while typing → AC-52
- Skeleton inserted into a non-empty list → AC-53
- Run case while another run of the owner is active → AC-56 (SPEC-03 AC-22)
- Skill run with no host agent → AC-59
- Skill deleted → AC-60
- Hand-written case with an uncitable expectation → AC-57 (SPEC-03 AC-7)

## External contracts
All schemas go in SPEC-03's eval contract file (`contracts/eval.ts`, byte-identical in both
`vendor/shared` copies, new non-colliding names, zod-only imports).

| Contract | Change | Rules | On invalid input |
|----------|--------|-------|------------------|
| `POST /agents/:id/eval-runs` | changed: activates the reserved `case_id` | Body `{ case_id?: uuid }`; present = single-case run (`scope: 'single_case'`). | 400 case not owned by the agent; otherwise as SPEC-03 |
| Run all agents | new | No input; result lists started runs and skipped agents with a reason (`disabled`, `no_cases`, `active_run`). | — |
| Eval dashboard | new | Per-agent cards and recent runs across the workspace; per-agent trend points with ran-at, agent version, dataset version and metrics; counted runs only for cards and trends. Range filter in days (default 30). | 400 invalid range |
| Promote | new, or reuse of `PUT /agents/:id` | Input: agent id and target agent version; result: agent with a new version whose config equals the target snapshot. | 404 unknown version; 400 target is the current version |
| Skill case CRUD and skill eval run | new | Same case rules as SPEC-03 with `owner_kind: 'skill'`; a run requires `host_agent_id` (uuid, same workspace). | 400 missing host; 404 skill or host not found; 409 `{ active_run_id }` |

Authorized exception to do-not-touch (user decision, this spec only): one "Eval Dashboard" item
in `client/src/vendor/ui/nav.ts` (AC-42).

## Non-functional requirements
- **Accessibility**: trend tooltips also open on keyboard focus (AC-46); the alert banner and
  deltas are not conveyed by colour alone; Promote's confirmation is keyboard operable.
- **Security**: every route is scoped to the caller's workspace (agent, skill, host agent,
  run, version).
- **Cost**: "Run all agents" starts at most one full run per agent, each capped as in SPEC-03
  AC-23.

## Inputs and provenance
| Input | Source | Trust | On error |
|-------|--------|-------|----------|
| Hand-written diff, PR meta, expectation | user | untrusted | 400 field errors |
| Version snapshot for Promote | `agent_versions` | trusted config | 404 |
| Skill body for skill runs | `skills` at run start | trusted config | run rejected if skill missing |
| Dashboard data | stored runs | — | error state |

## Untrusted inputs
Same rules as SPEC-03 *Untrusted inputs*: hand-written diffs and PR meta reach the model only
inside the engine's untrusted fences; the prompt diff in Compare and every case text are
rendered as plain text, never as HTML.

## Open questions
All non-blocking.
- [NEEDS CLARIFICATION] (non-blocking) Default taken, not yet confirmed by the user: alert threshold of 2 percentage points; Promote creates a new agent version from the target snapshot; skill runs need a host agent — affects: AC-48, AC-49, AC-59 (Q23)
- [NEEDS CLARIFICATION] (non-blocking) What Compare/Promote show when a run's agent version has no `agent_versions` row (e.g. agents created before versions were recorded): disable Promote with a reason, or fall back to the run's own snapshot — affects: AC-49 (Q24)
