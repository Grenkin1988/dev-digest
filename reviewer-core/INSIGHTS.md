# reviewer-core — insights

Append-only: never overwrite this file. In-place edits are allowed only to add or refresh `file:line` evidence, or to fix an entry that the same session's change made wrong. Re-read it before adding an entry so you do not
duplicate one. Date each entry, cite the `path/file.ts:NN` (symbol) it is grounded in (the line number is mandatory), and record only
substantial findings (prefer "X times out after 30 items" over "X can be tricky").
Every entry belongs under one of the 7 sections below. Written by the
`engineering-insights` skill (`.claude/skills/engineering-insights/`).

## What Works

## What Doesn't Work
- **2026-12-02** — `reasoning.effort: 'low'` hurts review recall on `deepseek/deepseek-v4-flash`.
  - Measured with a seeded API-contract canary (commit `0c5b51d`, PR #7) that has 3 breaks which compile and pass CI: a route moved, a response field renamed, and an optional request field made required. It also has 1 additive control change.
  - At `low`, the API Contract Reviewer caught only the route move (run `94c99863`). The two schema changes were missed, although the chunk contained `schemas.ts` and the attached `breaking-change` skill names both cases word for word.
  - At `medium`, it caught 3 of 3 and did not flag the control (run `253f6c62`: 47 s, $0.026).
  - The default is therefore `medium`. This is one run per setting (n=1).
  - Re-run the canary before lowering the effort to save cost: a missed break doesn't fail anything, so nothing else will catch it.

  Evidence: `reviewer-core/src/llm/openrouter.ts:51` (OPENROUTER_STRUCTURED_REASONING effort), `server/src/modules/conventions/schemas.ts:22` (seeded rename, in the canary commit).

## Codebase Patterns
- **2026-11-24** — reviewer-core tests aren't self-contained:
  - `run.test.ts` borrows the server's mocks, and `grounding.test.ts` (moved here from `server/test`) borrows the server's unified-diff parser, both by relative path.
  - `@devdigest/shared` resolves to `server/src/vendor/shared` (vitest alias).

  So `pnpm test` here needs the `server/` tree next to it, but not its node_modules. `OpenRouterProvider` (the one `openai` SDK import) stays in the engine on purpose: the CI agent-runner uses reviewer-core without the server's adapters. Evidence: `reviewer-core/test/grounding.test.ts:5` (parseUnifiedDiff import), `reviewer-core/test/run.test.ts:3` (server mocks), `reviewer-core/vitest.config.ts:9` (shared alias), `reviewer-core/src/llm/openrouter.ts:1` (openai import).
- **2026-11-27** — With an intent the engine requests `ScopedReview` (a local schema; the shared `Finding` contract is unchanged), then runs `groundFindings` → `applyScopeFilter` → score. `scope` is nullish and only an explicit `"out"` can be dropped, so a model that omits the tag (or a one-fixture mock) never loses findings. `groundFindings` and `reduceReviews` became generic over the finding type so the tag survives to the filter. Evidence: `reviewer-core/src/review/scope.ts:13` (ScopedFinding), `reviewer-core/src/review/run.ts:251` (scoped switch).
- **2026-12-05** — Project-context docs (`ReviewInput.specs`) are wrapped with the positional label `spec-<i>`, not the file path, so the model cannot name the document it relies on. Any feature that needs findings to cite a doc (SPEC-01) must pass the path and use it as the label. Constrain the path first (no `"`, `<`, `>` or newline), because it is repo-derived text going into the wrapper's label. Evidence: `reviewer-core/src/prompt.ts:129` (specs wrapUntrusted label), `reviewer-core/src/review/run.ts:126` (ReviewInput.specs).

## Tool & Library Notes
- **2026-11-29** — OpenRouter does not guarantee strict `response_format: json_schema`: unless the request sets `provider: { require_parameters: true }`, it may route to an endpoint that ignores the schema, and the output then passes only after repair retries, each of which re-sends the whole prompt (on a 240k-token PR prompt the completed runs logged ~721k input tokens, about 3 calls), or never does. The flag is now sent for `id === 'openrouter'` only. A run that still fails throws `StructuredOutputError`, which carries the last Zod issues, `finish_reason` (`length` = truncated), `rawTail` and the spent tokens/cost. Before this change, the cause and the spend were discarded. Evidence: `reviewer-core/src/llm/openrouter.ts:90` (require_parameters), `reviewer-core/src/llm/openrouter.ts:124` (throw), `reviewer-core/src/llm/structured.ts:55` (StructuredOutputError).

- **2026-12-02** — A structured reply with `finish_reason=length` is never re-sent: the repair loop throws `StructuredOutputError` right after the first such attempt (before, 3 calls re-sent the whole prompt, ~18 min on a 87-file PR). In map-reduce one failed chunk fails the run; the engine rethrows the cancel error first, else the lowest-index error, folding the completed chunks' tokens/cost into it via `StructuredOutputError.with()` so the failed run still records its spend (cost `null` = "no data" propagates). Evidence: `reviewer-core/src/llm/openrouter.ts:123` (length fail-fast), `reviewer-core/src/llm/structured.ts:117` (with), `reviewer-core/src/review/run.ts:410` (failure policy).
- **2026-12-02** — The old comments claiming `DEFAULT_MAP_THRESHOLD_LINES` / `DEFAULT_REVIEW_MAX_RETRIES` mirror server constants (`FILE_MAP_THRESHOLD_LINES`, `REVIEW_MAX_RETRIES`) were stale: those do not exist in `server/`, and the server passes no override, so the engine defaults are the only values. Evidence: `reviewer-core/src/review/run.ts:49` (DEFAULT_REVIEW_MAX_RETRIES).

- **2026-12-02** — `reasoning` / `reasoningTokens` are NOT in the shared `StructuredRequest` / `StructuredResult` (do-not-touch `vendor/shared`). They live as reviewer-core-local extension types; the engine builds requests as typed variables (a spread-built object literal fails excess-property checks) and reads the result via the `reasoningTokensOf` guard, so mocks and OpenAI/Anthropic yield `null`. Reasoning tokens are summed as a diagnostic (null only if all parts null), unlike cost where null propagates. Never send `effort` together with `reasoning.max_tokens` (OpenRouter: one of, not both). Evidence: `reviewer-core/src/llm/structured.ts:71` (OpenRouterStructuredRequest), `reviewer-core/src/llm/structured.ts:84` (reasoningTokensOf), `reviewer-core/src/review/run.ts:290` (completeWithRunawayRetry).
- **2026-12-02** — Under `provider.require_parameters`, adding `reasoning` can make a model unroutable; OpenRouter's "no endpoints" status is undocumented (404 or 503), so the provider re-sends once without `reasoning` on either and remembers the model in `noReasoningModels`. `usage: { include: true }` is deprecated (usage is always returned) but kept. Evidence: `reviewer-core/src/llm/openrouter.ts:52` (isNoEndpointError), `reviewer-core/src/llm/openrouter.ts:151` (fallback).

## Recurring Errors & Fixes
- **2026-12-02** — In `reviewPullRequest`, a `let x: T | null = null` that is only assigned inside the `mapBounded` worker closure is narrowed to `null` by TS, so `x ?? …` fails typecheck with `never`. Use a mutable holder object (`const cancel = { hit: false }`) instead of a bare `let`. Evidence: `reviewer-core/src/review/run.ts:410` (failure policy reads `cancel.hit`).

## Session Notes

## Open Questions
- **2026-12-12** — Unverified at scale (1 observation): the review prompt carries the raw unified diff with NO per-line numbers, so the model must count new-side lines from the `@@` header and can cite off by one. Seen in the SPEC-03 eval (Security Reviewer, deepseek/deepseek-v4-flash): a correct CRITICAL command-injection finding cited `convert.ts:3` (function signature) instead of `:4` (the `exec` call), which grounding kept (line 3 is in the diff) and eval matching scored as a miss. If eval recall shows repeated near-miss citations, consider annotating diff lines with their numbers in the prompt (reviewer-core change, needs a spec) rather than loosening eval matching. Evidence: `reviewer-core/src/review/run.ts:232` (assemblePrompt with diff.raw), `reviewer-core/src/review/run.ts:237` (single-pass chunk uses diff.raw).
