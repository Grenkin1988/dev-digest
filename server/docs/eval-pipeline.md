# Eval Pipeline (server)

Type: reference. Spec: [SPEC-03](../../specs/SPEC-03-eval-pipeline.md). Plan: [2026-12-11-eval-pipeline](../../docs/plans/2026-12-11-eval-pipeline.md).

The eval pipeline scores an agent's current config against a set of curated cases. A case is a frozen diff plus an expectation list (`must_find` / `must_not_flag`). Scoring is mechanical: no model judges the result (`src/modules/eval/run-executor.ts:20-22`). It lives in `src/modules/eval/` and runs only for agent owners (`constants.ts:28-29`, `AGENT_OWNER`). This page covers the P0 scope (AC-1..41, AC-62..64). SPEC-04 items (dashboard, Run all, skill-owned evals) are not implemented.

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
