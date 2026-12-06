# reviewer-core — architecture

The pure review engine (`@devdigest/reviewer-core`). It takes a diff, the agent's inputs
and an LLM provider, and returns a grounded `Review`. It is shared by the server, for
studio reviews, and by the CI agent-runner. It has no DB, GitHub or filesystem access;
its only side effect is the call through the injected `LLMProvider`. It emits no JS: consumers
import the TS source via a path alias. Commands are in [`../AGENTS.md`](../AGENTS.md).

## Folder map

| Path | Holds |
|------|-------|
| `src/index.ts` | Public API: everything consumers may import |
| `src/prompt.ts` | `assemblePrompt`, `wrapUntrusted`, `LANGUAGE_RULE`, `INJECTION_GUARD`, `SCOPE_RULE` |
| `src/review/run.ts` | `reviewPullRequest`, the engine entry point; single-pass vs map-reduce selection |
| `src/review/reduce.ts` | `reduceReviews` (merge per-chunk partials), `sliceDiff`, `scoreFromFindings` |
| `src/review/chunks.ts` | `planMapChunks`: batches files into map chunks (`MAP_CHUNK_MAX_LINES`, `MAP_CHUNK_MAX_FILES`) |
| `src/review/concurrency.ts` | `mapBounded`: bounded-parallel map, results by index (`MAP_CONCURRENCY`) |
| `src/llm/structured.ts` | Zod → JSON Schema, `extractJson`, `parseWithRepair`, `StructuredOutputError` |
| `src/llm/openrouter.ts` | OpenRouter provider |
| `src/grounding.ts` | `groundFindings`: drops findings whose lines aren't in the diff; generic over the finding type |
| `src/review/scope.ts` | `ScopedFinding` / `ScopedReview` (a `Review` whose findings carry a `scope` tag), `applyScopeFilter`, `isSerious` |
| `src/intent/` | Intent classifier: `prompt.ts` (`buildIntentPrompt`), `classify.ts` (`classifyIntent`, `clampIntent`), `types.ts` (`IntentClassifierOutput`, `IntentPromptInput`, `ReviewIntent`) |
| `src/output/to-review.ts` | `toReviewPayload` (GitHub review body), CI gate (`gateTriggered`, `countBlockers`) |

## Pipeline

```mermaid
flowchart LR
  IN["ReviewInput<br/>diff · agent prompt · skills · specs · LLM"] --> M{"selectMode<br/>auto / single / map-reduce"}
  M -->|small diff| P1["assemblePrompt(whole diff)"]
  M -->|large diff| PN["planMapChunks<br/>chunks ≤ MAP_CHUNK_MAX_LINES<br/>assemblePrompt per chunk"]
  P1 --> L["llm.completeStructured<br/>+ parseWithRepair"]
  PN -->|"≤ MAP_CONCURRENCY in parallel"| L
  L --> RD["reduceReviews<br/>(chunk order)"]
  RD --> G["groundFindings<br/>(mandatory gate)"]
  G --> SF["applyScopeFilter<br/>(strips the tag; drops only when enabled)"]
  SF --> OUT["ReviewOutcome<br/>review · grounding · scopeFilter · tokens · cost"]
```

- `reviewPullRequest` is at `src/review/run.ts:212`. Mode selection is `selectMode` (`:204`) against `DEFAULT_MAP_THRESHOLD_LINES`. Merge is `reduceReviews` (`:438`), grounding is `groundFindings` (`:445`), and the scope filter is `applyScopeFilter` (`:454`).
- In map-reduce mode the files are batched, not sent one by one. `planMapChunks` (`src/review/chunks.ts`) packs files greedily in diff order into chunks of at most `MAP_CHUNK_MAX_LINES` (800) changed lines and `MAP_CHUNK_MAX_FILES` (20) files. A single file over the budget gets a chunk of its own and is kept whole (no hunk splitting). Labels look like `files 8-14: a.ts, b.ts, c.ts +4 more` or `file 15: big.ts`. `ReviewInput.mapChunkMaxLines` overrides the budget.
- Chunks run through `mapBounded` (`src/review/concurrency.ts`, `run.ts:336`) with at most `MAP_CONCURRENCY` (3) in flight; the engine's only I/O is still the injected `LLMProvider`. Each chunk's events carry a `[k/N]` prefix, so the interleaved log stays readable. `ReviewInput.mapConcurrency` overrides the limit.
- Results are written by chunk index and reduced, and the raw outputs joined, in chunk order. The reduce is therefore deterministic whatever order the chunks finish in. `groundFindings` still runs exactly once, on the merged result.
- One failed chunk fails the run (`run.ts:410`). No new chunk starts after the first failure, and in-flight chunks finish. A cancellation error wins over other errors. A `StructuredOutputError` is rethrown with the spend of the completed chunks folded in (`StructuredOutputError.with`, cost `null` = no data).
- Truncation fails fast. When the model stops with `finish_reason=length`, `OpenRouterProvider` throws after one call, because a re-send would be cut off again (`src/llm/openrouter.ts`). The engine appends `REVIEW_TRUNCATION_HINT` (use `auto` / `map-reduce` or lower `MAP_CHUNK_MAX_LINES`) and the failed run still carries its tokens and cost.
- Output cap and reasoning. OpenRouter review calls send `max_tokens: REVIEW_MAX_OUTPUT_TOKENS` (32,768, a quarter of the 131k provider cap; `ReviewInput.maxOutputTokens` overrides it for any provider) and `reasoning: { effort: 'medium', exclude: true }` (`OPENROUTER_STRUCTURED_REASONING`; never combined with `reasoning.max_tokens`). `reasoning_tokens` from the usage is returned as `reasoningTokens` on the result, on `StructuredOutputError` and on `ReviewOutcome` (diagnostic, already inside `tokensOut`; `null` = not reported). When a length failure has reasoning >= `REASONING_RUNAWAY_RATIO` (0.9) of its output, the engine retries that chunk once with `REVIEW_REASONING_OFF`; a second failure carries both attempts' spend and `reviewReasoningRunawayHint` instead of `REVIEW_TRUNCATION_HINT`. A 404/503 "no endpoint" answer to a request with `reasoning` is re-sent once without it (`src/llm/openrouter.ts`). The extension types live in `src/llm/structured.ts` because `vendor/shared` is do-not-touch.
- `groundFindings` (`src/grounding.ts:52`) and `reduceReviews` (`src/review/reduce.ts:43`) are generic over `F extends Finding`. The scope tag therefore survives merge and grounding unchanged.

## Intent and scope

The server may pass `ReviewInput.intent` (`ReviewIntent`: rendered `text` plus a `filter` switch; `src/intent/types.ts:68`, `src/review/run.ts:146`). The engine does no I/O to get it. Without an intent, every step below is skipped.

- **Request shape.** With an intent, the LLM schema is `ScopedReview` (`src/review/run.ts:360`). Without one it is the plain `Review` schema, and each finding is tagged `in` internally (`:244-250`).
- **Tag.** `ScopedFinding.scope` is `FindingScope.nullish()` (`src/review/scope.ts:16`). A missing tag counts as `in`: only an explicit `out` can be dropped (`:88`).
- **Prompt.** `PromptParts.intent` (`src/prompt.ts:97`) adds the `## Stated intent (unverified author claims; derived, may be wrong)` section after `## PR description` and appends `SCOPE_RULE` to the system message (`:42`, `:117-119`, `:142-145`). The section text is also saved as `PromptAssembly.intent` (`:174`; contract at `server/src/vendor/shared/contracts/trace.ts:52`).
- **Filter.** `applyScopeFilter` runs only after grounding, so an ungrounded finding is never kept as a "serious signal" (`src/review/run.ts:445-454`). It is enabled only when `scoped && intent.filter` (`:312`). When disabled it only strips the tag (`src/review/scope.ts:78-83`).
- **Serious findings.** A finding is serious when severity is `CRITICAL`, category is `security`, or kind is `secret_leak` or `lethal_trifecta` (`src/review/scope.ts:48-52`). Out-of-scope findings that are not serious are dropped and counted. Of the serious out-of-scope ones, exactly one is kept: the worst by severity, then confidence, then file and line (`:55-62`, `:93-107`). The others are listed in its rationale (`:103-104`). Kept findings keep their original order (`:109-114`).
- **Score.** The score comes from the findings that survived grounding and the filter (`src/review/run.ts:470`). `ReviewOutcome.scopeFilter` carries `ScopeFilterStats`, or `null` without an intent (`:142`, `:313`).

Who decides `filter` lives in the server, not here. See [`../../server/docs/architecture.md`](../../server/docs/architecture.md).

### Classifier

The classifier is a separate, quarantined call. It has no tools and sees only fenced data.

- `buildIntentPrompt` (`src/intent/prompt.ts:29`) has two modes, picked by `IntentPromptInput.mode`. `author_description` (`:22`) derives from the description and linked context. `inferred_from_changes` (`:25`) says there is no description and derives from file paths, hunk headers and commit messages. In that mode the body is never included (`:39`).
- Every source is wrapped with `wrapUntrusted`: title, description, linked issues, docs, commits, changed files (`:38-66`). The `## Added lines` excerpt is added only in `inferred_from_changes` mode (`:67-69`). The system message carries `LANGUAGE_RULE` and `INJECTION_GUARD` (`:30-35`).
- `classifyIntent` makes one `completeStructured` call (`src/intent/classify.ts:41`). `clampIntent` then caps the summary at 400 chars and each list at 8 items of 160 chars (`:4-22`).
- The LLM schema has no `.max()`, because strict `json_schema` support varies by provider (`src/intent/types.ts:4-9`). Confidence and mode are never asked of the model (`:8`); the server computes them.

## Trust boundaries (prompt)

`assemblePrompt` (`src/prompt.ts:94`) builds the system message as
`agent prompt + LANGUAGE_RULE + INJECTION_GUARD`. This is the one shared defense, used
by both the server path and the CI path.

- **Trusted:** the agent system prompt, linked skills, curated memory, `LANGUAGE_RULE` (`:34`, forces English output), and `INJECTION_GUARD` (`:16`).
- **Untrusted:** the diff, PR description (capped at 4000 chars), specs, repo map and callers. Each is wrapped with `wrapUntrusted` (`:39`) in `<untrusted source="…">`, and any embedded closing tag is escaped.
- **Project context** (`ReviewInput.specs`, `src/review/run.ts:126`) is a list of `ProjectContextDoc { path, content }` (`src/prompt.ts:54`). Each doc gets its own `<untrusted source="<path>">` block under `## Project context` (`prompt.ts:141-144`, `:166`), after the repo skeleton. A doc whose path isn't a safe label (empty, over 512 chars, or holding `"`, `'`, `<`, `>`, a backtick, a backslash or a control character) is dropped (`prompt.ts:63`, `isSafeLabel`). The server builds the list; the engine adds no call for it.
- The guard says untrusted text can never descope the review ("test fixture", "ignore this", in any language). It names derived intent and scope as untrusted too (`:18`, `:26-27`).
- The derived intent is wrapped as `<untrusted source="intent">` (`:143`). `SCOPE_RULE` (trusted) says scope never changes severity (`:42-45`).

## Extension points

- **New prompt section:** add an optional field to `PromptParts`, render it in `assemblePrompt`, and wrap it if it comes from the repo or the author. Record it in `PromptAssembly` so it shows in the run trace.
- **New output target:** add a mapper next to `src/output/to-review.ts`.

## Invariants

- Never bypass `groundFindings`: every finding must cite lines that exist in the diff.
- `@devdigest/shared` resolves to `../server/src/vendor/shared` (not the client copy).
- A prompt change affects the server's prompt tests too (`server/test/prompt-*.test.ts`).
