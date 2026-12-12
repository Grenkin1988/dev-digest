# Eval Pipeline (server)

Type: reference. Spec: [SPEC-03](../../specs/SPEC-03-eval-pipeline.md). Plan: [2026-12-11-eval-pipeline](../../docs/plans/2026-12-11-eval-pipeline.md).

The eval pipeline scores an agent's current config against a set of curated cases. A case is a frozen diff plus an expectation list (`must_find` / `must_not_flag`). Scoring is mechanical: no model judges the result (`src/modules/eval/run-executor.ts:20-22`). It lives in `src/modules/eval/` and runs only for agent owners (`constants.ts:28-29`, `AGENT_OWNER`). This page covers the P0 scope (AC-1..41, AC-62..64) and, in the SPEC-04 section below, the dashboard, Run all, Promote, single-case runs and skill-owned evals.

## Data flow

```mermaid
flowchart LR
  F[Accepted or dismissed finding] -->|GET eval-case-draft| D[Draft case]
  D -->|author reviews, POST or PUT| C[(eval_cases)]
  C -->|same transaction| V[(eval_datasets version +1)]
  C -->|POST eval-runs: repeatable read| S[Run snapshot in eval_suite_runs]
  S -->|schedule, after the 202| X[EvalRunExecutor]
  X -->|one reviewPullRequest per case| R[reviewer-core]
  R -->|kept and dropped findings| M[scoreCase]
  M --> P[(eval_case_results)]
  P --> A[aggregateRun]
  A --> T[(run metrics, status, cost)]
```

1. **Case from a finding.** `draftFromFinding` rejects an `open` finding with 400 (`service.ts:55-57`). An accepted finding becomes a `must_find` item, a dismissed one a `must_not_flag` item (`service.ts:61-69`). The diff is the finding file's `pr_files.patch` with git headers added (`service.ts:71-78`, `helpers.ts:167-171` `wrapFilePatch`). `diff_notice` is `no_patch` when the file has no patch and `lines_not_covered` when no hunk covers the cited lines (`service.ts:73-78`). The draft saves nothing. A missing owner agent gives `owner_agent_id: null` (`service.ts:80,91`), and a case already made from the finding gives `existing_case_id` (`service.ts:81,92`).
2. **Case save.** The body is validated in the service with the strict `EvalCaseSave` schema, so every failure is a 400 and not a route-level 422 (`service.ts:238-243`). The diff must parse to at least one file (`service.ts:244-249`). Every item must be citable in the diff, judged by reviewer-core `groundFindings` (`service.ts:250-258`, `helpers.ts:195-201` `uncitableItems`). A duplicate name gives 409 with `details.field: 'name'` (`service.ts:270-272`). The unique index is case-sensitive on `(owner_kind, owner_id, name)` (`migrations/0015_eval_pipeline.sql:67`).
3. **Dataset version.** Create, edit and delete each bump the owner's `eval_datasets` version in the same transaction as the case write (`repository.ts:120` create, `:146` edit, `:163` delete, all through `bumpDataset` at `:354`).
4. **Run snapshot.** `startRun` reads the case set and dataset version in one `repeatable read` transaction (`repository.ts:168-184`). It freezes the system prompt, strategy, enabled skills (`id, version, name, description, body`) and every case into the run row (`service.ts:169-193`). The run also records the agent version, model and provider (`service.ts:171-180`). Later edits to the agent, skills or cases do not change a run in flight (AC-37, test `test/eval-service.test.ts:416`).
5. **Executor.** `schedule` runs the executor after the route answers 202 (`service.ts:201-202`). In production `schedule` is fire-and-forget and logs a crash (`platform/container.ts:233-236`). It is not a `JobRunner`, because a job runner retries a throwing handler. Cases run one after another, each as one `reviewPullRequest` call with the snapshot's prompt, model, strategy and skills, the fixed task line `EVAL_TASK_LINE`, and the PR title and body as the fenced description (`run-executor.ts:73-85`, `constants.ts:17-20`). No repo map, callers, specs or intent are passed.
6. **Scoring.** Each case is scored by `scoreCase` (`run-executor.ts:87`), saved (`run-executor.ts:41`), then the run is aggregated by `aggregateRun` and finished (`run-executor.ts:45-59`).

## Metrics

All metrics are computed in `helpers.ts` with no I/O. Aggregates are micro-averaged over the **scored** cases, that is, every case except those with status `error` (`helpers.ts:127-128`).

| Metric | Definition | `null` when | Evidence |
|--------|------------|-------------|----------|
| Recall | matched `must_find` items / all `must_find` items | no `must_find` item in the scored cases | `helpers.ts:130-131,136` |
| Precision | matched `must_find` items / all kept findings | no kept finding | `helpers.ts:132,137` |
| Citation accuracy | kept / (kept + dropped) | nothing kept and nothing dropped | `helpers.ts:132-133,138` |
| Invalid citations | count of findings that grounding dropped | never (0 when none) | `helpers.ts:139` |
| Pass x/N | `passed` = scored cases with status `passed`; `N` = `scored` | never | `helpers.ts:140-141` |
| Cost | sum of case costs | any case cost is `null`, errored cases included | `helpers.ts:134,142` |
| Duration | sum of case durations | never | `helpers.ts:143` |

Notes on the definitions:

- A kept finding that hits a `must_not_flag` item is still a kept finding. It is not a matched `must_find`, so it lowers precision (`helpers.ts:86-88,137`).
- "Dropped" findings are the ones reviewer-core grounding removed because they cite lines outside the diff. `kept` and `dropped` come from the engine result (`run-executor.ts:86-87`). Citation accuracy therefore measures grounding, not correctness.
- Case status: a case **passes** when every `must_find` item is matched and no kept finding hit a `must_not_flag` item. An empty expectation list passes only if nothing was kept (`helpers.ts:89-92`).
- Case statuses are `passed`, `failed`, `error` (`contracts/eval.ts:88`).
- Run status: `failed` when nothing was scored, `done` when no case errored, `partial` otherwise (`helpers.ts:147-151`). Active states are `queued` and `running` (`contracts/eval.ts:134`).
- A case error never throws out of the executor. It becomes an `error` result with `safeErrorSummary(err)` as its text, so the raw model reply is not stored (`run-executor.ts:108-134`).

### Cost null rule

- A case with a provider cost uses it. Otherwise cost is estimated from tokens and model, and is `null` when the model is unknown or there are no tokens (`reviews/cost.ts:22-28` `runCost`, used at `run-executor.ts:88-91`).
- On a `StructuredOutputError` the spend of every attempt is kept (`run-executor.ts:109-116`). Any other failure reports no tokens, so the case cost is `null` (`run-executor.ts:113-116`).
- One `null` case cost makes the run total `null` (`helpers.ts:134,142`). Clients show "—", never `$0.00`. A real spend that the provider did not report is therefore hidden in the total.
- Seeded runs store cost `0`, because they are scored from canned findings with no model call (`db/seed-evals.ts:329-331`).

## Matching rules and limits

`matchCase` pairs expectation items with kept findings one-to-one (`helpers.ts:50-66`):

- A missing `end_line` takes `start_line`. A reversed range is swapped (`helpers.ts:36-42`).
- A finding matches an item when the `file` strings are equal and the closed line ranges intersect (`helpers.ts:44-48`). Partial overlap counts.
- Items are visited in list order. Each takes the earliest still-free matching finding (`helpers.ts:57-64`).

Limitations:

- **Location only.** Severity, category and title are not compared. A finding with the wrong category on the right lines still matches.
- **Greedy, not optimal.** If a `must_find` item and a `must_not_flag` item both intersect one finding, the item that comes first in the list takes it. The other item gets no match, which changes the verdict.
- **Exact file string.** A renamed or differently written path does not match.
- **One trial per case.** A small difference between two runs can be model noise. No run repeats a case.
- **Incomplete datasets make precision pessimistic.** A correct finding the dataset does not list counts as kept but unmatched.
- **Grounding is the citation check.** Citation accuracy follows the engine's grounding rules (`reviewer-core/src/grounding.ts`), not a separate check.
- **Header-less hunks.** The diff parser drops a file section with no `diff --git` line, which is why `wrapFilePatch` adds headers (`helpers.ts:163-171`). A hunk body line that starts with `+++ ` or `--- ` is misread by that parser. This is an existing parser limit and is not fixed here.

## Routes

Bodies are loose at the route (`z.unknown()`) and validated in the service, so failures are 400 with `error.details` (`routes.ts:14-16,33`). Every id is checked against the caller's workspace (404 otherwise).

| Method | Route | Behaviour | Evidence |
|--------|-------|-----------|----------|
| GET | `/findings/:id/eval-case-draft` | Draft case from an accepted or dismissed finding. Saves nothing. | `routes.ts:40-47`, `service.ts:51` |
| GET | `/agents/:id/eval-cases` | Cases with `last_result` (the newest run's result for that case id). | `routes.ts:49-56`, `service.ts:99-112` |
| POST | `/agents/:id/eval-cases` | Create. 201. Bumps dataset version. | `routes.ts:58-67`, `service.ts:120-127` |
| GET | `/eval-cases/:id` | One case. | `routes.ts:69-76`, `service.ts:114-118` |
| PUT | `/eval-cases/:id` | Edit. The source finding id is not changed. | `routes.ts:78-85`, `service.ts:129-136` |
| DELETE | `/eval-cases/:id` | Delete. Past results are kept (`eval_case_results.case_id` has no FK). | `routes.ts:87-94`, `service.ts:138-142` |
| POST | `/agents/:id/eval-runs` | Snapshot and queue a full run. 202 `{run_id, status:'queued'}`. | `routes.ts:96-105`, `service.ts:147-203` |
| GET | `/agents/:id/eval-runs` | History, newest first. Sweeps first. | `routes.ts:107-114`, `service.ts:205-211`, `repository.ts:289-301` |
| GET | `/eval-runs/:id` | Run with case results and snapshot system prompt. Sweeps first. | `routes.ts:116-123`, `service.ts:213-221` |

Start-run errors (`service.ts:147-198`):

| Status | Cause | `error.details` |
|--------|-------|-----------------|
| 400 | Any body field, `case_id` included (`EvalRunStart` is `.strict()`, `contracts/eval.ts:138`). Send `{}`: an empty body is rejected by Fastify. | `fields` |
| 400 | The agent has no cases | none |
| 400 | More than 50 cases (`constants.ts:4`) | `limit` |
| 404 | Unknown agent, or one in another workspace | none |
| 409 | A run is already queued or running for the agent | `active_run_id` |

The one-active-run limit is a partial unique index (`migrations/0015_eval_pipeline.sql:65`). The repository maps the unique violation to `{ activeRunId }` (`repository.ts:207-220`). A disabled agent may be evaluated: there is no `enabled` check in `startRun`.

Deleting an agent also deletes its cases, runs, results and dataset row through the injected `deleteEvalData` (`agents/service.ts:57,83`, `repository.ts:317-330`).

## Interrupt rule and its limit

A run stays active only while its executor runs in this process. To avoid runs stuck forever after a crash, a read or start marks a run `failed` with error `interrupted` when it was created more than 30 minutes ago and is still `queued` or `running`:

- The window is `INTERRUPT_AFTER_MS` (`constants.ts:7`), the text `INTERRUPTED_ERROR` (`constants.ts:10`).
- The sweep runs on list, on detail of an active run and on start (`service.ts:156,208,216-218,232-235`). The update is `repository.ts:224-244` (`sweepInterrupted`).
- The check measures from **creation**, not from the last progress (`helpers.ts:153-161`).

Known limitation (SI1, accepted): a healthy full run can last longer than 30 minutes (a case takes about 47 s, see `reviewer-core/INSIGHTS.md`, 2026-12-02; 50 cases is about 40 minutes). Any read or start after minute 30 then marks it `failed` / "interrupted", and a new run is allowed. The executor does not corrupt the row: every write is conditional on the run still being `queued` or `running` (`repository.ts:246-287`), so it stops quietly at its next write (`run-executor.ts:35,41`; the discard is logged at `:60`). The remaining cases are lost. The same quiet stop applies when the agent, and with it the run, is deleted mid-run.

## SPEC-04: dashboard, Run all, Promote, single-case and skill runs

Spec: [SPEC-04](../../specs/SPEC-04-eval-dashboard-and-extras.md). Plan: [2026-12-12-eval-dashboard-and-extras](../../docs/plans/2026-12-12-eval-dashboard-and-extras.md). This section covers AC-43..60, 65, 66, 68 and 70. The runs it adds go through the same snapshot and executor as the P0 runs above.

### Routes

All routes are in `src/modules/eval/routes.ts` unless noted. Every id is checked against the caller's workspace (404 otherwise).

| Method | Route | Behaviour | Evidence |
|--------|-------|-----------|----------|
| GET | `/eval/overview` | One card per agent that has cases, plus the 20 newest agent-owned runs of both scopes. | `routes.ts:140-143`, `service.ts:224-243` |
| POST | `/eval/run-all` | One full run per eligible agent. 202 `{started, skipped}`. | `routes.ts:145-150`, `service.ts:273-298` |
| GET | `/agents/:id/eval-dashboard?days=` | Tiles, trend, dataset changes and drop alerts. | `routes.ts:152-159`, `service.ts:246-267` |
| POST | `/agents/:id/eval-runs` | With `{case_id}`: a single-case run (`scope: 'single_case'`). With `{}`: a full run. | `service.ts:343-348,388-392` |
| POST | `/agents/:id/versions/:version/promote` | Copy a stored version's config onto the agent as a new version. 200 with the agent. | `agents/routes.ts:145-152`, `agents/service.ts:158-178` |
| GET | `/skills/:id/eval-cases` | The skill's cases with `last_result`. | `routes.ts:161-168`, `service.ts:126-141` |
| POST | `/skills/:id/eval-cases` | Create a skill case. 201. Bumps the skill's dataset version. | `routes.ts:170-179`, `service.ts:149-156` |
| POST | `/skills/:id/eval-runs` | Queue a skill run on a host agent, or one case. 202. | `routes.ts:181-190`, `service.ts:352-376` |
| GET | `/skills/:id/eval-runs` | The skill's run history, newest first. Sweeps first. | `routes.ts:192-199`, `service.ts:214-219` |

A skill's cases are edited and deleted through the existing `/eval-cases/:id` routes, which do not look at the owner kind (`service.ts:158-171`).

### Which runs count

Cards, tiles, trends and alerts use only **counted** runs: `scope` is `full` and status is `done` or `partial` (`dashboard.ts:19-22` `isCounted`; the same filter in SQL at `repository.ts:22` `COUNTED`). A `single_case` run is never counted, whatever its status. It still shows in run history and in the overview's recent-runs list (`repository.ts:341-352` `listRecentRunsByKind` has no scope filter). A `failed` or still-active run is not counted either.

A single-case run is a normal run over one case: the same snapshot, the same executor and the same metrics. `queueRun` swaps the case list for the chosen case and sets `scope: 'single_case'` (`service.ts:388-392`). The one-case run skips the empty and the 50-case checks (`service.ts:393-397`). A `case_id` that is not a case of this owner gives 400 with `details.fields.case_id` (`service.ts:203-206`). The one-active-run limit still applies, so a second run of any scope gives 409 (`service.ts:190-193`).

### Dashboard

`GET /agents/:id/eval-dashboard` returns `{agent_id, days, latest, previous, trend, dataset_changes, alerts}` (`service.ts:259-266`).

- **Range.** `days` is a whole number from 1 to 365, default 30 (`contracts/eval.ts:153-157` `EvalDashboardQuery`, `constants.ts:44-45`). The route keeps the query loose so a bad value is a 400 with `details.fields`, not a 422 (`routes.ts:24,45`, `service.ts:247-252`, `dashboard.ts:27-31` `parseRange`). The agent is checked after the range (`service.ts:253`).
- **Tiles.** `latest` and `previous` are the two newest counted runs over **all** time, not only the range (`dashboard.ts:100-103` `latestAndPrevious`, fed from `service.ts:256`). Both are `null` when missing.
- **Trend.** Counted runs at or after `now - days`, oldest first (`dashboard.ts:41-55` `trendPoints`, cutoff at `service.ts:257`). The clock is injected through `deps.now()`.
- **Dataset changes.** One entry `{index, from, to}` wherever a trend point's `dataset_version` differs from the previous point (`dashboard.ts:58-68` `datasetChanges`). So a change is only visible between two points inside the range.
- **Drop alerts.** The latest counted run `L` is compared with the newest earlier counted run `P` on the **same dataset version**, searched over all counted runs and not just the range (`dashboard.ts:75-79`). One alert per metric (`recall`, `precision`, `citation_accuracy`) that fell by at least 2 percentage points (`constants.ts:41` `DROP_ALERT_THRESHOLD`, `dashboard.ts:81-96`). A `null` on either side raises nothing (`dashboard.ts:84`). If no earlier run shares the dataset version, there are no alerts (`dashboard.ts:79`). `drop_points` is in percentage points (`dashboard.ts:89`).

### Overview

`GET /eval/overview` sweeps interrupted runs of every owner in the workspace first (`service.ts:225`, `repository.ts:354-367` `sweepInterruptedAll`). A card exists for each agent with at least one case (`service.ts:240`). It carries the latest counted run's metrics, agent version and passed / scored counts (`last_agent_version`, `last_passed`, `last_scored`), and up to 10 sparkline points, oldest first (`dashboard.ts:106-134` `overviewCard`, `constants.ts:35` `SPARKLINE_RUNS`). An agent with cases but no counted run gets a card with `null` metrics, `null` last-run fields and an empty sparkline. Skill-owned runs and cases are never read here: the queries filter on the `agent` owner kind (`service.ts:228-230`). `recent_runs` is the 20 newest agent-owned runs of both scopes, each with `agent_name` (`constants.ts:38` `RECENT_RUNS`, `service.ts:241`).

### Run all

`POST /eval/run-all` goes through every agent in the workspace once (`service.ts:284-295`). An agent is skipped, with a reason, in this order:

| Reason | Cause | Evidence |
|--------|-------|----------|
| `disabled` | the agent is not enabled | `service.ts:286` |
| `no_cases` | the agent has no cases | `service.ts:287` |
| `too_many_cases` | more than 50 cases | `service.ts:288` |
| `active_run` | a run is already queued or running (the unique index fires) | `service.ts:292` |

Every other agent gets a full run, queued with the same snapshot as a single start (`service.ts:290`). Only after the loop are the executors scheduled, so all started runs execute concurrently and none waits for the previous one (`service.ts:296`). An active run, an empty case set or too many cases is reported by `queueRun` as a value, so it becomes a skip and not an error (`service.ts:55-60`). The response is always 202, even when nothing started (`routes.ts:148-149`). Note that a single start of a **disabled** agent is allowed (see Routes above), while Run all skips it.

```mermaid
flowchart TD
  A[POST /eval/run-all] --> S[sweep interrupted runs]
  S --> L{next agent}
  L -->|disabled| K1[skipped: disabled]
  L -->|0 cases| K2[skipped: no_cases]
  L -->|over 50 cases| K3[skipped: too_many_cases]
  L -->|else| Q[queueRun: snapshot + insert]
  Q -->|unique index fires| K4[skipped: active_run]
  Q -->|queued| ST[started: agent_id, run_id]
  K1 --> L
  K2 --> L
  K3 --> L
  K4 --> L
  ST --> L
  L -->|none left| SC[schedule every started run]
  SC --> R[202 started + skipped]
```

### Promote

`POST /agents/:id/versions/:version/promote` copies seven config fields from a stored version onto the agent: provider, model, system prompt, output schema, strategy, CI fail-on and repo intel (`agents/service.ts:167-175`, `agents/repository.ts:17-18` `PromoteConfig`). The agent's name, description and skill links stay (`agents/service.ts:154-155`).

- The result is always a **new** version, current + 1, even when the values equal the current config (`agents/repository.ts:182-184,204`). The agent update and the new `agent_versions` row are written in one transaction, and the snapshot reads the agent's current skill links inside it (`agents/repository.ts:193-221`).
- Promoting the current version gives 400 (`agents/service.ts:161-163`). An unknown agent gives 404 (`agents/service.ts:160`). A version with no stored snapshot gives 404, with no fallback to a run's copy (`agents/service.ts:164-165`).
- Eval data is not touched. The next run snapshots the new version (`service.ts:331-340`).

### Skill-owned runs

A skill has its own cases and its own dataset version, in the same tables as an agent's (`constants.ts:31-32` `SKILL_OWNER`, `service.ts:126-156`, `repository.ts:420-428` `bumpDataset` keyed by owner). A skill has no model of its own, so a run needs a **host agent**.

- **Body.** `{host_agent_id, case_id?}`, strict (`contracts/eval.ts:147-151` `EvalSkillRunStart`). A missing or malformed `host_agent_id`, or any extra field, gives 400 "A skill run needs a host agent" (`service.ts:353-358`). An unknown skill or host agent gives 404 (`service.ts:359-360`).
- **Config.** The run uses the host's provider, model, strategy and system prompt, and exactly one skill: the skill under test, whatever the host's own skill links or `enabled` flags are (`service.ts:361-367`). The host's other skills are not loaded (AC-68).
- **Snapshot.** The host is stored in the run snapshot as `hostAgentId`, `hostAgentVersion`, `skillId` and `skillVersion` (`service.ts:368-373,421`, `db/schema/eval.ts:81-85`). The run's `agent_version` is the host's version at start (`service.ts:362`) and `skill_versions` lists the skill (`service.ts:405`). Later edits to the host or the skill do not change a run in flight.
- **Run DTO.** `host_agent_id` is read from the snapshot for skill runs and is `null` for agent runs (`helpers.ts:330`, `contracts/eval.ts:194-195`). The run keeps `owner_kind: 'skill'` and `owner_id` of the skill.
- **Same rules as an agent run.** Full runs and single-case runs, the 50-case limit, one active run per skill (409 text says "skill", `service.ts:191`), the 30-minute interrupt and the sweep on list (`service.ts:216`).
- **Not on the dashboard.** Skill runs never reach the agent overview or the agent dashboard (see Overview).

### Delete removes eval data

Deleting a skill first checks the skill is in the caller's workspace, then removes its eval data, then the skill (`skills/service.ts:131-135`). A foreign or unknown id returns `false` before anything is deleted (`skills/service.ts:132`). The wiring is `evalRepo.deleteOwnerData` with owner kind `skill` (`platform/container.ts:250`). It deletes, in one transaction, the skill's runs (results cascade), cases and dataset row, because `owner_id` has no foreign key (`repository.ts:383-406`). Agent delete uses the same method with kind `agent` (`platform/container.ts:193`). Runs of **other** owners that merely list the skill in their snapshot are not removed.

## Verify

```bash
cd server && pnpm verify:l06
```

`verify:l06` runs seven hermetic unit files (`package.json:17`): helpers, service, routes, contract identity, sensitivity, seed and agent-delete tests. It needs no Docker and no API key. `test/eval.it.test.ts` (AC-41) needs Docker and runs under `pnpm test`.

`eval-contract-identity.test.ts` checks that `server/src/vendor/shared/contracts/eval.ts` and the client copy are byte-identical. It stays red until the client copy exists.

`eval-sensitivity.test.ts` (AC-39) runs the seed cases three times with a prompt-dependent fake model and checks that a bad prompt lowers recall or precision. It proves the scorer reacts to a prompt change. It does not replace the real-model run below.

## Seed

`pnpm db:seed` calls `seedEvalFixture` for the built-in Security Reviewer (`db/seed.ts:357,368`, `db/seed-evals.ts:19`). It adds, depending on the plan:

- agent versions 1 (older baseline prompt) and 2 (current prompt), and sets the agent to version 2 (`seed.ts:381-395`);
- 10 curated cases and the dataset version (`seed-evals.ts:252`, `seed.ts:397-422`);
- two `done` runs, one per agent version, scored from canned findings with the same helpers as a live run (`seed-evals.ts:286`, `seed.ts:431-479`).

`planSeedEval` decides what a re-seed does (`seed-evals.ts:271-275`):

| Condition | Effect |
|-----------|--------|
| agent has no version rows | insert v1 and v2 |
| agent has 0 cases | insert the cases |
| both of the above in the same pass | also insert the two runs |

**Re-seed rule (Q2).** The runs are seeded only in the pass that creates v1 and v2 over freshly seeded cases. In any other state the seed logs `eval seed: runs skipped (...)` and leaves the data as it is (`seed.ts:424-427`). On the current dev database the agent already had version rows, so only the cases were seeded and the two runs were skipped. To get seeded runs, start from a database where the agent has no version rows and no cases. Otherwise create runs with Run eval.

The seeded v2 prompt must equal `docs/agent-prompts/security-reviewer.md` (test `test/eval-seed.test.ts`, AC-64).

## Results of the real-model check (AC-40)

Status: **done, 2026-12-12.** Run by hand on the seeded Security Reviewer, dataset v10 (10 cases) for all three runs, provider `openrouter`, one trial per case. Agent v2 is the baseline prompt. v3 adds two rules to it: compute cited line numbers from the hunk header and cite the sink line, plus a "recognize correct mitigations" section. v4 is a deliberately bad prompt (spelling in comments only).

| Prompt variant | Recall | Precision | Citation accuracy | Pass | Cost | Model | Date |
|----------------|--------|-----------|-------------------|------|------|-------|------|
| baseline (v2) | 83% | 71% | 100% | 8/10 | $0.0027 | deepseek/deepseek-v4-flash | 2026-12-12 14:35 |
| modified (v3) | 100% | 100% | 100% | 10/10 | $0.0024 | deepseek/deepseek-v4-flash | 2026-12-12 14:49 |
| bad (v4) | 17% | 50% | 100% | 5/10 | $0.0016 | deepseek/deepseek-v4-flash | 2026-12-12 14:56 |

The two baseline failures explain the v3 change. In "Command injection in a converter job" the model found the bug but cited `convert.ts:3` (the function signature) instead of `:4` (the `exec` call), so matching scored a miss, and the unmatched kept finding also cost precision. The review prompt carries the raw diff without line numbers (`reviewer-core/src/review/run.ts:237`), so the model counts lines itself. In "Constant-time comparison is safe" the model flagged the length check before `timingSafeEqual` as a timing leak. One trial per case means one flipped case can be noise; the v2→v4 drop (recall 83% → 17%) is far outside that.

To repeat it: with an API key set and the app running, open the Security Reviewer, Evals tab, press Run eval, edit the prompt, run again after each edit, and copy each run's numbers, model and date into the table.
