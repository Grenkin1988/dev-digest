# Development Plan: Review engine: batched, bounded-parallel map-reduce and fail-fast on truncated output

Status: done (2026-12-02)

Post-review (main session, after plan-verifier): added the two missing `run.test.ts` cases: cancel at `mapConcurrency: 3` (in-flight chunks settle, no new chunk starts, calls <= k + concurrency - 1) and concurrent chunk failures (the lowest-index error wins regardless of which fails first). AC1 verified live on 2026-12-02: PR #7 (88 files) ran as 88 files in 12 chunks (up to 3 in parallel), so 12 calls instead of 87, finishing in 10.8 s with `deepseek/deepseek-v4-flash`. The earlier failures came from the `~deepseek/deepseek-v4-flash-latest` alias, which ran every call to the 131,072-token output cap with empty content, not from this change.

Agreed decisions (2026-12-02): Q1 = 800-line chunks (`MAP_CHUNK_MAX_LINES = 800`); Q2 = one failed chunk fails the run (D6), with the completed chunks' spend folded into the error; Q3 `max_tokens`, hunk splitting and the server OpenAI/Anthropic adapter fixes (Q4) stay out of scope.

## Goal
On a large PR, `strategy: auto` / `map-reduce` reviews changed files in **batches** of up to ~800 changed lines instead of one call per file, and runs up to **3 batches at once**. The result stays deterministic (partials are reduced in chunk order). A structured call cut off by the model's output limit (`finish_reason=length`) is **not re-sent**. It fails after one call with a message that says what happened and what to change. Tokens and cost are still recorded on the failed run.

## Context read
- `AGENTS.md`, `reviewer-core/AGENTS.md`: the engine is pure, and its only side effect is the injected `LLMProvider`. Untrusted text goes through `wrapUntrusted()`. Never bypass `groundFindings()`. After a pipeline change, run the server prompt tests.
- `server/AGENTS.md`: `vendor/shared` and migrations are do-not-touch, and lint enforces the ring rules.
- `reviewer-core/INSIGHTS.md`, top 3:
  1. 2026-11-29: `StructuredOutputError` carries issues, `finish_reason`, `rawTail` and the spent tokens/cost. Each repair retry re-sends the whole prompt (`openrouter.ts:90`, `:124`, `structured.ts:55`).
  2. 2026-11-27: `reduceReviews` and `groundFindings` are generic over the finding type, so the scope tag survives the merge (`run.ts:173`).
  3. 2026-11-24: `run.test.ts` borrows the server's `MockLLMProvider`, and the `OpenRouterProvider` `openai` import stays in the engine on purpose (CI runner).
- `server/INSIGHTS.md`, top 3:
  1. 2026-11-29: a failed run keeps the `StructuredOutputError` tokens/cost and adds a `last model output (tail)` log line. The OpenAI/Anthropic adapters still throw `ExternalServiceError` and record 0.
  2. 2026-11-20: run cost null means "no data", never 0.
  3. 2026-11-27: `*.it.test.ts` fixtures serve one structured fixture for every schema, so the review schema must tolerate a missing `scope`.
- `reviewer-core/README.md`, `reviewer-core/docs/architecture.md`: the pipeline diagram says "assemblePrompt per file (sliceDiff)" and "each file is a separate LLM call" (architecture.md §Pipeline). Both need updating.
- `reviewer-core/specs/README.md`: empty. `server/docs/architecture.md`: nothing about map-reduce. `docs/agent-prompts/`: not affected (no prompt text changes).
- `TESTING.md`: the reviewer-core lane is hermetic vitest. A `reviewer-core/**` change also triggers `server-unit` CI.

## Verified facts
- F1. `selectMode` is at `reviewer-core/src/review/run.ts:131-137`. `auto` picks map-reduce when total `additions+deletions` > threshold **and** files > 1. An explicit `map-reduce` on a single file falls back to single-pass (`:133`).
- F2. Today map-reduce makes one chunk per file at `run.ts:161-164` (`sliceDiff(input.diff, f.path)`), runs a sequential `for … await` at `:180-226`, and re-assembles the whole shared prompt for each chunk at `:190`.
- F3. `checkCancelled` runs before each chunk (`run.ts:182`). Events are `map: reviewing <label>` (tool, data `{file}`) at `:185-189` and `<label>: N candidate finding(s)` at `:225`.
- F4. Tokens are summed at `run.ts:220-222`: `costUsd` starts at 0 and becomes `null` as soon as any chunk reports null. Raws are joined with `\n---\n` (`:270`). `chunks: {label}[]` is returned at `:266`.
- F5. `reduceReviews` (`reduce.ts:43`) concatenates findings in partial order, takes the worst verdict and the mean score. It returns a single partial unchanged (`:46`). `sliceDiff` (`reduce.ts:60`) falls back to the whole `diff.raw` for an unknown path (`:65`).
- F6. The repair loop is in `OpenRouterProvider.completeStructured` (`reviewer-core/src/llm/openrouter.ts:70-123`). It reads `finish_reason` (`:101`) but never acts on it. It re-sends on any parse failure, and `max_tokens` is sent only when `req.maxTokens` is set (`:75`). The engine never sets `maxTokens` (`run.ts:198-216`).
- F7. The `StructuredOutputError` message is `"<provider> structured output failed schema validation for <schema> after N attempt(s) (finish_reason=…): <issues>"` (`structured.ts:83-86`). The error does not store the provider name.
- F8. The server adapters have their own loops. `server/src/adapters/llm/openai.ts:96-134` does not read `finish_reason` and throws `ExternalServiceError`. `anthropic.ts:99-149` always sends `max_tokens: 4096` (`:17`, `:106`) and also throws `ExternalServiceError`.
- F9. The only caller of `reviewPullRequest` is `server/src/modules/reviews/run-executor.ts:217-243`. It passes neither `maxRetries` nor `mapThresholdLines`. On failure it reads `StructuredOutputError` tokens/cost (`:336-347`). Trace `tool_calls` maps `outcome.chunks` with `ms = durationMs / chunks` (`:309-314`). There is no CI runner in the tree yet (README: "added back in M6").
- F10. `FILE_MAP_THRESHOLD_LINES` and `REVIEW_MAX_RETRIES` **do not exist** anywhere in `server/` (git grep finds only the comments at `run.ts:36`, `:38`). The comments are stale, and there is nothing on the server to keep aligned. `server/src/modules/reviews/constants.ts:5-12` (`REVIEW_STRATEGY`) has a comment that says map-reduce is "one call PER FILE".
- F11. Agents run **sequentially** per review (`run-executor.ts:128-155`). Engine concurrency is therefore the total in-flight LLM concurrency.
- F12. The existing test `reviewer-core/test/openrouter.test.ts:33-46` pins 3 calls on `finish_reason=length`. `:48-52` expects `/not valid JSON/` on 3× truncated replies.
- F13. `agent_runs.status` is `z.string()` with values running/done/failed/cancelled (`server/src/vendor/shared/contracts/trace.ts:104`).
- F14. No local limiter exists. `p-limit` appears only transitively in lockfiles, and reviewer-core deps are just `openai` and `zod` (`reviewer-core/package.json`).

## Design decisions
- **D1. Batching (greedy, diff order).** A new pure `planMapChunks(diff, { maxLines, maxFiles })` walks `diff.files` in order and adds files while `lines + f.additions + f.deletions <= maxLines` and `files < maxFiles`. A file whose own line count is over `maxLines` flushes the current chunk and becomes its own chunk. Files with 0 lines (binary or rename) count 0 but still count toward `maxFiles`. Chunk text is the per-file `sliceDiff` outputs joined with `\n`.
  - Constants: `MAP_CHUNK_MAX_LINES = 800` (user decision Q1, 2026-12-02: about half the calls of a 400 budget; 2× `DEFAULT_MAP_THRESHOLD_LINES`, so an auto diff of 401–800 lines across several files becomes a single map chunk, i.e. still 1 call) and `MAP_CHUNK_MAX_FILES = 20` (caps how many findings one response may carry). Both get comments.
- **D2. Huge single file is kept whole, not hunk-split.** Splitting needs a new hunk slicer and cross-chunk context. Truncation is driven by output size (findings), not by input lines, and one file rarely yields enough findings to truncate. This is documented in `chunks.ts` and under Risks, as a follow-up candidate.
- **D3. Labels.** Use `files 8-14: a.ts, b.ts, c.ts +4 more` (at most 3 paths, `MAP_LABEL_MAX_PATHS = 3`) and `file 15: big.ts` for a single file. Numbers are 1-based positions in `diff.files`. ASCII `-` is used so the label greps cleanly in logs. The label is the same string in events, `ReviewOutcome.chunks` and trace `tool_calls.args`.
- **D4. Bounded parallelism with a local limiter.** Add a new `mapBounded(items, limit, worker)` in `review/concurrency.ts`. It runs N workers pulling the next index, writes results **by index**, adds no dependency (F14), and stops when signalled. Default `MAP_CONCURRENCY = 3`.
  - Each worker calls `checkCancelled()` before it starts a chunk.
  - After the first error, no new chunk starts. In-flight chunks are awaited, with no dangling promises or unhandled rejections.
  - Partials, raws and token sums are processed in **chunk order** after all workers settle. `reduceReviews` and `raw` are therefore deterministic regardless of completion order.
- **D5. Readable interleaved log.** Every per-chunk event carries a `[k/N]` prefix, e.g. `map [3/13]: reviewing files 15-21: …` and `map [3/13] files 15-21: 2 candidate finding(s)`. Event `data` stays `{ file: label }` and adds `chunk: k, of: N` (additive; data is `unknown`). The opening event becomes `Large diff → map-reduce: 87 files in 13 chunks (up to 3 in parallel)`. The single-pass texts are unchanged.
- **D6. One chunk fails → the run fails (current semantics). Recommended.** A "partial" run would need a new status value, handling in the UI and cost logic, and reduced grounding coverage that users could misread as "clean". F13 allows any string, but every consumer assumes the 4 values.
  - The engine rethrows the lowest-index failure. If any worker hit cancellation, it rethrows that error instead, because user intent wins.
  - If the rethrown error is a `StructuredOutputError`, the engine **folds in the spend of the chunks that did complete** (sum tokens, cost null-propagated as F4). The failed run then records everything it paid for. Today a map-reduce failure recorded only the failing chunk's spend, so this is a strict improvement and keeps the server INSIGHTS 2026-11-29 behaviour.
  - Non-structured errors are rethrown unchanged.
- **D7. Fail fast on `length` in the provider. Recommended over an automatic fallback to map-reduce.** In `OpenRouterProvider.completeStructured`, if parsing fails and `finish_reason === 'length'`, throw `StructuredOutputError` immediately with `attempts = attempt`.
  - The provider message is generic: truncated at the output token limit, not retried because the same request would be cut off again, plus the issues.
  - `reviewPullRequest` catches a `StructuredOutputError` whose `finishReason === 'length'` and rethrows it with a review-specific hint (`REVIEW_TRUNCATION_HINT`): use `strategy: auto` / `map-reduce` for large diffs, or lower `MAP_CHUNK_MAX_LINES`.
  - Why not an automatic fallback: it hides a paid failed call, doubles cost unpredictably, overrides an explicit user strategy, and can't help a single-file diff (F1).
- **D8. Error amendment helper.** `StructuredOutputError` gains a `readonly provider: string` and a method `with(patch: { hint?: string; tokensIn?: number; tokensOut?: number; costUsd?: number | null })`. The method returns a new error with added spend and an appended hint, and keeps `name`, `schemaName`, `attempts`, `issues`, `finishReason` and `rawTail`. This is additive; the existing constructor callers (`reviews.it.test.ts:318`) still compile.
- **D9. `max_tokens` is out of scope.** A fixed cap smaller than a model's default output limit would cause **more** truncation, and per-model limits aren't known to the engine. Open question Q3.
- **D10. Overrides.** `ReviewInput` gets optional `mapChunkMaxLines?` and `mapConcurrency?` (clamped to ≥ 1, integers), mirroring `mapThresholdLines`. The server passes neither, so it uses the defaults. The CI runner can tune them later.

## Behaviour in plain words

**Single-pass, PR #7 (87 files, ~9k lines).**
Before:
```
Reviewing 87 changed file(s) in one pass
Reviewing all files in one pass
… (~6 min) … (re-sent) … (~6 min) … (re-sent) … (~6 min)
Run failed: OpenRouter structured output failed schema validation for Review after 3 attempt(s) (finish_reason=length): Output was not valid JSON: Unexpected end of JSON input
```
After:
```
Reviewing 87 changed file(s) in one pass
Reviewing all files in one pass
… (~6 min, one call) …
Run failed: OpenRouter structured output for Review was cut off at the model's output token limit after 1 attempt(s) (finish_reason=length); not retried because the same request would be cut off again. The review output is too large for one call: use strategy "auto" or "map-reduce" for large diffs, or lower MAP_CHUNK_MAX_LINES. Issues: Output was not valid JSON: Unexpected end of JSON input
last model output (tail): …
```

**Auto, PR #7.**
Before:
```
Large diff → map-reduce over 87 files
map: reviewing src/a.ts
src/a.ts: 1 candidate finding(s)
map: reviewing src/b.ts            (… 87 sequential calls …)
Reduced to 23 finding(s); …
```
After:
```
Large diff → map-reduce: 87 files in 13 chunks (up to 3 in parallel)
map [1/13]: reviewing files 1-6: src/a.ts, src/b.ts, src/c.ts +3 more
map [2/13]: reviewing file 7: src/huge.ts
map [3/13]: reviewing files 8-19: …
map [2/13] file 7: 4 candidate finding(s)
map [4/13]: reviewing files 20-27: …
map [1/13] files 1-6: 2 candidate finding(s)
…
Reduced to 23 finding(s); …          (partials merged in chunk order 1..13)
Citation grounding: 21/23 passed
```

| Strategy | Diff | LLM calls | Execution | On truncation |
|---|---|---|---|---|
| single-pass | any | 1 | – | fail after 1 call (was 3) with a hint |
| auto | ≤ 400 lines, or 1 file | 1 (single-pass) | – | fail after 1 call with a hint |
| auto | > 400 lines and > 1 file | ≈ ⌈lines/800⌉ … +(files > 800 lines); at least ⌈files/20⌉ | ≤ 3 in parallel | that chunk fails after 1 call; no new chunks start; in-flight ones finish; run fails with the summed spend and the hint |
| map-reduce | 1 file | 1 (single-pass, F1) | – | as single-pass |
| map-reduce | > 1 file, ≤ 800 lines | 1 chunk (was 1 per file) | – | as above |
| map-reduce | > 1 file, > 800 lines | as for auto | ≤ 3 in parallel | as above |

**Rough estimate for PR #7, per agent.** Inference: assumes ~7k tokens of shared prompt per call (skills 2.9k + repo map 1.5k + system, callers, description and intent ~2.5k) and ~10 tokens per diff line, so the diff is ~90k tokens.

| | Calls | Wall time | Input tokens |
|---|---|---|---|
| single-pass before | 3 (failed) | ~18 min (observed) | ~300k+ (3 × ~97k, plus reprompt growth) |
| single-pass after | 1 (fails fast) | ~6 min | ~97k |
| auto before | 87 sequential | ~20–45 min (87 × 15–30 s) | ~700k (87 × 7k + 90k) |
| auto after | ~12–15 (≥ 12 = 9000/800) | ~4–7 min (~4–5 waves of 3) | ~175–195k (~13 × 7k + 90k), −73% |

With 5 agents run sequentially (F11), multiply by 5. With the chosen 800-line budget (Q1), PR #7 gives ~12–15 calls. Each response carries more findings than at 400, so truncation is more likely per chunk; it fails fast with the hint, and `mapChunkMaxLines` can lower it.

## Scope
| Path | New / modify | Why |
|------|--------------|-----|
| `reviewer-core/src/llm/structured.ts` | modify | `provider` field, a length-specific message variant, `with()` amendment (D7, D8) |
| `reviewer-core/src/llm/openrouter.ts` | modify | break the repair loop on `finish_reason=length` (D7) |
| `reviewer-core/src/review/chunks.ts` | new | `planMapChunks`, `MAP_CHUNK_MAX_LINES`, `MAP_CHUNK_MAX_FILES`, `MAP_LABEL_MAX_PATHS`, label builder (D1–D3) |
| `reviewer-core/src/review/concurrency.ts` | new | `mapBounded` local limiter, `MAP_CONCURRENCY` (D4) |
| `reviewer-core/src/review/run.ts` | modify | use the planner and limiter, `[k/N]` events, chunk-order reduce, failure folding and length hint, new overrides, fix stale comments `:36`, `:38` (D4–D10) |
| `reviewer-core/src/index.ts` | modify | export the new constants, `planMapChunks` and the types |
| `reviewer-core/test/openrouter.test.ts` | modify (implementer) | intended change to the `:33-46` assertions (F12) |
| `server/src/modules/reviews/constants.ts` | modify (comment only) | the `REVIEW_STRATEGY` comment no longer true ("one call PER FILE") |
| `server/src/modules/reviews/run-executor.ts` | modify (comment only) | `:13` "between map files" → "between map chunks"; no logic change |
| `reviewer-core/docs/architecture.md`, `reviewer-core/README.md` | modify | pipeline text and diagram: batched chunks, bounded parallelism, fail-fast; refresh line refs |
| `reviewer-core/test/chunks.test.ts`, `concurrency.test.ts`, additions to `run.test.ts`, `openrouter.test.ts` | new / extend (test-writer) | see Tests |

## Out of scope
- Hunk-level splitting of a single huge file (D2).
- Sending `max_tokens` on reviews (D9, Q3).
- Fail-fast and `StructuredOutputError` in the server's `OpenAIProvider` / `AnthropicProvider` (F8, Q4).
- A "partial" run status (D6).
- Per-chunk real durations in trace `tool_calls.ms` (F9; it stays averaged).
- Changes to `vendor/shared`, migrations, the UI, prompt text and the e2e flows.
- Architecture and security review (separate agents) and `/pr-self-review` (user).

## UI & API map
No UI or API change. See "Behaviour in plain words" above.

## Constraints
- The engine stays pure. The limiter uses only promises (no timers, fs or new deps), and the only I/O is `input.llm` (`reviewer-core/AGENTS.md`; skill `onion-architecture` §3 "reviewer-core is a pure domain library").
- `groundFindings` runs exactly once on the merged result. Don't move it per chunk and don't skip it (`run.ts:236`; `reviewer-core/AGENTS.md`).
- Chunk diff text still flows through `assemblePrompt` → `wrapUntrusted` (`run.ts:190`, `prompt.ts:39`). Don't build prompt text by hand. Labels with file paths go only to events and the trace, never into the prompt.
- Cost null-propagation: `costUsd = a == null || b == null ? null : a + b`, starting at 0 (`run.ts:177`, `:222`). The same rule applies when folding spend into an error (D6).
- A failed run keeps its tokens and cost. The error reaching `run-executor.ts:336` must still be an `instanceof StructuredOutputError` (`server/INSIGHTS.md` 2026-11-29).
- `ReviewInput` and `ReviewOutcome` change only additively. `chunks: {label}[]` keeps its shape. The server call site compiles unchanged (F9).
- ESM relative imports carry `.js` (root `AGENTS.md`).
- `noUncheckedIndexedAccess` is on (`reviewer-core/tsconfig.json`). Results indexed by chunk must be typed `(R | undefined)[]` and asserted after settle, with no `!` on unknown slots (skill `typescript-expert`: no unjustified assertions).
- Module-level constants are `CONSTANT_CASE`, with a comment that says why the value was chosen (skill `typescript-expert`; plan requirement).
- An `Error` subclass sets `name` and keeps a typed readonly field (skill `typescript-expert` "Custom Error Classes"; existing pattern `structured.ts:87`).
- No edit to `server/src/vendor/shared/**` or `server/src/db/migrations/**` (root `AGENTS.md` Do-not-touch).

## Skills for implementer
| Skill | Applies? | Files it governs | Key rules for this change / reason not applicable |
|-------|----------|------------------|----------------------------------------------------|
| onion-architecture | yes | `reviewer-core/src/**`, `server/src/modules/reviews/*` (comments) | reviewer-core is a pure domain library with only the injected LLM. No server imports into the engine. Domain helpers (`chunks.ts`, `concurrency.ts`) are pure and get unit tests without mocks. |
| typescript-expert | yes | every changed `.ts` | strict and `noUncheckedIndexedAccess`; typed error subclass; `as const` constants; explicit return types on exported functions; no `any` |
| zod | no | — | no schema or contract change; `ReviewSchema` / `ScopedReview` are reused as they are |
| security | no | — | no auth, input endpoints, secrets, exec, paths or SQL. File paths only reach log labels, which are already shown today (`run.ts:187`) |
| fastify-best-practices | no | — | no route or plugin change |
| drizzle-orm-patterns | no | — | no repository change |
| postgresql-table-design | no | — | no schema change |
| frontend-architecture | no | — | no client change |
| react-best-practices | no | — | no client change |
| next-best-practices | no | — | no client change |
| react-testing-library | no | — | no client tests |
| mermaid-diagram | yes (docs) | `reviewer-core/docs/architecture.md` pipeline diagram | update the `PN` node to "chunks ≤ MAP_CHUNK_MAX_LINES, ≤ MAP_CONCURRENCY parallel"; keep the flowchart LR style |
| engineering-insights | yes | implementer, at the end | candidates: the length fail-fast, failure spend folding, and stale `FILE_MAP_THRESHOLD_LINES`/`REVIEW_MAX_RETRIES` comments (reviewer-core INSIGHTS) |
| pr-self-review | never invoke | — | user-only |

## Steps
1. **Fail fast on `finish_reason=length` (provider + error).** Owner: implementer.
   - Files: `reviewer-core/src/llm/structured.ts`, `reviewer-core/src/llm/openrouter.ts`, `reviewer-core/test/openrouter.test.ts` (existing assertions only).
   - Change:
     - `StructuredOutputError` gets `readonly provider` and an optional `hint` in its data.
     - When `finishReason === 'length'`, the message reads: `<provider> structured output for <schema> was cut off at the model's output token limit after N attempt(s) (finish_reason=length); not retried because the same request would be cut off again.<hint?> Issues: <shown>`. Other cases keep the current text (F7).
     - Add the `with(patch)` method from D8.
     - In `openrouter.ts`, after `parseWithRepair` fails, throw immediately when `lastFinishReason === 'length'`, with `attempts: attempt` and the spend so far (same cost expression as `:131`).
     - Update `openrouter.test.ts:33-46`: 1 call, `after 1 attempt(s)`, tokensIn 100, tokensOut 10. This is an intended behaviour change. Keep `finish_reason=length`, `category` and `rawTail` asserted. `:48-52` must still pass, because the issues text is kept.
   - Acceptance: a truncated reply makes exactly one `create` call. A `stop` + invalid reply still retries `maxRetries` times.
   - Verify: `cd reviewer-core && pnpm exec vitest run test/openrouter.test.ts test/structured.test.ts` · `pnpm typecheck`
2. **Pure chunk planner.** Owner: implementer.
   - Files: `reviewer-core/src/review/chunks.ts` (new), `reviewer-core/src/index.ts`.
   - Change:
     - `planMapChunks(diff: UnifiedDiff, opts?: { maxLines?: number; maxFiles?: number }): MapChunk[]`, where `MapChunk = { index: number; label: string; files: string[]; lines: number; diffText: string }`. The diff text reuses `sliceDiff` (`reduce.ts:60`) per file, joined with `\n`.
     - Greedy diff-order packing (D1), oversize file alone (D2), labels (D3).
     - Constants with comments: `MAP_CHUNK_MAX_LINES = 800` (Q1 decision; 2× `DEFAULT_MAP_THRESHOLD_LINES`), `MAP_CHUNK_MAX_FILES = 20`, `MAP_LABEL_MAX_PATHS = 3`.
     - Export them.
   - Acceptance: typecheck passes. No caller yet.
   - Verify: `cd reviewer-core && pnpm typecheck`
3. **Local bounded limiter.** Owner: implementer.
   - Files: `reviewer-core/src/review/concurrency.ts` (new).
   - Change: `MAP_CONCURRENCY = 3` (comment: keeps provider rate limits and spend bursts low; agents already run sequentially, so this is the total in flight, F11).
     - `mapBounded<T, R>(items: readonly T[], limit: number, worker: (item: T, index: number) => Promise<R>): Promise<{ results: (R | undefined)[]; errors: { index: number; error: unknown }[] }>`.
     - `min(limit, n)` workers pull `next++`. After the first error, no new item starts. The function resolves only after every started item has settled, and it never rejects.
   - Acceptance: typecheck passes.
   - Verify: `cd reviewer-core && pnpm typecheck`
4. **Wire batching and parallelism into `reviewPullRequest`.** Owner: implementer.
   - Files: `reviewer-core/src/review/run.ts`, `reviewer-core/src/index.ts`.
   - Change:
     - Map-reduce chunks come from `planMapChunks(input.diff, { maxLines: input.mapChunkMaxLines ?? MAP_CHUNK_MAX_LINES })`. Single-pass stays `[{ label: 'all files', diffText: diff.raw }]`.
     - Move the per-chunk body (`:181-225`) into the `mapBounded` worker with limit `mode === 'map-reduce' ? (input.mapConcurrency ?? MAP_CONCURRENCY) : 1`. `checkCancelled()` is the worker's first statement.
     - Events follow D5. The worker returns `{ partial, res }` and does not push to shared arrays.
     - After settle, the error policy (D6) runs:
       1. A cancellation error wins (the first error thrown by a `checkCancelled` call; track it with a flag set in the worker).
       2. Otherwise the lowest-index error.
       3. If that error is a `StructuredOutputError`, apply `.with({ tokensIn, tokensOut, costUsd })` summed from the successful results (null rule).
       4. If its `finishReason === 'length'`, also add `hint: REVIEW_TRUNCATION_HINT`.
       5. Rethrow.
     - With no error, iterate the results **in index order** to sum tokens and cost exactly as `:220-222`, push the raws, and build `partials` for `reduceReviews`.
     - Add `mapChunkMaxLines?` and `mapConcurrency?` to `ReviewInput` (D10).
     - Fix the stale comments `:36`, `:38` (F10: "the server passes no override; no server mirror"). Export the new constants.
   - Acceptance: the existing `run.test.ts` cases pass unchanged. `reviews.it.test.ts:161` (a small diff) still passes.
   - Verify: `cd reviewer-core && pnpm test && pnpm typecheck` · `cd server && pnpm exec vitest run test/prompt-structured.test.ts test/prompt-callers.test.ts test/reviews-helpers.test.ts && pnpm typecheck`
5. **Server comments.** Owner: implementer.
   - Files: `server/src/modules/reviews/constants.ts:5-11`, `server/src/modules/reviews/run-executor.ts:13`.
   - Change: comment text only. Map-reduce now batches files (≤ `MAP_CHUNK_MAX_LINES`) with bounded parallelism, and one failing chunk still fails the run. No constant mirrors the engine defaults (F10).
   - Verify: `cd server && pnpm typecheck && pnpm lint`
6. **Docs.** Owner: implementer.
   - Files: `reviewer-core/docs/architecture.md` (§Pipeline diagram and bullets, line refs), `reviewer-core/README.md` (map-reduce mention).
   - Change: describe batching, `MAP_CONCURRENCY`, chunk-order reduce, the fail-fast and the hint. No new doc file is added, so there is no new README row.
   - Verify: proofread. Line refs match the new `run.ts`.
7. **New tests.** Owner: test-writer, after implementer. See the Tests table.
8. **Insights.** Owner: implementer, at the end. Run `engineering-insights` for reviewer-core (append-only).

## Tests
| Owner | Path | What it pins |
|-------|------|--------------|
| implementer | `reviewer-core/test/openrouter.test.ts:33-46` (existing) | intended change: `create` called 1× (was 3), `after 1 attempt(s)`, tokensIn 100 / tokensOut 10; still `finish_reason=length`, `category`, `rawTail` |
| implementer | `reviewer-core/test/*.test.ts` (existing) | the whole suite passes unchanged (`run.test.ts`, `reduce.test.ts`, `structured.test.ts`, …) |
| implementer | `server/test/prompt-structured.test.ts`, `prompt-callers.test.ts`, `reviews-helpers.test.ts`, `reviews.it.test.ts` (existing) | pipeline still compatible; failure case `:318` keeps tokens/cost |
| test-writer | `reviewer-core/test/openrouter.test.ts` (extend) | `stop` + invalid JSON still retries 3×. `length` on attempt 2 (after a `stop` repair) stops at 2 calls. The message contains "output token limit" and "not retried". `costUsd` is kept from `usage.cost`. |
| test-writer | `reviewer-core/test/structured.test.ts` (extend) | `StructuredOutputError.with()` adds tokens, null-propagates cost, appends the hint, and keeps `name` / `instanceof` / `finishReason` / `rawTail` / `provider` |
| test-writer | `reviewer-core/test/chunks.test.ts` (new) | constants pinned (`800`, `20`, `3`). Greedy packing in diff order. A file larger than the budget gets its own chunk and flushes the open one. 100 one-line files → chunks of 20 (`MAP_CHUNK_MAX_FILES`). 0-line files are included. Exact labels (`files 1-6: a, b, c +3 more`, `file 7: big.ts`). `diffText` is the concatenation of the `sliceDiff` outputs. Deterministic across calls. |
| test-writer | `reviewer-core/test/concurrency.test.ts` (new) | `MAP_CONCURRENCY === 3`. Never more than N in flight (counter with deferred promises). Results by index despite reversed completion. After the first error no new item starts, but in-flight items settle. Never rejects. |
| test-writer | `reviewer-core/test/run.test.ts` (extend; fake `LLMProvider`, no network) | Map-reduce on a synthetic multi-file diff makes the expected number of calls. `outcome.chunks` labels are in chunk order. Partials are reduced in chunk order when the fake resolves chunks out of order (findings order and `raw` order are pinned). Tokens and cost are summed, and one null cost → `costUsd === null`. `checkCancelled` throwing after k chunks stops new chunks (calls ≤ k + concurrency − 1) and rejects with the cancel error. One chunk throwing `StructuredOutputError` → the run rejects with a `StructuredOutputError` whose tokens include the completed chunks. A `length` error in single-pass → exactly 1 `completeStructured` call, and the message contains the strategy hint. Events carry the `[k/N]` prefix. |
| — | Final run per touched package | `cd reviewer-core && pnpm test && pnpm typecheck` · `cd server && pnpm test && pnpm typecheck && pnpm lint` (the `*.it` tests need Docker) |

## Acceptance criteria
- PR #7 under `auto` makes ≈ 12–15 LLM calls per agent at ≤ 3 concurrent, instead of 87 sequential calls.
- A truncated structured call is never re-sent. The run fails after 1 call with the token-limit message and hint, and `agent_runs` keeps its tokens and cost.
- Findings order, `raw` and `chunks` are identical between runs regardless of completion order.
- Cancel stops new chunks. Grounding still runs exactly once on the merged result.
- The server prompt tests and the reviews tests pass. No change to `vendor/shared` or to migrations.

## Pipeline
implementer (Steps 1–6, 8) → test-writer (Step 7) → (architecture-reviewer ∥ plan-verifier) → user `/pr-self-review`.

## Risks & open questions
- **Q1 (decided 2026-12-02: 800).** Chunk budget 800 lines (≈ 12–15 calls on PR #7). Trade-off: bigger per-chunk outputs, so more truncation risk than 400; `mapChunkMaxLines` allows tuning down.
- **Q2.** Is the failure policy "fail the run" (D6) acceptable? The alternative, a partial run, needs a status value plus UI and cost semantics. Not planned.
- **Q3.** `max_tokens`: if wanted later, add it per model from `ModelInfo` / the price book rather than as a constant.
- **Q4.** The server `OpenAIProvider` / `AnthropicProvider` still re-send on truncation and record 0 spend on failure (F8, server INSIGHTS 2026-11-29). Anthropic's fixed `max_tokens: 4096` makes truncation likely on big single-pass reviews. Suggest a follow-up plan.
- **Risk: cancellation.** Up to `MAP_CONCURRENCY − 1` in-flight calls still finish, and are paid for, after a cancel. A cancelled run records 0 spend (`run-executor.ts:336`, the error isn't structured). This is the same accounting as today, with slightly more spend.
- **Risk: huge file.** A single file over 800 lines is still sent whole (D2) and could still truncate. It now fails fast with the hint.
- **Risk: wording.** Trace `tool_calls.ms` stays an average (F9), which looks less meaningful with parallel chunks. The opening-event text changes (`Large diff → map-reduce: …`). No test pins it (git grep finds no `Large diff` in tests), but the user may see it as a wording change.
- **Inference.** The token and time estimates assume ~7k tokens of shared prompt and ~10 tokens per diff line. Measure on a re-run of PR #7.
