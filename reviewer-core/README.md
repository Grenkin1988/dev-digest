# `@devdigest/reviewer-core` — the review engine

Pure review logic: **diff → prompt → LLM → grounded findings**. No database,
GitHub, or filesystem; the only side effect is an LLM call through an **injected**
`LLMProvider`, which is what makes it mock-testable.

In the starter the **server** (`@devdigest/api`) is its only consumer — for local
reviews in the studio. (The CI runner that runs the same engine in GitHub Actions
is added back in the Export-to-CI milestone, M6.) The server wires it via a tsconfig
path alias (`@devdigest/reviewer-core` → `../reviewer-core/src`) and consumes the
TypeScript **source** directly (tsx in dev, vitest in tests). The package never
emits JS — its `build` is a type-check.

## Pipeline

```mermaid
flowchart LR
  IN["inputs<br/>diff · system prompt · repo map"] --> PROMPT["assemblePrompt()<br/>prompt.ts"]
  PROMPT --> WRAP["wrapUntrusted() + INJECTION_GUARD<br/>fence untrusted content vs prompt injection"]
  WRAP --> LLM["LLMProvider (injected)<br/>llm/openrouter.ts"]
  LLM --> STRUCT["structured output<br/>llm/structured.ts<br/>Zod → JSON Schema · parse-with-repair"]
  STRUCT --> GROUND["groundFindings()<br/>grounding.ts<br/>mechanical citation gate vs the diff"]
  GROUND --> OUT["Review<br/>verdict · score · grounded findings"]
```

The grounding step is the mandatory gate: a finding that doesn't cite a real line
in the diff is dropped, so the engine can't hallucinate locations. The score is
recomputed deterministically from the **surviving** findings, not trusted from the
model. `review/run.ts` orchestrates the run (single-pass by default).

For a large multi-file diff, `auto` / `map-reduce` batches files into chunks of up
to 800 changed lines (`review/chunks.ts`) and reviews up to 3 chunks at once
(`review/concurrency.ts`). Partials are reduced in chunk order and grounded once.
One failed chunk fails the run, keeping the spend. A structured reply cut off by
the model's output limit (`finish_reason=length`) is not re-sent: it fails after
one call with a hint to use `auto` / `map-reduce` or lower the chunk budget.

Runaway guard: each review call to an OpenRouter provider carries
`max_tokens: REVIEW_MAX_OUTPUT_TOKENS` (32,768; override with `ReviewInput.maxOutputTokens`,
which reaches any provider) and `reasoning: { effort: 'medium', exclude: true }`
(`OPENROUTER_STRUCTURED_REASONING`; constructor option `reasoning`, `null` = send nothing).
The provider reads `usage.completion_tokens_details.reasoning_tokens` and returns it as
`reasoningTokens` (also on `StructuredOutputError` and `ReviewOutcome`; `null` = not
reported). A chunk cut off with >= 90% of its output as reasoning gets one retry with
`reasoning: { effort: 'none', exclude: true }`; if it still fails, the hint says to pin or
switch the model instead of shrinking chunks. If OpenRouter answers 404/503 because no
endpoint supports `reasoning`, the provider re-sends once without it and remembers the model.

The engine also accepts optional prompt slots the **later milestones** start
feeding it — `skills` (M2), `memory` (M7), `specs` (M5), `callers` — plus a
`reduce()`/map-reduce path and a `toReview()` CI payload helper used from M6.
In the starter the server passes only the diff, system prompt, and repo map; the
extra slots are omitted, so `assemblePrompt` simply leaves those sections out.

## Public API

Exported from `src/index.ts`: `assemblePrompt` / `wrapUntrusted` (prompt),
`groundFindings` / `groundingSummary` (grounding), `toJsonSchema` / `extractJson`
/ `parseWithRepair` (structured output), plus the `run` entrypoint and
`reduce`. Contracts (`Review`, `Finding`, `Verdict`, …) come from
`@devdigest/shared`.

## Testing

`npm test` (vitest) — hermetic units with a stubbed `LLMProvider`: prompt
assembly, the grounding gate, `toReview` selection, and a full `run`. No keys,
no network. `npm run typecheck` doubles as the build. See
[`../TESTING.md`](../TESTING.md).
