# Spec: Eval Pipeline (L06): regression set for review agents
Spec ID: SPEC-03
Status: implemented
Packages: server, client
Supersedes: —

Course homework name: **Eval Pipeline (L06)**. This spec holds the homework acceptance criteria
plus `verify:l06` (tier P0, AC-1 to AC-41, AC-62, AC-63). The rest of the design mockups (P1,
AC-42 to AC-56) and the homework's additional tasks (P2, AC-57 to AC-61) live in
[SPEC-04 Eval Dashboard and extras](SPEC-04-eval-dashboard-and-extras.md), which depends on
this spec. AC ids are shared between the two specs and never reused.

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
- **Starter eval tables, unused.** `eval_cases` (owner_kind `skill|agent`, owner_id with no
  FK, name, input_diff, input_files, input_meta, expected_output, notes) and a per-case
  `eval_runs` whose `case_id` cascades on case delete, so history dies with the case; there is
  no run-level row, status, snapshot, dataset version, agent version or model
  (`server/src/db/schema/eval.ts:7-35`).
- **Starter eval contracts, unused.** `EvalCaseInput`, `EvalRunRecord`, `EvalDashboard` etc.
  (`server/src/vendor/shared/contracts/eval-ci.ts:20-89`), `EvalRun`, `EvalCase`
  (`server/src/vendor/shared/contracts/knowledge.ts:50-84`), all re-exported with `export *`
  from the barrel (`server/src/vendor/shared/index.ts:21,24`). The server and client copies of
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
  (`client/src/app/agents/[id]/_components/AgentEditor/constants.ts:11-15`).
- **Seed.** The seeded review has no agent and only `src/config.ts` has a patch
  (`server/src/db/seed.ts:176-181`, `:192-205`), so seeded findings alone cannot make a
  usable case set. Built-in agents are inserted directly at `version: 1` without
  `agent_versions` rows (`server/src/db/seed.ts:240-305`), and the seeded prompts are
  hand-copied from `docs/agent-prompts/` and can drift from them (`server/INSIGHTS.md`,
  entry 2026-11-26).

## Goals / Non-goals
**Goals**
- Turn an accepted finding into a `must_find` case and a dismissed one into a `must_not_flag`
  case, reviewed and editable before it is saved.
- Run an agent's current config over a frozen snapshot of its cases and score it in code
  (no LLM): recall, precision, citation accuracy (grounding), invalid-citation count, pass x/N.
- Keep run history with model, agent version, skill versions, dataset version and cost, and
  compare two runs.
- A hermetic `cd server && pnpm verify:l06` (vitest only, no model).

**Non-goals**
- Everything in SPEC-04: sidebar item, Eval Dashboard pages, Run all agents, trend chart,
  alert banner, Promote, the case modal's Files tab / Finding skeleton / last result,
  per-case "Run case" and "Run on save" (single-case runs), the manual Case Editor, skill-owned
  evals and the `evals/skills/` case set.
- LLM-as-judge for matching. An explanation-quality score, if ever added, is a separate
  metric and is not part of this spec.
- Multiple trials per case (one trial per case; non-determinism is a documented limitation).
- Replaying a past agent version (runs always use the current config).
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
- As an agent author, I want to compare two runs side by side with the prompt diff, so that I
  can tell which config is better.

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
    findings the dataset does not list); `null` when there are no kept findings. Limitation:
    an incomplete dataset makes precision pessimistic, and on small sets one extra finding
    moves it by many points;
  - citation accuracy (grounding) = kept / (kept + dropped); `null` when both are 0;
  - invalid citations = number of dropped findings;
  - case pass = every `must_find` item matched AND no kept finding matches a `must_not_flag`
    item; a case with an empty expectation list passes iff it has zero kept findings;
  - pass x/N = passed cases / scored cases.
- **Full run**: a run over all cases of an owner. (Single-case runs are defined in SPEC-04.)
- **Counted run**: a full run whose status is `done` or `partial`. Only counted runs feed
  metric tiles, deltas ("previous run" means the previous counted run), trends and alerts.
  Runs in `failed`, `queued` or `running` appear in history only.
- **Matching limitations** (documented, not fixed by this spec): matching ignores the finding's
  meaning, so a finding on the right lines about a different problem still counts as a hit;
  renamed files match only on the new path; a case's lines refer to its frozen diff, not to
  the live repository.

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
  owner's dataset version by 1 in the same transaction, so no case write is ever stored
  without its version bump.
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
  dataset version by 1 in the same transaction.
- **AC-9** (event-driven): WHEN the user deletes a case and confirms, the system shall remove
  it from the owner's case list, bump the dataset version by 1 in the same transaction and
  keep every past run result that used it.
- **AC-10** (unwanted): IF the user saves a case whose name already exists for the same owner,
  THEN the system shall reject it with 409 and `{ field: 'name' }`, shown as a field error on
  Name.
- **AC-11** (unwanted): IF a case is created from a finding that already has a case, THEN the
  system shall warn "A case from this finding already exists" and still allow saving.
- **AC-12** (ubiquitous): The system shall store the source finding id on a case made from a
  finding for traceability only (no foreign key); a later accept/dismiss flip, re-review or
  deletion of the finding shall not change the case.
- **AC-13** (unwanted): IF the save request fails, THEN the system shall keep the modal open
  with every field as the user left it and show the error.
- **AC-63** (ubiquitous): The "Turn into eval case" action shall be offered on every finding
  card that offers Accept and Dismiss, and nowhere else.

Runs
- **AC-14** (event-driven): WHEN the user starts a run for an agent (`POST /agents/:id/eval-runs`),
  the system shall store a run in status `queued` holding a snapshot of every case of that
  agent (diff, PR meta, expectation, name), the dataset version, the agent version, the
  provider, the model, the strategy, the system prompt, and the linked enabled skills with
  each skill's id, version and body, and return the run id with 202.
- **AC-15** (ubiquitous): The system shall execute each case of a run with exactly the agent
  config captured in the snapshot: system prompt, model, strategy and the snapshot's skills,
  one fixed task line that is the same for every case, and the case's PR title and body passed
  only as the engine's untrusted, fenced PR-description input (the engine truncates the body);
  no repo-intel, intent or project context.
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
  or `running`, THEN the system shall reject it with 409 and `{ active_run_id }`; this holds
  for two concurrent requests too, because the store itself allows at most one active run per
  owner.
- **AC-23** (unwanted): IF an agent has more than 50 cases, THEN the system shall reject a full
  run with 400 stating the limit.
- **AC-24** (unwanted): IF a run has stayed `queued` or `running` for more than 30 minutes,
  THEN the system shall persist it as `failed` with reason "interrupted" the next time that
  owner's runs are read or a run is started for that owner, and allow a new run.
- **AC-25** (ubiquitous): The system shall show cost as unknown, never as `$0.00`, when the
  provider reported no cost and no price-book estimate exists; a run's total cost shall be
  unknown (`null`) when the cost of any of its cases is unknown.
- **AC-62** (event-driven): WHEN an agent is deleted, the system shall delete that agent's eval
  cases, eval runs and case results, and its dataset version.

Display
- **AC-26** (state-driven): WHILE a run is `queued` or `running`, the Evals tab shall show its
  progress as "k/N cases" refreshed at least every 2 seconds, and a toast when it finishes.
- **AC-27** (ubiquitous): The Evals tab shall show the latest counted run's recall, precision,
  citation accuracy (labelled "Citation accuracy (grounding)"), invalid-citation count and
  pass x/N, each with its delta versus the previous counted run; a `null` metric shows "n/a".
- **AC-28** (ubiquitous): The Evals tab shall list the owner's cases with name, result line
  ("expected N finding(s), got M"), a severity·category badge of the first expectation item
  (or "empty []"), and last status (passed, failed, error, never run), plus edit and delete
  actions. (The per-case run action is AC-55 in SPEC-04.)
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
  AC-7, and 2 completed runs of that agent, made without any model call; any secret-like
  string in seeded diffs shall be obviously fake.
- **AC-64** (event-driven): WHEN the seed creates the chosen agent fresh (it has no
  `agent_versions` rows), the seed shall record agent version 1 as an older baseline variant of
  its config and version 2 as the current seeded config, set the agent to version 2, and give
  the two seeded runs versions 1 and 2; version 2's system prompt shall match the agent's
  prompt in `docs/agent-prompts/`. WHEN the agent already has version rows, the seed shall not
  add or change any.
- **AC-35** (ubiquitous): `cd server && pnpm verify:l06` shall run vitest only, make no model
  or network call, and pass when Docker is absent; it shall cover at least AC-17, AC-36,
  AC-37, AC-38 and AC-39.
- **AC-36** (ubiquitous): A test shall show that a `must_find` item counts as matched on same
  file plus overlapping lines (including partial overlap and a missing `end_line`) and not on
  a different file or disjoint lines; that a kept finding matching a `must_not_flag` item
  lowers precision and fails the case; and that scoring calls no LLM (spy provider never
  invoked).
- **AC-37** (ubiquitous): A hermetic test at the service level, with a fake LLM and an
  in-memory fake case and run store, shall show that editing and deleting a case after a run
  started leaves that run's inputs and results unchanged (AC-16). A database-backed proof
  belongs only to AC-41.
- **AC-38** (ubiquitous): A test shall show that the dedicated eval contract file is
  byte-identical in `server/src/vendor/shared` and `client/src/vendor/shared`; the check
  covers only that file.
- **AC-39** (ubiquitous): A sensitivity test with a fake LLM whose output depends on the
  system prompt shall run the seeded case set three times (baseline prompt, modified prompt,
  deliberately bad prompt) and show recall and/or precision move in the expected direction
  between baseline and bad prompt, and at least one metric differ between baseline and
  modified prompt.
- **AC-40** (ubiquitous): A manual check against a real model shall run baseline, modified
  and deliberately bad prompts on the seeded set and record the three runs' metrics, model and
  date in `server/docs/eval-pipeline.md`, showing at least one metric changing visibly between
  them.
- **AC-41** (optional): WHERE Docker is available, an integration test shall apply the
  migrations and exercise the case and run routes end to end with a fake LLM, including
  AC-16 and AC-22 against the real database; WHERE Docker is absent, it shall be skipped, not
  failed.

AC-42 to AC-61 are defined in [SPEC-04](SPEC-04-eval-dashboard-and-extras.md).

## Edge cases
- Accepted finding later dismissed, re-reviewed or deleted → AC-12
- Finding's review has no agent (seed) → AC-5
- Finding without Accept/Dismiss buttons → AC-63
- Finding's file has no patch, or the head moved and lines no longer match → AC-6, AC-7
- Expectation outside every hunk / file not in diff → AC-7
- Missing `end_line`, reversed range, partial overlap → *Definitions*, AC-36
- One finding overlapping two expectation items, or two findings on one item → *Definitions*
  (one-to-one matching), AC-17
- Renamed file → *Definitions* (new-side path only), AC-17
- Unlisted true finding returned by the agent → *Definitions* (counts as false positive), AC-17
- Finding dropped by grounding → *Definitions* (only in invalid citations), AC-18
- Run with no `must_find` items / no kept findings → *Definitions* (`null`), AC-27
- Empty-expectation case → *Definitions*, AC-17
- Failed or still-running run next to counted runs → *Definitions* (counted run), AC-27
- Agent with 0 cases → AC-21
- Double click / two concurrent run requests → AC-22
- More than 50 cases → AC-23
- Server restart mid-run → AC-24
- Model call fails on one case / on every case → AC-20, AC-19
- Some case costs unknown → AC-25
- Case edited or deleted, agent or skill changed during a run → AC-16, AC-37
- Case deleted after runs used it → AC-9
- Agent deleted → AC-62
- Duplicate case name → AC-10
- Duplicate case from the same finding → AC-11
- Save fails → AC-13
- Compare across dataset versions → AC-31
- Seed re-run on an agent that already has versions → AC-64
- Strategy switching to map-reduce on a large case diff → AC-14 (strategy recorded)
- Non-deterministic model output between identical runs → open question Q15 (one trial,
  documented limitation)
- Very large diff / many expectation items → External contracts (limits)

## External contracts
**Eval contract file.** All eval request and response schemas live in one new file,
`contracts/eval.ts`, byte-identical in `server/src/vendor/shared/` and
`client/src/vendor/shared/` (AC-38). It is self-contained: it imports only `zod`. Because both
barrels re-export with `export *`, every name it exports is new and does not collide with an
existing export of `knowledge.ts` or `eval-ci.ts` (`EvalCase`, `EvalRun`, `EvalCaseInput`,
`EvalRunRecord`, `EvalRunResult`, `EvalTrendPoint`, `EvalDashboard`, `EvalPerTrace`,
`EvalOwnerKind`); for example `EvalCaseDto`, `EvalSuiteRun`. The starter eval shapes stay
untouched and unused. Both barrels (`server/src/vendor/shared/index.ts`,
`client/src/vendor/shared/index.ts`) get exactly one added line:
`export * from './contracts/eval.js';`.

| Contract | Change | Rules | On invalid input |
|----------|--------|-------|------------------|
| `POST /agents/:id/eval-runs` | new | Empty body starts a full run. The body field `case_id` is reserved for SPEC-04 (single-case runs) and is not accepted by this spec. Response 202 `{ run_id, status: 'queued' }`. The run executes inside the API process after the response. | 400 no cases / over 50 cases / unknown body field; 404 agent not in workspace; 409 `{ active_run_id }` |
| List and read runs (per owner; one run with its case results) | new | Run: `id, owner_kind, owner_id, scope ('full'; 'single_case' reserved for SPEC-04), status: queued\|running\|done\|partial\|failed, progress {done, total}, dataset_version, agent_version, skill_versions [{skill_id, version}], provider, model, strategy, recall\|null, precision\|null, citation_accuracy\|null, invalid_citations, passed, scored, cost_usd\|null, duration_ms, ran_at, error\|null`. Case result: case name and expectation copy, `status: passed\|failed\|error`, kept findings, dropped findings with reason, matches, cost\|null, duration. | 404 when not in workspace |
| Case CRUD for agents; draft from a finding | new | Case: `name` 1-120 chars, trimmed, unique per owner; `input_diff` required, non-empty, max 200 KB, must parse as a unified diff; `input_meta { title?, body? }` strings, body max 20 KB; `expected_output` array of 0-20 expectation items (*Definitions*), `start_line`/`end_line` integers ≥ 1; `notes` optional, max 2 KB; `source_finding_id` optional; unknown fields rejected. The finding draft endpoint persists nothing. | 400 with field errors (incl. AC-7 reasons); 409 `{ field: 'name' }` |
| DB | new drizzle-generated migration 0015 | Run-level storage with snapshot; per-case results that are NOT deleted when the case is deleted; a per-owner dataset version stored in its own table and bumped in the same transaction as each case write; at most one `queued`/`running` run per owner, enforced by the database; `source_finding_id` on cases without a foreign key; agent delete removes the owner's cases, runs, results and dataset version (AC-62; `owner_id` has no FK, so this is explicit). | — |

Authorized exceptions to do-not-touch (user decision, this spec only): the new
`contracts/eval.ts` in `server/src/vendor/shared/` and `client/src/vendor/shared/`, the one
barrel line in each of their `index.ts`, and one drizzle-generated migration `0015` in
`server/src/db/migrations/`. (The `client/src/vendor/ui/nav.ts` exception belongs to SPEC-04.)

## Non-functional requirements
- **No LLM in scoring**: scoring is a pure function, verified by AC-36.
- **Cost**: one model call sequence per case per run (the engine's own retries included);
  50-case cap per full run; cost shown per case and per run.
- **Hermetic checks**: `verify:l06` runs without Docker, network or API keys.
- **Security**: every eval route is scoped to the caller's workspace and checks that the
  agent, case, run and finding belong to it (no cross-workspace ids).
- **Accessibility**: run checkboxes, Compare, tabs and the modal are keyboard operable; metric
  deltas are not conveyed by colour alone (sign or arrow plus text).
- **Observability**: each errored case stores its reason; an interrupted run is visible as
  `failed` with reason "interrupted" (AC-24).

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
  as instructions or as part of the fixed task line.
- Expectation JSON, case names and notes are validated against the contract limits above;
  nothing in them is executed or evaluated.
- Model output (findings) is stored as data and rendered as plain text; diff, prompt diff,
  finding text and case text are never rendered as HTML.
- Seeded diffs contain only obviously fake secrets (AC-34).

## Open questions
All are non-blocking: the spec can be approved and planned. Items marked "default taken" use a
recommendation (spec-creator's or the planner's) adopted by the user's instruction but not yet
confirmed point by point.
- [NEEDS CLARIFICATION] (non-blocking) Default taken, not yet confirmed by the user: scoring lives in a pure domain function in the server eval module, not in reviewer-core — affects: placement only (Q4)
- [NEEDS CLARIFICATION] (non-blocking) Default taken, not yet confirmed by the user: the frozen diff is the finding file's patch only, with manual paste as fallback — affects: AC-1, AC-6 (Q5)
- [NEEDS CLARIFICATION] (non-blocking) Default taken, not yet confirmed by the user: eval context = prompt, model, strategy, skills, a fixed task line, PR title/body via the fenced PR-description input; no repo-intel, intent, project context — affects: AC-15 (Q6)
- [NEEDS CLARIFICATION] (non-blocking) Default taken, not yet confirmed by the user: version identity = agent version + skill id→version list + model + full snapshot; per-owner integer dataset version in its own table, bumped in the same transaction as case create, edit, delete — affects: AC-4, AC-8, AC-9, AC-14 (Q7)
- [NEEDS CLARIFICATION] (non-blocking) Default taken, not yet confirmed by the user: seed fixture with ≥ 8 cases on one built-in agent (which one is the planner's choice), 2 seeded runs on agent versions 1 and 2 — affects: AC-34, AC-64 (Q9)
- [NEEDS CLARIFICATION] (non-blocking) Default taken, not yet confirmed by the user: case names unique per owner (409 `{field:'name'}`); edit covers name, diff, PR meta, expectation, notes — affects: AC-8, AC-10 (Q13)
- [NEEDS CLARIFICATION] (non-blocking) Default taken, not yet confirmed by the user: compare only within one owner; runs use the current config only — affects: AC-30, Non-goals (Q14)
- [NEEDS CLARIFICATION] (non-blocking) Default taken, not yet confirmed by the user: one trial per case; small deltas may be model noise — affects: AC-39, AC-40 (Q15)
- [NEEDS CLARIFICATION] (non-blocking) Default taken, not yet confirmed by the user: no cancel; 50-case cap; 30-minute interrupt applied on read and on run start; one active run per owner enforced by the database; run executes in-process after the 202; no USD cap; run cost null if any case cost is unknown — affects: AC-22 to AC-25 (Q17)
- [NEEDS CLARIFICATION] (non-blocking) Default taken, not yet confirmed by the user: progress by polling every ≤ 2 s, not SSE — affects: AC-26 (Q18)
- [NEEDS CLARIFICATION] (non-blocking) Default taken, not yet confirmed by the user: cases are independent of later finding changes (no FK to the finding); duplicate-from-finding allowed with a warning — affects: AC-11, AC-12 (Q20)
- [NEEDS CLARIFICATION] (non-blocking) Default taken, not yet confirmed by the user: expectation item schema and empty-list semantics as in *Definitions* — affects: AC-7, AC-17 (Q21)
- [NEEDS CLARIFICATION] (non-blocking) Default taken, not yet confirmed by the user: deleting an agent deletes its cases, runs, results and dataset version; deleting a case keeps its past results — affects: AC-9, AC-62 (Q3)

## Implementation
Implemented by `/sdd-run-lite` on 2026-12-12 (plan [2026-12-11-eval-pipeline](../docs/plans/2026-12-11-eval-pipeline.md), base `a5129ae`). Paths: `EVAL` = `server/src/modules/eval`, `TAB` = `client/src/app/agents/[id]/_components/AgentEditor/_components/EvalsTab`. AC-1..16, 18..21, 23, 25..33 and 63 were confirmed by the reviewer from symbols, test titles and green suites, not line by line. AC-40 was checked by the manual real-model run on 2026-12-12 (plan step 20).

| AC | Where |
|----|-------|
| AC-1..AC-13 | `EVAL/service.ts:51` (`draftFromFinding`), `:120,129,138` (case CRUD); `client/src/components/eval-case-modal/`, `client/src/components/finding-card/eval-case-action.tsx`; tests `server/test/eval-service.test.ts`, `client/src/components/eval-case-modal/EvalCaseModal.test.tsx`, `client/src/components/finding-card/FindingCard.test.tsx` |
| AC-14..AC-16, AC-18..AC-21, AC-23 | `EVAL/service.ts:147` (`startRun`), `EVAL/run-executor.ts:31` (`execute`); tests `server/test/eval-service.test.ts:308,416`, `server/test/eval-routes.test.ts` |
| AC-17, AC-36 | `EVAL/helpers.ts:54` (`matchCase`), `:83` (`scoreCase`); test `server/test/eval-helpers.test.ts:45,94,171` |
| AC-22 | `EVAL/repository.ts:186` (`insertRun`), partial unique index in `server/src/db/migrations/0015_eval_pipeline.sql`; tests `server/test/eval-routes.test.ts:146`, `server/test/eval.it.test.ts:130` |
| AC-24 | `EVAL/helpers.ts:159` (`isInterrupted`), `EVAL/repository.ts:224` (`sweepInterrupted`); tests `server/test/eval-helpers.test.ts:189`, `server/test/eval-service.test.ts:286` |
| AC-25 | `EVAL/helpers.ts:127` (`aggregateRun`); tests `server/test/eval-service.test.ts:308`, `TAB/helpers.test.ts` |
| AC-26..AC-33 | `TAB/`, `client/src/lib/hooks/eval.ts`; tests `TAB/helpers.test.ts`, `TAB/EvalsTab.test.tsx` |
| AC-34, AC-64 | `server/src/db/seed-evals.ts:271` (`planSeedEval`), `server/src/db/seed.ts:377`; tests `server/test/eval-seed.test.ts:52,69`, `server/test/eval.it.test.ts:66` |
| AC-35 | `server/package.json` (`verify:l06`, 7 files, 94 tests green) |
| AC-37 | `EVAL/run-executor.ts:31` (conditional writes); test `server/test/eval-service.test.ts:416` |
| AC-38 | `server/src/vendor/shared/contracts/eval.ts`, `client/src/vendor/shared/contracts/eval.ts`; test `server/test/eval-contract-identity.test.ts:12` |
| AC-39 | `server/src/db/seed-evals.ts`; test `server/test/eval-sensitivity.test.ts:50` |
| AC-40 | `server/docs/eval-pipeline.md` (Results of the real-model check): baseline v2 8/10, modified v3 10/10, bad v4 5/10 on dataset v10, 2026-12-12 |
| AC-41 | `server/test/eval.it.test.ts` |
| AC-62 | `server/src/modules/agents/service.ts:81-83` (`delete`), `EVAL/repository.ts:317` (`deleteOwnerData`); tests `server/test/agents-delete-eval.test.ts:28`, `server/test/eval.it.test.ts:175` |
| AC-63 | `client/src/components/finding-card/FindingCard.tsx`; tests `FindingsPanel.test.tsx`, `DiffTab.test.tsx` |
