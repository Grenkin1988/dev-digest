# PR Brief engine (reviewer-core)

Type: reference. Spec: [SPEC-02](../../specs/SPEC-02-pr-brief.md). Caller and wiring: [`server/docs/pr-brief.md`](../../server/docs/pr-brief.md). Prompt text: [`docs/agent-prompts/risk-brief.md`](../../docs/agent-prompts/risk-brief.md).

Pure TypeScript in `src/brief/`. No I/O beyond the injected `LLMProvider`. The server builds the input and stores the result. All exports are in `src/index.ts:104-129`.

## API

| Export | Role | Evidence |
|--------|------|----------|
| `buildBriefPrompt(input)` | System + user messages from fenced, untrusted sections | `src/brief/prompt.ts:133` |
| `fitBriefPrompt(input, budgetTokens, estimate)` | Cuts input until the estimate fits; returns `fits`, `messages`, `tokensEst`, `inputs` | `src/brief/fit.ts:25` |
| `generateBrief({llm, model, messages, maxTokens, sessionId?})` | One structured call | `src/brief/generate.ts:25` |
| `groundBrief(output, facts)` | Keeps only paths and lines the PR can back up; applies caps; counts drops | `src/brief/ground.ts:41` |
| `BriefOutputError` | Thrown by `groundBrief` on an empty summary | `src/brief/ground.ts:12` |
| `BriefModelOutput` | Zod schema of the model reply | `src/brief/types.ts:9` |
| `MAX_RISKS` 8, `MAX_FOCUS` 10, `SUMMARY_MAX_CHARS` 600 | Output caps | `src/brief/constants.ts:2-4` |

## Prompt

- Every untrusted source goes through `wrapUntrusted` with a source label: `pr-title`, `pr-description`, `issue-<ref>`, `doc:<path>`, `changed-files`, `intent`, `blast-radius` (`src/brief/prompt.ts:62`, `:68`, `:78`, `:86`, `:95`, `:112`, `:126`). The system message holds `INJECTION_GUARD` (`prompt.ts:134`).
- A doc whose path fails `isSafeLabel` is labelled `doc-<index>` (`prompt.ts:82`). `isSafeLabel` is exported from `src/prompt.ts:63` (module only, not from `index.ts`).
- The model sees hunk headers as new-side ranges only, never hunk bodies, and never the `@@ ... funcName` context text (`prompt.ts:11-13`, `:35-49`).
- Existing findings are given per file as line numbers only (`prompt.ts:43`).

## Fit and cut order

`fitBriefPrompt` measures `estimate(system + "\n" + user)` and cuts in this order until it fits (`src/brief/fit.ts:56-120`):

1. Docs, whole, from the last (`:57`).
2. Issue bodies, last issue first; titles stay (`:67`).
3. The PR body tail, by binary search for the longest fitting prefix (`:80`).
4. Blast callers from the tail, then symbols (`:102`).
5. Files from the tail with their ranges and finding lines (`:116`).

Each present input yields one `inputs` entry with `tokens`, `truncated` and `dropped`. `fits` is `false` when the prompt is still over budget; the server then answers 422 without a model call.

## One request

`generateBrief` calls `completeStructured` once with `maxRetries: 0` and returns `attempts: 1` (`src/brief/generate.ts:25-42`). Provider and schema errors propagate unchanged. HTTP retries inside a provider adapter are outside this function.

## Grounding

`groundBrief` (`src/brief/ground.ts:41-75`):

- Empty summary after trim throws `BriefOutputError`; the summary is cut at 600 chars.
- A focus item stays only when its file is a changed file and its line is inside a new-side range of any hunk (`ground.ts:21-24`, `:45-48`). A file without ranges has no valid lines.
- A risk ref stays when its file is a changed file or a blast-radius file. A risk with no valid ref is dropped (`ground.ts:50-64`).
- An invalid ref range (`line_start` below 1, or `line_end` below `line_start`) drops the range and keeps the file. Risk lines are not checked against hunks (`ground.ts:26-35`).
- Caps apply after validation. `dropped` counts validation and cap drops together (`ground.ts:48`, `:64`, `:67`, `:70-73`).

## Open questions

- None for this package.
