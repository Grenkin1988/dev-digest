# Spec: Eval Pipeline (L06): regression set for review agents
Spec ID: SPEC-03
Status: draft
Packages: server, client (P2 also adds cases under the separate `evals/` harness)
Supersedes: —

Course homework name: **Eval Pipeline (L06)**. Acceptance criteria are grouped in priority
tiers so the work can be phased: **P0** = the homework acceptance criteria plus `verify:l06`,
**P1** = the rest of the seven design mockups, **P2** = the homework's additional tasks. If the
tiers prove too large for one plan, the planner or the user may split P1 and/or P2 into a
follow-up spec (SPEC-04); AC ids stay as written here.

## Problem and user
The user is a developer tuning a DevDigest review agent: its system prompt, model or linked
skills. Today a change can only be judged by re-reviewing live PRs by eye; there is no fixed
set of cases, no metric and no history, so a regression goes unnoticed.

What exists today:
- **Finding decisions.** Accept and dismiss are stored on the finding and are mutually
  exclusive (`server/src/modules/reviews/repository/review.repo.ts:119-142`
  (setFindingAccepted, setFindingDismissed)); the code already names them as the future eval
  dataset (`server/src/modules/reviews/findings.ts:7-10` (actOnFinding)). Routes:
  `POST /findings/:id/accept|dismiss` (`server/src/modules/reviews/routes.ts:146-153`).
- **Starter eval tables, unused.** `eval_cases` (owner_kind `skill|agent`, owner_id, name,
  input_diff, input_files, input_meta, expected_output, notes) and a per-case `eval_runs`
  whose `case_id` cascades on case delete, so history dies with the case; there is no
  run-level row, status, snapshot, dataset version, agent version or model
  (`server/src/db/schema/eval.ts:7-35`).
- **Starter eval contracts, unused.** `EvalCaseInput`, `EvalRunRecord`, `EvalDashboard` etc.
  (`server/src/vendor/shared/contracts/eval-ci.ts:20-89`), `EvalRun`, `EvalCase`
  (`server/src/vendor/shared/contracts/knowledge.ts:50-84`). The server and client copies of
  `eval-ci.ts` already differ (imports at `:3`, server-only `AgentManifest` at `:152-171`,
  `ConformanceInput.provider` at `:249` lacks `openrouter` in the client copy).
- **Agent versions.** Any agent config change bumps `version` and snapshots the config into
  `agent_versions` (`server/src/modules/agents/repository.ts:108-130` (update));
  `GET /agents/:id/versions[/:version]` exist (`server/src/modules/agents/routes.ts:126-142`).
  A skill edit bumps only the skill's own version (`server/src/db/schema/skills.ts:18,23`),
  not the agent's.
- **Review engine.** `reviewPullRequest` takes a bare parsed diff, prompt, model, strategy and
  skills, needs no PR row (`reviewer-core/src/review/run.ts:110-160` (ReviewInput)), and
  returns kept findings plus the findings grounding `dropped`
  (`reviewer-core/src/review/run.ts:180-183`). Grounding keeps a finding only if its file is
  in the diff and its line range intersects a hunk (`reviewer-core/src/grounding.ts:52-87`
  (groundFindings)).
- **UI.** The AgentEditor has Config, Skills and Context tabs
  (`client/src/app/agents/[id]/_components/AgentEditor/constants.ts:11-15`); the Skill editor
  has Config, Context, Preview, Stats, Versions
  (`client/src/app/skills/_components/SkillEditor/constants.ts:14-19`); the sidebar has no
  Eval item (`client/src/vendor/ui/nav.ts:29-36`) although `/eval` is already mapped to the
  `eval` key (`client/src/components/app-shell/helpers.ts:35`).
- **Seed.** The seeded review has no agent and only `src/config.ts` has a patch
  (`server/src/db/seed.ts:176-181`, `:192-205`), so seeded findings alone cannot make a
  usable case set.

## Goals / Non-goals
**Goals**
- Turn an accepted finding into a `must_find` case and a dismissed one into a `must_not_flag`
  case, reviewed and editable before it is saved.
- Run an agent's current config over a frozen snapshot of its cases and score it in code
  (no LLM): recall, precision, citation accuracy (grounding), invalid-citation count, pass x/N.
- Keep run history with model, agent version, skill versions, dataset version and cost, and
  compare two runs.
- Everything in the seven mockups (P1) and the homework's additional tasks (P2).
- A hermetic `cd server && pnpm verify:l06` (vitest only, no model).

**Non-goals**
- LLM-as-judge for matching. An explanation-quality score, if ever added, is a separate
  metric and is not part of this spec.
- Multiple trials per case (one trial per case; non-determinism is a documented limitation).
- Replaying a past agent version without promoting it (runs always use the current config).
- Repo-intel enrichment, PR intent and project-context docs inside eval runs.
- Comparing runs of two different agents.
- Cancelling an eval run.
- SSE live log for eval runs (status is polled).
- The mockups' agent Stats and CI tabs, and the agent-list run/accept statistics.

## User stories
- As an agent author, I want to save a finding I accepted as a `must_find` case, so that a
  later prompt change that stops catching it shows up as lower recall.
- As an agent author, I want to save a finding I dismissed as a `must_not_flag` case, so that
  a change that re-introduces that false positive shows up as lower precision.
- As an agent author, I want to compare my last two runs side by side with the prompt diff,
  so that I can decide which version to keep and promote it.

## Acceptance criteria (EARS)

### Definitions used by the ACs
- **Expectation item**: `{ kind: must_find | must_not_flag, file, start_line, end_line?,
  severity?, category?, title? }`. A missing `end_line` means `end_line = start_line`;
  `start_line > end_line` is normalised by swapping. `severity`, `category`, `title` are
  informational and never affect matching.
- **Match**: an agent finding matches an expectation item when the paths are equal (new-side
  path, exact string) and the closed integer ranges `[start,end]` intersect. Matching is
  one-to-one: each expectation item matches at most one finding and each finding at most one
  item; ties are broken by the earliest expectation, then the earliest finding.
- **Kept / dropped**: the findings the engine keeps after grounding / the ones grounding drops.
- **Metrics of a run** (micro-averaged over all scored cases of the run):
  - recall = matched `must_find` items / all `must_find` items; `null` when the run has no
    `must_find` item;
  - precision = matched `must_find` items / all kept findings; every kept finding that matches
    no `must_find` item counts as a false positive (including `must_not_flag` hits and true
    findings the dataset does not list); `null` when there are no kept findings;
  - citation accuracy (grounding) = kept / (kept + dropped); `null` when both are 0;
  - invalid citations = number of dropped findings;
  - case pass = every `must_find` item matched AND no kept finding matches a `must_not_flag`
    item; a case with an empty expectation list passes iff it has zero kept findings;
  - pass x/N = passed cases / scored cases.
- **Full run**: a run over all cases of an owner. **Single-case run**: a run of one case
  ("Run case", "Run on save").

### P0: homework acceptance criteria

Cases
- **AC-1** (event-driven): WHEN the user clicks "Turn into eval case" on an accepted finding,
  the system shall open the case modal pre-filled with a name, the frozen diff of the
  finding's file, the PR title and body, and one `must_find` expectation item with the
  finding's file, start line, end line, severity, category and title, without saving anything.
- **AC-2** (event-driven): WHEN the user clicks "Turn into eval case" on a dismissed finding,
  the system shall open the same modal with one `must_not_flag` item marked as a draft the user
  must confirm, without saving anything.
- **AC-3** (state-driven): WHILE a finding is neither accepted nor dismissed, the system shall
  show "Turn into eval case" disabled with a tooltip saying the finding must be accepted or
  dismissed first.
- **AC-4** (event-driven): WHEN the user clicks Save in the case modal with a valid name, diff
  and expectation, the system shall store the case under the owning agent and bump that
  agent's dataset version by 1.
- **AC-5** (event-driven): WHEN the finding's review has an agent, the system shall preselect
  that agent as the case owner; WHEN it has none, the modal shall require the user to pick an
  agent before Save is enabled.
- **AC-6** (unwanted): IF the frozen diff has no hunk for the finding's file or does not cover
  the finding's lines, THEN the system shall say so in the modal and let the user paste a diff
  into the Diff input instead of blocking the case.
- **AC-7** (unwanted): IF an expectation item's file is not in the case diff or its line range
  intersects no hunk of that file, THEN the system shall reject Save with a message naming the
  item and the reason, because grounding would make the item unwinnable.
- **AC-8** (event-driven): WHEN the user opens an existing case, edits its name, diff, PR
  meta, expectation or notes and saves, the system shall store the change and bump the owner's
  dataset version by 1.
- **AC-9** (event-driven): WHEN the user deletes a case and confirms, the system shall remove
  it from the owner's case list, bump the dataset version by 1 and keep every past run result
  that used it.
- **AC-10** (unwanted): IF the user saves a case whose name already exists for the same owner,
  THEN the system shall reject it with a field error on Name.
- **AC-11** (unwanted): IF a case is created from a finding that already has a case, THEN the
  system shall warn "A case from this finding already exists" and still allow saving.
- **AC-12** (ubiquitous): The system shall store the source finding id on a case made from a
  finding for traceability only; a later accept/dismiss flip, re-review or deletion of the
  finding shall not change the case.
- **AC-13** (unwanted): IF the save request fails, THEN the system shall keep the modal open
  with every field as the user left it and show the error.

Runs
- **AC-14** (event-driven): WHEN the user starts a run for an agent (`POST /agents/:id/eval-runs`),
  the system shall store a run in status `queued` holding a snapshot of every case of that
  agent (diff, PR meta, expectation, name), the dataset version, the agent version, the
  provider, the model, the strategy, the system prompt, and the linked enabled skills with
  each skill's id, version and body, and return the run id.
- **AC-15** (ubiquitous): The system shall execute each case of a run with exactly the agent
  config captured in the snapshot: system prompt, model, strategy, the snapshot's skills, and
  the case's PR title and body as untrusted PR description; no repo-intel, intent or project
  context.
- **AC-16** (state-driven): WHILE a run is in progress, the system shall use only its snapshot,
  so that creating, editing or deleting a case, or changing the agent or a skill, after the
  run started does not change that run's inputs or results.
- **AC-17** (ubiquitous): The system shall score every case mechanically with the rules under
  *Definitions* and shall make no LLM call while scoring.
- **AC-18** (ubiquitous): The system shall store, per case result: the kept findings, the
  dropped findings with their grounding reasons, which expectation item matched which finding,
  pass/fail, duration, tokens and cost; and per run: status, recall, precision, citation
  accuracy, invalid-citation count, pass x/N, total duration and total cost.
- **AC-19** (event-driven): WHEN every case of a run has been scored, the system shall set the
  run to `done`; WHEN at least one case errored and at least one was scored, to `partial`;
  WHEN no case was scored, to `failed`.
- **AC-20** (unwanted): IF a case's model call fails (missing key, quota, structured-output
  failure), THEN the system shall mark that case result `error` with the reason, keep its spent
  tokens and cost, exclude it from metric denominators, and continue with the next case.
- **AC-21** (unwanted): IF a run is requested for an agent that has 0 cases, THEN the system
  shall reject it with 400 and the message "No eval cases".
- **AC-22** (unwanted): IF a run is requested while another run of the same owner is `queued`
  or `running`, THEN the system shall reject it with 409 and return the active run id.
- **AC-23** (unwanted): IF an agent has more than 50 cases, THEN the system shall reject a full
  run with 400 stating the limit.
- **AC-24** (unwanted): IF a run has stayed `queued` or `running` for more than 30 minutes,
  THEN the system shall report it as `failed` with reason "interrupted" and allow a new run.
- **AC-25** (ubiquitous): The system shall show cost as unknown, never as `$0.00`, when the
  provider reported no cost and no price-book estimate exists.

Display
- **AC-26** (state-driven): WHILE a run is `queued` or `running`, the Evals tab shall show its
  progress as "k/N cases" refreshed at least every 2 seconds, and a toast when it finishes.
- **AC-27** (ubiquitous): The Evals tab shall show the latest full run's recall, precision,
  citation accuracy (labelled "Citation accuracy (grounding)"), invalid-citation count and
  pass x/N, each with its delta versus the previous full run; a `null` metric shows "n/a".
- **AC-28** (ubiquitous): The Evals tab shall list the owner's cases with name, result line
  ("expected N finding(s), got M"), a severity·category badge of the first expectation item
  (or "empty []"), and last status (passed, failed, error, never run), plus run, edit and
  delete actions.
- **AC-29** (ubiquitous): The run history shall list runs newest first with ran-at time,
  agent version, dataset version, model, recall, precision, citation accuracy, pass x/N, cost
  and status.
- **AC-30** (event-driven): WHEN the user selects exactly two runs and clicks Compare, the
  system shall show both runs' metrics and cost with deltas, their agent versions, models,
  dataset versions and the system-prompt diff between the two snapshots.
- **AC-31** (unwanted): IF the two compared runs have different dataset versions, THEN the
  compare view shall show a warning that the case sets differ.
- **AC-32** (event-driven): WHEN the user opens a case result in a run, the system shall show
  expected vs actual findings, the matched pairs, and each dropped finding with its grounding
  reason.
- **AC-33** (ubiquitous): Every eval screen shall have loading, empty and error states, and
  all UI text shall go through next-intl.

Seed and checks
- **AC-34** (ubiquitous): After `pnpm db:seed`, the workspace shall contain at least 8
  curated cases for one built-in agent (at least 5 with a `must_find` item, at least 3 with a
  `must_not_flag` item, at least 1 with an empty expectation), every expectation citable per
  AC-7, and 2 completed runs of that agent with different agent versions, without any model
  call; any secret-like string in seeded diffs shall be obviously fake.
- **AC-35** (ubiquitous): `cd server && pnpm verify:l06` shall run vitest only, make no model
  or network call, and pass when Docker is absent; it shall cover at least AC-17, AC-36,
  AC-37, AC-38 and AC-39.
- **AC-36** (ubiquitous): A test shall show that a `must_find` item counts as matched on same
  file plus overlapping lines (including partial overlap and a missing `end_line`) and not on
  a different file or disjoint lines; that a kept finding matching a `must_not_flag` item
  lowers precision and fails the case; and that scoring calls no LLM (spy provider never
  invoked).
- **AC-37** (ubiquitous): A test with a fake LLM shall show that editing and deleting a case
  after a run started leaves that run's inputs and results unchanged (AC-16).
- **AC-38** (ubiquitous): A test shall show that the dedicated eval contract file is
  byte-identical in `server/src/vendor/shared` and `client/src/vendor/shared`; the check
  covers only that file.
- **AC-39** (ubiquitous): A sensitivity test with a fake LLM whose output depends on the
  system prompt shall run the seeded case set three times (baseline prompt, modified prompt,
  deliberately bad prompt) and show recall and/or precision move in the expected direction
  between baseline and bad prompt, and at least one metric differ between baseline and
  modified prompt.
- **AC-40** (ubiquitous): A manual check against a real model shall run baseline, modified
  and deliberately bad prompts on the seeded set and record that at least one metric changes
  visibly between them.
- **AC-41** (optional): WHERE Docker is available, an integration test shall apply the
  migrations and exercise the case and run routes end to end with a fake LLM; WHERE Docker is
  absent, it shall be skipped, not failed.

### P1: rest of the mockups
- **AC-42** (ubiquitous): The sidebar shall show one "Eval Dashboard" item under SKILLS LAB
  linking to `/eval` and highlighted on `/eval` routes.
- **AC-43** (ubiquitous): `/eval` shall show one card per agent with at least one case: name,
  model chip, last full run time, recall, precision and citation accuracy, and a sparkline of
  recent full runs; plus a table of recent eval runs across agents with agent, status, ran-at
  and metrics, newest first.
- **AC-44** (event-driven): WHEN the user clicks "Run all agents", the system shall start one
  full run for every enabled agent that has cases and no active run, and report how many runs
  started and which agents were skipped and why.
- **AC-45** (ubiquitous): The per-agent dashboard shall show the agent selector, a time-range
  filter (default 30 days), metric tiles with deltas and per-metric sparklines, a trend chart of
  recall, precision and citation accuracy over full runs in the range, and the recent-runs
  table with checkboxes and Compare (AC-29, AC-30).
- **AC-46** (event-driven): WHEN the user hovers or focuses a trend point, the system shall
  show a tooltip with ran-at, agent version, dataset version and the three metric values.
- **AC-47** (unwanted): IF the trend in the selected range spans more than one dataset version,
  THEN the chart shall show a warning and mark where the dataset version changes.
- **AC-48** (event-driven): WHEN an agent's latest full run has a metric at least 2 percentage
  points below the previous full run of the same dataset version, the per-agent dashboard shall
  show an alert banner naming the metric, the drop and the agent version.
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
  valid, and Save shall stay disabled with the reason while it is invalid or fails AC-7.
- **AC-53** (event-driven): WHEN the user clicks "Finding skeleton", the system shall insert a
  template expectation item into the editor without discarding existing items.
- **AC-54** (ubiquitous): The case modal shall show the case's last result (passed, failed,
  error or never run) with "expected N, got M", duration and cost.
- **AC-55** (event-driven): WHEN the user clicks "Run case", or saves with "Run on save" on,
  the system shall start a single-case run of that case with the owner's current config.
- **AC-56** (ubiquitous): Single-case runs shall appear in the case's last result and in the
  run history marked "single case", and shall be excluded from dashboard tiles, deltas,
  trends, alerts and the "previous full run" used by AC-27 and AC-48.

### P2: additional tasks
- **AC-57** (ubiquitous): The "New eval case" action shall open the case modal empty, so the
  user can paste a diff, PR meta and expectation by hand (Case Editor), with the same rules as
  AC-4, AC-7, AC-10 and AC-13.
- **AC-58** (ubiquitous): The Skill editor shall have an Evals tab listing the skill's own
  cases with the same list, run, edit, delete, "New eval case" and pass count as the agent
  Evals tab.
- **AC-59** (event-driven): WHEN the user starts a run of a skill's cases ("Run all evals" or
  "Run on evals"), the system shall require a host agent and run each case with the host
  agent's prompt, model and strategy plus only this skill at its current version, recording
  the skill version and host agent version in the snapshot.
- **AC-60** (ubiquitous): Skill-owned cases and runs shall follow the same dataset-version,
  snapshot, scoring and limit rules as agent-owned ones (AC-14 to AC-25).
- **AC-61** (ubiquitous): The `evals/` harness shall contain a case set under
  `evals/skills/<skill>/` for the L02 skill [NEEDS CLARIFICATION: Q22], runnable with that
  package's own commands and independent of the server and its database.

## Edge cases
- Accepted finding later dismissed, re-reviewed or deleted → AC-12
- Finding's review has no agent (seed) → AC-5
- Finding's file has no patch, or the head moved and lines no longer match → AC-6, AC-7
- Expectation outside every hunk / file not in diff → AC-7
- Missing `end_line`, reversed range, partial overlap → *Definitions*, AC-36
- One finding overlapping two expectation items, or two findings on one item → *Definitions*
  (one-to-one matching)
- Renamed file → *Definitions* (new-side path only)
- Unlisted true finding returned by the agent → *Definitions* (counts as false positive)
- Finding dropped by grounding → *Definitions* (only in invalid citations), AC-18
- Run with no `must_find` items / no kept findings → *Definitions* (`null`), AC-27
- Empty-expectation case → *Definitions*
- Agent with 0 cases → AC-21
- Double click / second run while one is active → AC-22
- More than 50 cases → AC-23
- Server restart mid-run → AC-24
- Model call fails on one case / on every case → AC-20, AC-19
- Case edited or deleted, agent or skill changed during a run → AC-16, AC-37
- Case deleted after runs used it → AC-9
- Duplicate case name → AC-10
- Duplicate case from the same finding → AC-11
- Save fails → AC-13
- Unknown cost → AC-25
- Compare across dataset versions → AC-31; trend across dataset versions → AC-47
- Promote of the current version → AC-50
- Single-case runs mixed into history → AC-56
- Strategy switching to map-reduce on a large case diff → AC-14 (strategy recorded)
- Non-deterministic model output between identical runs → open question Q15 (one trial,
  documented limitation)
- Agent deleted → open question Q3
- Very large diff / many expectation items → External contracts (limits)

## External contracts
All eval request and response schemas live in one dedicated contract file, byte-identical in
`server/src/vendor/shared` and `client/src/vendor/shared` (AC-38). The existing starter
`EvalCase`/`EvalRun`/`EvalDashboard` shapes may be reused or replaced inside that file.

| Contract | Change | Rules | On invalid input |
|----------|--------|-------|------------------|
| `POST /agents/:id/eval-runs` | new | Body optional: `{ case_id?: uuid }` (present = single-case run). Response 202 `{ run_id, status: 'queued' }`. | 400 no cases / over 50 cases / case not owned by agent; 404 agent not in workspace; 409 active run `{ active_run_id }` |
| List and read runs (per owner, per run with case results) | new | Run: `id, owner_kind, owner_id, scope: full\|single_case, status: queued\|running\|done\|partial\|failed, progress {done, total}, dataset_version, agent_version, skill_versions [{skill_id, version}], provider, model, strategy, recall\|null, precision\|null, citation_accuracy\|null, invalid_citations, passed, scored, cost_usd\|null, duration_ms, ran_at, error\|null`. Case result: case name and expectation copy, `status: passed\|failed\|error`, kept findings, dropped findings with reason, matches, cost, duration. | 404 when not in workspace |
| Case CRUD for agents (and, P2, skills); draft from a finding | new | Case: `name` 1-120 chars, trimmed, unique per owner; `input_diff` required, non-empty, max 200 KB, must parse as a unified diff; `input_meta { title?, body? }` strings, body max 20 KB; `expected_output` array of 0-20 expectation items (*Definitions*), `start_line`/`end_line` integers ≥ 1; `notes` optional, max 2 KB; `source_finding_id` optional; unknown fields rejected. The finding draft endpoint persists nothing. | 400 with field errors (incl. AC-7 reasons); 409 duplicate name |
| Promote (P1) | new or reuse of `PUT /agents/:id` | Input: agent id and target agent version; result: agent with a new version whose config equals the target snapshot. | 404 unknown version; 400 target is current |
| Skill eval run (P2) | new | Requires `host_agent_id` (uuid, same workspace). | 400 missing host; 404 host not found |
| Eval dashboard (P1) | new | Per-agent cards and recent runs across the workspace; per-agent trend with dataset version per point. Full runs only. | — |
| DB | new migration 0015 | Run-level storage with snapshot; per-case results that are NOT deleted when the case is deleted; per-owner dataset version; source finding id on cases. | — |

Authorized exceptions to do-not-touch (user decision, this spec only): editing
`server/src/vendor/shared/` and `client/src/vendor/shared/` for the dedicated eval contract
file, one drizzle-generated migration `0015` in `server/src/db/migrations/`, and one nav
item in `client/src/vendor/ui/nav.ts`.

## Non-functional requirements
- **No LLM in scoring**: scoring is a pure function, verified by AC-36.
- **Cost**: one model call sequence per case per run (the engine's own retries included);
  50-case cap per full run; cost shown per case and per run.
- **Hermetic checks**: `verify:l06` runs without Docker, network or API keys.
- **Security**: every eval route is scoped to the caller's workspace and checks that the
  agent, skill, case, run and finding belong to it (no cross-workspace ids).
- **Accessibility**: run checkboxes, Compare, tabs and the modal are keyboard operable; metric
  deltas are not conveyed by colour alone (sign or arrow plus text); trend tooltips also open
  on focus (AC-46).
- **Observability**: each errored case stores its reason; an interrupted run is visible as
  `failed` with reason (AC-24).

## Inputs and provenance
| Input | Source | Trust | On error |
|-------|--------|-------|----------|
| Finding file, lines, severity, category, title | `findings` row (model output, grounded) | untrusted text | draft still opens; user edits |
| Frozen diff | finding file's `pr_files` patch, or user paste | untrusted | AC-6 / 400 |
| PR title and body | PR row, or user edit | untrusted | omitted when empty |
| Expectation JSON | user | untrusted | 400 field errors |
| Agent config, skill bodies | `agents`, `agent_versions`, `skills` snapshot at run start | trusted config | run rejected if agent missing |
| Model output | LLM provider | untrusted | case `error` (AC-20) |
| Cost | provider usage or price book | — | unknown (AC-25) |

## Untrusted inputs
- Case diffs, PR title/body and finding text are repository or model content. They reach the
  model only inside the engine's untrusted fences (diff and PR description sections), never
  as instructions.
- Expectation JSON, case names and notes are validated against the contract limits above;
  nothing in them is executed or evaluated.
- Model output (findings) is stored as data and rendered as plain text; diff, prompt diff,
  finding text and case text are never rendered as HTML.
- Seeded diffs contain only obviously fake secrets (AC-34).

## Open questions
All are non-blocking: the spec can be approved and planned. Items marked "default taken" use
spec-creator's recommendation, adopted by the user's instruction but not yet confirmed point by
point.
- [NEEDS CLARIFICATION] (non-blocking) Default taken, not yet confirmed by the user: scoring lives in a pure domain function in the server eval module, not in reviewer-core — affects: placement only (Q4)
- [NEEDS CLARIFICATION] (non-blocking) Default taken, not yet confirmed by the user: the frozen diff is the finding file's patch only, with manual paste as fallback — affects: AC-1, AC-6 (Q5)
- [NEEDS CLARIFICATION] (non-blocking) Default taken, not yet confirmed by the user: eval context = prompt, model, strategy, skills, PR title/body; no repo-intel, intent, project context — affects: AC-15 (Q6)
- [NEEDS CLARIFICATION] (non-blocking) Default taken, not yet confirmed by the user: version identity = agent version + skill id→version list + model + full snapshot; per-owner integer dataset version bumped on create, edit, delete — affects: AC-4, AC-8, AC-9, AC-14 (Q7)
- [NEEDS CLARIFICATION] (non-blocking) Default taken, not yet confirmed by the user: seed fixture with ≥ 8 cases on one built-in agent (which one is the planner's choice) plus 2 seeded runs — affects: AC-34 (Q9)
- [NEEDS CLARIFICATION] (non-blocking) Default taken, not yet confirmed by the user: case names unique per owner; edit covers name, diff, PR meta, expectation, notes — affects: AC-8, AC-10 (Q13)
- [NEEDS CLARIFICATION] (non-blocking) Default taken, not yet confirmed by the user: compare only within one owner; runs use the current config only — affects: AC-30, Non-goals (Q14)
- [NEEDS CLARIFICATION] (non-blocking) Default taken, not yet confirmed by the user: one trial per case; small deltas may be model noise — affects: AC-39, AC-40 (Q15)
- [NEEDS CLARIFICATION] (non-blocking) Default taken, not yet confirmed by the user: no cancel; 50-case cap; 30-minute interrupt timeout; no USD cap — affects: AC-22 to AC-24 (Q17)
- [NEEDS CLARIFICATION] (non-blocking) Default taken, not yet confirmed by the user: progress by polling every ≤ 2 s, not SSE — affects: AC-26 (Q18)
- [NEEDS CLARIFICATION] (non-blocking) Default taken, not yet confirmed by the user: cases are independent of later finding changes; duplicate-from-finding allowed with a warning — affects: AC-11, AC-12 (Q20)
- [NEEDS CLARIFICATION] (non-blocking) Default taken, not yet confirmed by the user: expectation item schema and empty-list semantics as in *Definitions* — affects: AC-7, AC-17 (Q21)
- [NEEDS CLARIFICATION] (non-blocking) Default taken, not yet confirmed by the user: when an agent is deleted, its cases and eval runs are deleted; a deleted case keeps its past results — affects: AC-9, DB contract (Q3)
- [NEEDS CLARIFICATION] (non-blocking) Default taken, not yet confirmed by the user: alert threshold of 2 percentage points; Promote creates a new agent version from the target snapshot; skill runs need a host agent — affects: AC-48, AC-49, AC-59 (Q23)
- [NEEDS CLARIFICATION] (non-blocking) Which skill is "the L02 skill" for the `evals/skills/<skill>/` case set (the folder holds only `unit-testing` today) — affects: AC-61 (Q22)
