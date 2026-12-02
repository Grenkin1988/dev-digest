# Development Plan: Guard review LLM calls against runaway output (output cap, reasoning limit, reasoning-token accounting)

Status: done (2026-12-02)

Post-review fixes (main session, after plan-verifier):
- S5: the runaway hint is now decided from the FIRST attempt inside `completeWithRunawayRetry`. The failure policy keeps an existing hint rather than adding a second one. The folded ratio could fall below 0.9 and pick the wrong hint. A new test covers a runaway first attempt followed by a low-reasoning truncated retry. The existing retry test now expects the hint to quote the first attempt (95 of 100).
- S3: the `openrouter.ts` header comment is updated.
- S7: the `run.ts` line refs in `reviewer-core/docs/architecture.md` and `INSIGHTS.md` are refreshed.
- Live: a reasoning line was logged on PR #7 (`reasoning tokens: 16731 of 18889 output`).
- **D3 superseded (user decision, 2026-12-02): the default effort is now `medium`, not `low`.** On the API-contract canary (commit `0c5b51d`, PR #7, `deepseek/deepseek-v4-flash`), `low` caught 1 of 3 seeded breaks (run `94c99863`). `medium` caught 3 of 3 with the control correctly not flagged (run `253f6c62`: 47 s, $0.026). Each was one run (n=1). The 32k cap still bounds a runaway.

Agreed decisions (2026-12-02): Q3 = (b), targeted retry: Step 5 is in scope (retry once with `reasoning: { effort: "none", exclude: true }` when reasoning is at least 90% of the output on a length failure). Q1 is resolved by the research in F12a, so Step 3 may proceed. Q2 (shared contract), Q4 (docs-heavy chunks) and Q5 (caps for the other callers, and the OpenAI/Anthropic adapters) are follow-ups and out of scope.

## Goal
A runaway review call (its whole output budget going to hidden reasoning, or a loop) now stops at an explicit output cap of 32,768 tokens. Before, it ran to the provider's 131,072-token cap in about 12 minutes; now it stops in roughly 1–3 minutes and fails fast after one attempt. OpenRouter review calls ask for low reasoning effort, with the reasoning text left out of the reply. Every run log shows how many output tokens were hidden reasoning, both on success and on failure, so the next runaway can be diagnosed. A chunk truncated *because of* reasoning gets one retry with reasoning off before the run fails (D8, needs user confirmation).

## Context read
- `AGENTS.md`, `reviewer-core/AGENTS.md`: the engine is pure, and its only side effect is the injected `LLMProvider`. Never bypass `groundFindings()`. After a pipeline change, run the server prompt tests.
- `server/AGENTS.md`: `vendor/shared` and migrations are do-not-touch. Lint enforces the ring rules.
- `reviewer-core/INSIGHTS.md`, top 3:
  1. 2026-12-02: a `finish_reason=length` reply is never re-sent. In map-reduce the failure policy rethrows the cancel error first, else the lowest-index error, and folds the completed chunks' spend into it via `StructuredOutputError.with()` (`openrouter.ts:123`, `structured.ts:117`, `run.ts:276`).
  2. 2026-11-29: `require_parameters: true` is sent for `id === 'openrouter'` only, so strict json_schema routing holds (`openrouter.ts:90`).
  3. 2026-12-02 (Recurring Errors): a `let x: T | null` assigned only inside the `mapBounded` worker closure narrows to `null`. Use a mutable holder object (`run.ts:199` `cancel`).
- `server/INSIGHTS.md`, top 3:
  1. 2026-11-29: a failed run keeps the `StructuredOutputError` tokens and cost and logs `last model output (tail)` only when the raw is non-empty (`run-executor.ts:336-337`). That is why the runaway left no tail line.
  2. 2026-11-20: cost `null` means "no data", never 0.
  3. 2026-11-27: `*.it.test.ts` fixtures serve one structured fixture for every schema, through `MockLLMProvider`, which returns no reasoning field. New log lines must therefore be conditional, or the existing tests change.
- `reviewer-core/docs/architecture.md:46`: documents the truncation fail-fast and needs a cap/reasoning bullet. `reviewer-core/specs/README.md` is empty. `docs/agent-prompts/`: no prompt text changes.
- `docs/plans/2026-12-02-review-engine-batching.md`: D6 (one failed chunk fails the run, user decision Q2), D7 (fail fast on length), D9 (`max_tokens` was out of scope, now reversed by this request), Q4 (server adapters).

## Verified facts
- F1. The request sends `max_tokens` only when `req.maxTokens` is truthy (`reviewer-core/src/llm/openrouter.ts:75`). The OpenRouter-only extra-body fields are spread with an `id === 'openrouter'` guard: `session_id` `:82`, `usage: { include: true }` `:85`, `provider: { require_parameters: true }` `:90`. A spread is exempt from excess-property checks (comment `:80-81`).
- F2. Usage is read only as `prompt_tokens` / `completion_tokens` / `cost` (`openrouter.ts:102-106`). Reasoning tokens are never read.
- F3. The engine's two `completeStructured` calls (`run.ts:231-238`, `:242-249`) pass no `maxTokens`. `ReviewInput` already has the override pattern `mapChunkMaxLines?` (`run.ts:105`).
- F4. **The contract lives in do-not-touch code.** `StructuredRequest` (`server/src/vendor/shared/adapters.ts:55-70`) has `maxTokens?` but no reasoning field. `StructuredResult` (`:72-80`) has no reasoning field. "Carry it on `StructuredResult`" cannot be done literally without a `vendor/shared` edit in both copies. See D4.
- F5. The other `completeStructured` callers:
  - `reviewer-core/src/intent/classify.ts:42`: intent classifier, no `maxTokens`. It goes through whatever provider the workspace picks (`server/src/modules/intent/service.ts:274`).
  - `server/src/modules/conventions/service.ts:82`: conventions extraction, no `maxTokens`.
- F6. `maxTokens` reaches the *non-OpenRouter* adapters too:
  - Anthropic sends `req.maxTokens ?? DEFAULT_MAX_TOKENS` (`server/src/adapters/llm/anthropic.ts:17` = 4096, `:106`).
  - OpenAI maps it to `max_completion_tokens` / `max_tokens` (`server/src/adapters/llm/openai.ts:34`, `:37`).

  So sending 32,768 unconditionally would change Anthropic from 4096 to 32,768 and could exceed some models' output limits. Those adapters are out of scope (see D2).
- F7. The installed `openai` SDK 4.104.0 types `usage.completion_tokens_details?.reasoning_tokens?: number` (`reviewer-core/node_modules/openai/resources/completions.d.ts:99`, `:122`). The field can be read without a cast on `completion_tokens_details`.
- F8. The failure branch is `run-executor.ts:330-347`: `Run failed: <msg>` at `:333`, `spent` at `:336`, the tail line only `if (spent?.rawTail)` at `:337`. The success path destructures spend at `:244`. `StructuredOutputError` is already imported at `:3`.
- F9. `RunEventKind` is `info | tool | result | error` only (`server/src/vendor/shared/contracts/trace.ts:9`). There is no `warn`, so warnings use `info`.
- F10. `StructuredOutputError.with()` rebuilds the error from its fields (`structured.ts:117-136`). Any new field must be added to the constructor data and to `with()`, or it is lost on folding.
- F11. The server builds `new OpenRouterProvider(key, { estimateCost })` for reviews (`server/src/platform/container.ts:419-422`). The model listing uses a bare instance (`:359`).
- F12. **OpenRouter API (NOT verified in this session).** The planner has no web or researcher tool, so the points below come from prior knowledge of the official docs. The main session must confirm each one against the URLs before Step 3 runs (see Q1):
  - `reasoning: { effort: 'high'|'medium'|'low' } | { max_tokens: N }`, plus `exclude: boolean` and `enabled: boolean`. `effort` and `reasoning.max_tokens` are alternatives. For budget-based models, `effort` is converted to a share of the request's `max_tokens` (low ≈ 20%). Reasoning tokens are billed as output tokens even when `exclude: true`. Source: https://openrouter.ai/docs/use-cases/reasoning-tokens
  - `usage.completion_tokens_details.reasoning_tokens` is returned (with `usage: { include: true }`). Source: https://openrouter.ai/docs/use-cases/usage-accounting
  - `provider.require_parameters: true` routes only to endpoints that support **every** parameter in the request. A model whose endpoints do not list `reasoning` in `supported_parameters` (see `/models`) can therefore become unroutable, with an HTTP 404 "No endpoints found that can handle the requested parameters". Sources: https://openrouter.ai/docs/features/provider-routing, https://openrouter.ai/docs/api-reference/parameters
- F12a. **Q1 research results (researcher, 2026-12-02; docs read through a summarising fetcher).**
  - CONFIRMED: `reasoning.effort` accepts max, xhigh, high, medium, low, minimal and none (`none` disables reasoning). `effort` and `reasoning.max_tokens` are mutually exclusive ("one of the following, not both"). Effort maps to a share of the request `max_tokens`: low ≈ 20%, minimal ≈ 10%. Reasoning is billed as output and counts against `max_tokens` even with `exclude: true`.
  - CONFIRMED: `usage.completion_tokens_details.reasoning_tokens` is always returned. `usage: { include: true }` is now deprecated with no effect. Keep sending it (it is harmless) and note it in a comment.
  - CONFIRMED: `require_parameters` routes only to providers that support all request params. `reasoning` appears in per-endpoint `supported_parameters`, so sending it filters endpoints (inferred).
  - LIVE `/models`: `deepseek/deepseek-v4-flash` and `~deepseek/deepseek-v4-flash-latest` both list `reasoning`, `response_format`, `structured_outputs` and `max_tokens`. Per-provider `max_completion_tokens` is 384000–943718, so the 32768 cap is far below every provider cap.
  - UNCLEAR: the "no endpoints" status (docs mention both 404, for provider-policy mismatch, and 503, "no available model provider that meets your routing requirements"). Also unclear whether an over-limit `max_tokens` is clamped or rejected (irrelevant at 32768 for this model).
- F13. Live data (from the request and the coordinator, not re-measured):
  - `~deepseek/deepseek-v4-flash-latest` hit `tokens_out = 131072` per call, ~12 min each, with empty content.
  - The pinned `deepseek/deepseek-v4-flash` produced 1,946 output tokens over 12 chunks in 10.8 s.
  - Run `f677afb9-…` (pinned model, 12 chunks): 11 chunks finished in 1–14 s. Chunk 3/12 (files 32–39, long `docs/plans/*.md`) was still running after more than 5 min, so the pinned model can run away too.

## Design decisions
- **D1. Cap value: `REVIEW_MAX_OUTPUT_TOKENS = 32_768`** in `run.ts`.
  - Why 32k: the measured need is ~1.9k output tokens for a whole 12-chunk review, so a chunk needs well under 2k, and a chunk is ≤ 800 lines / 20 files (`MAP_CHUNK_MAX_LINES`, `MAP_CHUNK_MAX_FILES`). With low reasoning (≈ 20% ≈ 6.5k, F12), ~26k tokens are left for JSON, more than 10× a large chunk's answer. A single-pass review of a big PR (~100 findings at ~200 tokens each ≈ 20k) still fits, so false truncations stay unlikely.
  - Effect on a runaway: it stops at 1/4 of the 131k provider cap, so ~3 min instead of ~12 at the observed rate, and it costs 1/4.
  - Rejected: 16k (too close to a big single-pass answer plus reasoning) and 64k (a runaway still takes ~6 min).
- **D2. Where the cap is set: in the engine, per review call, for OpenRouter only by default.**
  - Rule: `maxTokens = input.maxOutputTokens ?? (input.llm.id === 'openrouter' ? REVIEW_MAX_OUTPUT_TOKENS : undefined)`.
  - Not a provider default, because that would also cap the intent classifier and conventions extraction implicitly.
  - Not unconditional, because F6 would silently change the out-of-scope Anthropic/OpenAI adapters.
  - An explicit `maxOutputTokens` override (integer, clamped ≥ 1) is passed to any provider. This mirrors `mapChunkMaxLines`.
  - The intent classifier and conventions extraction do **not** get the cap in this change (F5). They are a follow-up (Q5): the classifier's failure only logs `intent: unavailable`, but it still costs money.
- **D3. Reasoning setting: provider-level default `OPENROUTER_STRUCTURED_REASONING = { effort: 'low', exclude: true } as const`** in `openrouter.ts`.
  - It is sent only when `this.id === 'openrouter'`, next to `:85`/`:90`. A constructor option `reasoning?: OpenRouterReasoning | null` lets the CI runner override it; `null` sends nothing.
  - A per-call `req.reasoning` (D4 extension type) wins over the default. That is how D8 turns reasoning off.
  - Why `effort: 'low'`: per F12 it works for both effort-based and budget-based models and scales with our `max_tokens` (≈ 6.5k budget, leaving room for the JSON).
  - Why not a fixed `reasoning.max_tokens`: it has to stay below `max_tokens`, and not every model takes it.
  - Why not `enabled: false` by default: it would cut review quality on reasoning models for every call.
  - `exclude: true`: the reasoning text is unused, so leaving it out keeps the response small. It is still billed (F12).
  - Scope note: because the setting is a provider default, it also applies to the intent classifier's OpenRouter calls. Low effort suits a classification. This is stated, not hidden (Q5).
- **D4. Carrying `reasoning` and `reasoningTokens` without touching `vendor/shared` (F4).** Define reviewer-core-local extension types in `llm/structured.ts`:
  - `OpenRouterStructuredRequest<T> extends StructuredRequest<T> { reasoning?: OpenRouterReasoning }`.
  - `StructuredResultWithReasoning<T> = StructuredResult<T> & { reasoningTokens: number | null }`.
  - A guard helper `reasoningTokensOf(res: StructuredResult<unknown>): number | null` reads the optional field structurally and returns `null` when it is absent (other providers, `MockLLMProvider`).
  - `OpenRouterProvider.completeStructured` accepts the extension request and returns the extension result. Both are compatible with the `LLMProvider` method signature.
  - The engine builds its request as a variable typed `OpenRouterStructuredRequest<…>`, not an object literal, so no excess-property error. Other adapters ignore the extra field: they read named fields only (`openai.ts:102`, `anthropic.ts:106`).
  - Promoting both fields into the shared contract is Q2.
- **D5. Reasoning-token semantics: diagnostic, not billing.**
  - Provider: sum `completion_tokens_details?.reasoning_tokens` over attempts. Stay `null` if no attempt reported it.
  - Engine and `with()`: sum the non-null values. The result is `null` only if every part is null. This deliberately differs from the cost rule: one model that doesn't report must not hide another chunk's runaway.
  - `StructuredOutputError` gains `readonly reasoningTokens: number | null` (constructor data `reasoningTokens?`, default `null`). `with(patch)` gains `reasoningTokens?: number | null` and folds it with the same rule (F10).
  - `ReviewOutcome` gains `reasoningTokens: number | null`.
- **D6. Reasoning-runaway hint.**
  - New `REASONING_RUNAWAY_RATIO = 0.9`.
  - When a length failure has `reasoningTokens / tokensOut >= 0.9`, the engine appends `REVIEW_REASONING_RUNAWAY_HINT` instead of `REVIEW_TRUNCATION_HINT`. It says: "The output budget went to hidden reasoning (N of M tokens); pin a model version or switch model — smaller chunks will not help."
  - Reason: the existing hint (map-reduce / smaller chunks) is wrong advice for this failure mode. The live chunk was only ~21.5k tokens in.
- **D7. Routing safety for `reasoning` under `require_parameters` (F12 risk).**
  - In `OpenRouterProvider`, if `create` throws an error with `status` 404 **or 503** (F12a: the status is undocumented) while `reasoning` was sent, re-send the **same attempt once without `reasoning`**. Then remember the model in a private `Set<string>` (`noReasoningModels`) so later calls skip it.
  - A 404 is not billed and does not count as an attempt. `require_parameters` and `usage.include` stay exactly as they are.
  - Alternative rejected: gating on `/models` `supported_parameters`. That needs a network fetch inside `completeStructured` (the `listModels` uses global `fetch` at `:156`, which the fake-client tests cannot intercept) and more code.
  - If Q1 confirms that `reasoning` never affects routing, D7 can be dropped.
- **D8. A chunk that ends with `finish_reason=length` in map-reduce (coordinator design point).** Options:
  - **(a) Keep D6 of the batching plan** (fail the run, fast now with the cap). Cost: 0 extra calls. Risk: one runaway chunk (e.g. run `f677afb9` chunk 3/12) throws away 11 good chunks. The user re-runs and pays again.
  - **(b) Retry that chunk once with reasoning off, then fail if it is still truncated.** Cost: at most one extra capped call per chunk (≤ 32k output; on deepseek-v4-flash about a cent; ~1–3 min worst case). Risks:
    - lower quality for that one chunk;
    - `enabled: false` may be rejected by mandatory-reasoning models, in which case the D7 404 fallback drops it and the chunk then fails as in (a);
    - it doesn't help a visible-content loop.
  - **(c) Skip the truncated chunk** with a warning and `ReviewOutcome.skipped_chunks: { label; reason }[]`, and still finish. Grounding stays on the merged result. Cost: 0 extra calls. Risks:
    - an incomplete review can look "clean" in the UI, which has no incomplete status;
    - the trace and log must say so loudly;
    - it **reverses the user's Q2 decision**.
  - **Recommendation: (b), targeted.** Retry only when the truncated attempt shows a reasoning runaway (`reasoningTokens / tokensOut >= REASONING_RUNAWAY_RATIO`), at most once per chunk (single-pass included), with `reasoning: REVIEW_REASONING_OFF = { effort: "none", exclude: true }` (F12a: `none` is the documented way to disable reasoning). If it still fails, D6 holds, with the spend of both attempts folded via `with()`.
    - Event (kind `info`, F9): `map [3/12]: output cap hit with N reasoning tokens; retrying once with reasoning off`.
    - (c) is a user decision (Q3), not planned.
    - If the user prefers (a), drop Step 5.
- **D9. Out-of-chunk docs.** Excluding long markdown (`docs` / `boilerplate` roles in `server/src/modules/smart-diff/constants.ts:27` `ROLE_RULES`) from code-review chunks, or batching it separately, is a separate follow-up (Q4). It is not in this plan.

## Behaviour in plain words
**Runaway call (model spends the budget on hidden reasoning), single chunk.**
Before:
```
Reviewing 1 changed file(s) in one pass
Reviewing all files in one pass
… (~12 min) …
Run failed: OpenRouter structured output for Review was cut off at the model's output token limit after 1 attempt(s) (finish_reason=length); not retried … use strategy "auto" or "map-reduce" … Issues: Output was not valid JSON: Unexpected end of JSON input
(no tail line; agent_runs.tokens_out = 131072)
```
After (with D8 (b)):
```
Reviewing 1 changed file(s) in one pass
Reviewing all files in one pass
… (~1–3 min, capped at 32768) …
output cap hit with 32700 reasoning tokens; retrying once with reasoning off
… (retry) …
Run failed: OpenRouter structured output for Review was cut off … after 1 attempt(s) (finish_reason=length); not retried … The output budget went to hidden reasoning (32700 of 65536 tokens); pin a model version or switch model — smaller chunks will not help. Issues: …
reasoning tokens: 32700 of 65536 output
```
(If the retry succeeds, the run continues normally and the reasoning line shows the summed total.)

**Normal call (pinned model, 12 chunks).**
Before:
```
Reduced to 9 finding(s); verdict=…, score=…
Citation grounding: 8/9 passed
```
After:
```
Reduced to 9 finding(s); verdict=…, score=…
Citation grounding: 8/9 passed
reasoning tokens: 1210 of 1946 output
```
(The line is written only when a provider reported reasoning tokens. Mock and OpenAI/Anthropic runs print nothing new.)

## Scope
| Path | New / modify | Why |
|------|--------------|-----|
| `reviewer-core/src/llm/structured.ts` | modify | `reasoningTokens` on `StructuredOutputError` + `with()`. `OpenRouterReasoning`, `OpenRouterStructuredRequest`, `StructuredResultWithReasoning`, `reasoningTokensOf` (D4, D5) |
| `reviewer-core/src/llm/openrouter.ts` | modify | `reasoning` default and option, read `reasoning_tokens`, 404 fallback (D3, D5, D7) |
| `reviewer-core/src/review/run.ts` | modify | `REVIEW_MAX_OUTPUT_TOKENS`, `maxOutputTokens?` override, typed request, reasoning sum, `ReviewOutcome.reasoningTokens`, runaway hint, targeted retry (D1, D2, D5, D6, D8) |
| `reviewer-core/src/index.ts` | modify | export the new constants, types and `reasoningTokensOf` |
| `server/src/modules/reviews/run-executor.ts` | modify | the `reasoning tokens: N of M output` line on success (after `:244`) and failure (after `:337`) |
| `reviewer-core/docs/architecture.md`, `reviewer-core/README.md` | modify | cap, reasoning, reasoning-token line, runaway retry (next to `architecture.md:46`) |
| `reviewer-core/test/openrouter.test.ts`, `structured.test.ts`, `run.test.ts` | extend (test-writer) | see Tests |

## Out of scope
- Server `OpenAIProvider` / `AnthropicProvider`: no cap, no reasoning, no reasoning tokens, no `StructuredOutputError` (follow-up, batching plan Q4).
- A cap for the intent classifier and conventions extraction (Q5).
- A DB column for reasoning tokens. None exists, and migrations and `vendor/shared` are do-not-touch. The value lives only in the run log and the trace log.
- Adding `reasoning` / `reasoningTokens` to the shared `StructuredRequest` / `StructuredResult` contract (Q2).
- Option (c) skip-and-continue (Q3). Excluding or separating docs files from chunks (Q4).
- UI, prompts, e2e. Architecture review (architecture-reviewer), plan verification (plan-verifier), `/pr-self-review` (user).

## UI & API map
No UI or API change. See "Behaviour in plain words".

## Constraints
- The engine stays pure. The only I/O is `input.llm`, with no new dependencies (`reviewer-core/AGENTS.md`; skill `onion-architecture` §3 "reviewer-core is a pure domain library").
- No edit to `server/src/vendor/shared/**` or `server/src/db/migrations/**` (root `AGENTS.md` Do-not-touch). Hence the local extension types (D4).
- Keep every existing behaviour:
  - length fail-fast (`openrouter.ts:123`);
  - `with()` folding (`structured.ts:117`);
  - `require_parameters` (`:90`) and `usage.include` (`:85`) sent unchanged;
  - failed runs keep tokens and cost (`run-executor.ts:336-347`, `server/INSIGHTS.md` 2026-11-29);
  - the lowest-index/cancel-first failure policy (`run.ts:274-289`).
- Spend from the D8 retry is folded into the result or error. A retried chunk's `tokensIn/Out/costUsd` include both attempts (cost null rule, `run.ts:271`).
- `groundFindings` runs exactly once on the merged result (`run.ts:303`; `reviewer-core/AGENTS.md`).
- OpenRouter-only body fields are spread behind `this.id === 'openrouter'` (`openrouter.ts:82-90`).
- `ReviewInput` / `ReviewOutcome` change additively. The server call site (`run-executor.ts:217-243`) compiles unchanged.
- ESM relative imports keep `.js` (root `AGENTS.md`).
- Module-level constants are `CONSTANT_CASE`, `as const`, with a comment that says why the value was chosen (skill `typescript-expert`).
- No `any`. Read the optional result field through a type guard, not `as` (skill `typescript-expert` "Type assertions justified and minimal"; `noUncheckedIndexedAccess` is on, `reviewer-core/tsconfig.json`).
- A worker-closure-assigned value uses a holder object, not `let x | null` (`reviewer-core/INSIGHTS.md` 2026-12-02 Recurring Errors).
- The server log lines live in the application ring (`run-executor.ts`), not in routes (skill `onion-architecture` §1).

## Skills for implementer
| Skill | Applies? | Files it governs | Key rules for this change / reason not applicable |
|-------|----------|------------------|----------------------------------------------------|
| onion-architecture | yes | `reviewer-core/src/**`, `server/src/modules/reviews/run-executor.ts` | the engine is pure, with I/O only through the injected provider; the `openai` import stays only in `openrouter.ts` (accepted deviation §6); the server only logs (application ring); no shared-contract edit |
| typescript-expert | yes | every changed `.ts` | `as const` constants with a reason comment; extension interfaces instead of contract edits; a type guard instead of casts; explicit return types on exports; the Error subclass keeps `name` and readonly fields |
| zod | no | — | no schema change (`ReviewSchema`/`ScopedReview` reused) |
| security | no | — | no auth, input endpoints, secrets, exec, paths or SQL. Only numbers are added to the logs |
| fastify-best-practices | no | — | no route or plugin change |
| drizzle-orm-patterns | no | — | no repository change |
| postgresql-table-design | no | — | no schema change (no column, by constraint) |
| frontend-architecture | no | — | no client change |
| react-best-practices | no | — | no client change |
| next-best-practices | no | — | no client change |
| react-testing-library | no | — | no client tests |
| mermaid-diagram | no | — | the architecture.md diagram is unchanged; text bullets only |
| engineering-insights | yes | implementer, at the end | candidates: runaway = reasoning tokens (with numbers), cap rationale, `require_parameters` × `reasoning` result from Q1, local extension types instead of a contract edit |
| pr-self-review | never invoke | — | user-only |

## Steps
1. **Reasoning tokens on the error and the extension types.** Owner: implementer.
   - Files: `reviewer-core/src/llm/structured.ts`.
   - Change:
     - Add `reasoningTokens?: number | null` to the constructor data, and `readonly reasoningTokens: number | null` (default `null`).
     - `with()` accepts `reasoningTokens?` and folds it with the D5 rule.
     - Add `OpenRouterReasoning` (`{ effort?: 'max'|'xhigh'|'high'|'medium'|'low'|'minimal'|'none'; max_tokens?: number; exclude?: boolean; enabled?: boolean }`, never `effort` and `max_tokens` together), `OpenRouterStructuredRequest<T>`, `StructuredResultWithReasoning<T>` and `reasoningTokensOf()` (D4).
     - Message text unchanged.
   - Acceptance: the existing `structured.test.ts` / `openrouter.test.ts` pass unchanged.
   - Verify: `cd reviewer-core && pnpm exec vitest run test/structured.test.ts test/openrouter.test.ts` · `pnpm typecheck`
2. **Read `reasoning_tokens` in the provider.** Owner: implementer.
   - Files: `reviewer-core/src/llm/openrouter.ts`.
   - Change:
     - Next to `:102-103`, sum `res.usage?.completion_tokens_details?.reasoning_tokens` into a nullable holder (F7).
     - Return it on success as `reasoningTokens`, with the return type `StructuredResultWithReasoning<T>`.
     - Pass it into both `StructuredOutputError` throws (`:124`, `:138`).
   - Acceptance: the existing tests pass. Typecheck holds against the `LLMProvider` interface.
   - Verify: `cd reviewer-core && pnpm exec vitest run test/openrouter.test.ts` · `pnpm typecheck`
3. **Send `reasoning`, with the 404 fallback.** Owner: implementer. **Precondition: Q1 confirmed by the main session or the user.**
   - Files: `reviewer-core/src/llm/openrouter.ts`.
   - Change:
     - `OPENROUTER_STRUCTURED_REASONING` constant (D3) and constructor option `reasoning?: OpenRouterReasoning | null`.
     - The parameter type becomes `OpenRouterStructuredRequest<T>`. Effective value = `req.reasoning ?? this.reasoning`, sent as `...(this.id === 'openrouter' && effective && !this.noReasoningModels.has(req.model) ? { reasoning: effective } : {})`.
     - D7: wrap `create` so that an error with `status` 404 or 503 while reasoning was sent adds the model to `noReasoningModels` and re-sends once without it. Any other error rethrows unchanged.
     - Update the header comment.
   - Acceptance: existing tests pass. The `id: 'openai'` path sends no `reasoning`.
   - Verify: `cd reviewer-core && pnpm exec vitest run test/openrouter.test.ts` · `pnpm typecheck`
4. **Output cap and reasoning sum in the engine.** Owner: implementer.
   - Files: `reviewer-core/src/review/run.ts`, `reviewer-core/src/index.ts`.
   - Change:
     - `REVIEW_MAX_OUTPUT_TOKENS = 32_768` with the D1 comment.
     - `ReviewInput.maxOutputTokens?` (integer, clamped ≥ 1).
     - Compute `maxTokens` per D2 once and add it to both requests, built as `OpenRouterStructuredRequest` variables (`:231`, `:242`).
     - `ChunkResult.res` gains `reasoningTokens` via `reasoningTokensOf(r)`.
     - Sum it in the loop at `:268-272` (D5 rule) into `ReviewOutcome.reasoningTokens`, and fold it in the failure `with()` at `:281`.
     - D6: `REASONING_RUNAWAY_RATIO`, `REVIEW_REASONING_RUNAWAY_HINT`; choose the hint by ratio when `finishReason === 'length'`.
     - Export the new constants.
   - Acceptance: the existing `run.test.ts` passes. A fake `llm.id = 'openrouter'` receives `maxTokens: 32768`, and a fake with another id receives none.
   - Verify: `cd reviewer-core && pnpm test && pnpm typecheck` · `cd server && pnpm exec vitest run test/prompt-structured.test.ts test/prompt-callers.test.ts && pnpm typecheck`
5. **Targeted retry of a reasoning-runaway chunk (D8 (b)).** Owner: implementer. **Skip if the user picks (a) or (c) in Q3.**
   - Files: `reviewer-core/src/review/run.ts`, `index.ts`.
   - Change:
     - `REVIEW_REASONING_OFF = { effort: "none", exclude: true } as const` (F12a).
     - In the worker, wrap the call. On `StructuredOutputError` with `finishReason === 'length'` and ratio ≥ `REASONING_RUNAWAY_RATIO`, emit the `info` event (D8), call again once with `reasoning: REVIEW_REASONING_OFF`, and add the first attempt's tokens/cost/reasoning to the result.
     - If the second call throws a `StructuredOutputError`, rethrow `err2.with({ first attempt's spend })` so the D6 policy and hints still apply.
     - `checkCancelled()` runs again before the retry.
   - Acceptance: a non-runaway length failure still makes exactly 1 call.
   - Verify: `cd reviewer-core && pnpm test && pnpm typecheck`
6. **Server log lines.** Owner: implementer.
   - Files: `server/src/modules/reviews/run-executor.ts`.
   - Change:
     - After `:244`: `if (outcome.reasoningTokens != null) runLog.info(\`reasoning tokens: ${outcome.reasoningTokens} of ${tokensOut} output\`)`.
     - After `:337`: the same with `spent.reasoningTokens` / `spent.tokensOut`.
     - No change to what is persisted.
   - Acceptance: `reviews.it.test.ts` is unchanged (the mock reports no reasoning, so there are no new lines).
   - Verify: `cd server && pnpm exec vitest run test/reviews-helpers.test.ts && pnpm typecheck && pnpm lint`
7. **Docs.** Owner: implementer.
   - Files: `reviewer-core/docs/architecture.md` (next to `:46`), `reviewer-core/README.md`.
   - Change: cap and why, reasoning default, the log line, the runaway hint and retry. No new doc, so no README row.
   - Verify: proofread; line refs match.
8. **New tests.** Owner: test-writer, after implementer. See Tests.
9. **Insights.** Owner: implementer, at the end. Run `engineering-insights` for reviewer-core and server (append-only).

## Tests
| Owner | Path | What it pins |
|-------|------|--------------|
| implementer | `reviewer-core/test/*.test.ts` (existing) | the whole suite passes unchanged, including length fail-fast `openrouter.test.ts:33-46`, retries on `stop`, `with()` folding |
| implementer | `server/test/prompt-structured.test.ts`, `prompt-callers.test.ts`, `reviews.it.test.ts` (existing) | pipeline compatible. The failure case `:318` keeps tokens and cost. There are no new log lines with the mock |
| test-writer | `reviewer-core/test/openrouter.test.ts` (extend; fake `create`, no network) | For `id: 'openrouter'`: the request body has `reasoning: { effort: 'low', exclude: true }`, `max_tokens` when `req.maxTokens` is set, plus the unchanged `provider.require_parameters` and `usage.include`. `id: 'openai'` → no `reasoning`. `req.reasoning` overrides the default. The constructor `reasoning: null` → none sent. `completion_tokens_details.reasoning_tokens` is summed across repair attempts into `result.reasoningTokens`; absent → `null`. On length failure the error carries `reasoningTokens`. A 404 or 503 with reasoning → second `create` without `reasoning`, and the next call skips it. A non-404 error is not retried |
| test-writer | `reviewer-core/test/structured.test.ts` (extend) | the `reasoningTokens` default is `null`. `with()` sums non-null values, keeps `null`+`null` = `null`, and `5`+`null` = `5`. Existing fields are preserved |
| test-writer | `reviewer-core/test/run.test.ts` (extend; fake `LLMProvider`) | `id: 'openrouter'` → each call gets `maxTokens: 32768`. Another id → no `maxTokens`. The `maxOutputTokens: 1000` override reaches any provider; fractions and ≤ 0 are clamped. `ReviewOutcome.reasoningTokens` is summed across map chunks; all-null → `null`. A chunk failure folds the completed chunks' reasoning tokens into the error. A length failure with ratio ≥ 0.9 → runaway hint (not the map-reduce hint). With Step 5: exactly one retry with `reasoning.effort === "none"`, the spend of both attempts on the result or error, no retry when the ratio < 0.9, and the retry event text |
| test-writer | `server/test/reviews.it.test.ts` or a run-executor unit test (extend) | a fake provider that returns `reasoningTokens` → the `reasoning tokens: N of M output` log line on success and on failure |

- Final run per touched package: `cd reviewer-core && pnpm test && pnpm typecheck` · `cd server && pnpm test && pnpm typecheck && pnpm lint` (the `*.it` tests need Docker).

## Acceptance criteria
- An OpenRouter review call carries `max_tokens: 32768` and `reasoning: { effort: 'low', exclude: true }`. The intent classifier and conventions extraction requests carry no `max_tokens` (the classifier does get the provider reasoning default, D3).
- A runaway call stops at ≤ 32,768 output tokens and fails after 1 attempt, plus at most 1 targeted retry (Step 5). The failed run still records its tokens and cost and logs `reasoning tokens: N of M output`.
- A normal run logs the reasoning line when the provider reports it.
- No change to `vendor/shared`, migrations, or the OpenAI/Anthropic adapters.

## Pipeline
implementer (Steps 1–7, 9) → test-writer (Step 8) → (architecture-reviewer ∥ plan-verifier) → user `/pr-self-review`.

## Risks & open questions
- **Q1 (mostly resolved 2026-12-02, see F12a).** Step 3 may proceed. What remains: the "no endpoints" status (handled by matching 404 or 503), and clamp vs reject for an over-limit `max_tokens` (irrelevant at 32768 for the current model).
  - Check the `reasoning` fields and the effort → budget mapping.
  - Check that `reasoning` counts for `require_parameters` (and that the "no endpoints" status is 404).
  - Check `GET /models` `supported_parameters` for `deepseek/deepseek-v4-flash`: does it list `reasoning`?
  - If routing is unaffected, drop D7. If it is affected and the status is not 404, adjust D7's match.
- **Q2: shared contract.** Should `reasoning?` / `reasoningTokens?` move into `StructuredRequest` / `StructuredResult` (both `vendor/shared` copies, coordinated)? Until then, the D4 local extension types are a shadow contract that only OpenRouter honours.
- **Q3 (user decision): truncated chunk policy.** The recommendation is (b), targeted (Step 5). (a) means dropping Step 5. (c), skip-and-continue with `skipped_chunks`, reverses the Q2 decision of 2026-12-02 and needs a visible "incomplete" marker in the trace and log (and ideally the UI). It is not planned.
- **Q4 (follow-up): docs-heavy chunks.** Run `f677afb9` chunk 3 was mostly long `docs/plans/*.md`. Consider excluding the `docs`/`boilerplate` roles (`smart-diff/constants.ts:27` `ROLE_RULES`) from code-review chunks, or batching them separately. This needs that classifier to move into the engine, or to be passed in by the server. Separate plan.
- **Q5 (follow-up): caps for the intent classifier and conventions extraction**, each with its own constant. The OpenAI/Anthropic adapters (cap semantics, `StructuredOutputError`, reasoning tokens) remain the batching plan's Q4 follow-up.
- **Risk: models with an output limit below 32k.** If OpenRouter rejects rather than clamps `max_tokens` above a model's limit, such a model fails on every call. Mitigation: the `maxOutputTokens` override. Check during Q1.
- **Risk: `effort: 'low'` may slightly reduce finding quality** on reasoning models. The constructor option allows `null` or another effort.
- **Risk: `enabled: false` on a mandatory-reasoning model** may be rejected or ignored. Then the Step 5 retry falls through D7, or simply truncates again, and the run fails as in (a), with the extra spend folded in.
- **Risk: visible-content loops** (not reasoning) are only bounded by the cap. They are not retried (ratio < 0.9). This is intended.
- **Inference:** "~1–3 min instead of ~12" assumes the observed ~180 tokens/s runaway rate (131k in ~12 min). Measure on a re-run of `f677afb9`.
