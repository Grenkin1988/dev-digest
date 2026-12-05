# Risk brief prompt (PR Brief)

The PR Brief on the Overview tab (SPEC-02) is written by one structured call to the
model chosen in Settings → **Risk Brief** (`risk_brief`). Unlike the reviewer agents,
this prompt is **not** stored in the DB and not editable per agent: it is code in
`reviewer-core/src/brief/`. This file explains what the model sees and what happens to
its answer.

## What the model never sees

- **No diff hunk bodies.** From each patch it gets only the new-side line ranges
  (`+c,d`), never added/removed lines and never the `@@ … @@ funcName` context text
  (`reviewer-core/src/brief/prompt.ts:5-9`, `BriefFileInput.ranges` in `types.ts`).
- **No finding text.** Existing review findings arrive as line numbers only
  (`finding lines: 12, 40`).
- **No tools.** It answers from the facts below and nothing else.

## Messages

Built by `buildBriefPrompt` (`reviewer-core/src/brief/prompt.ts:133`).

**System message** = the brief rules + `LANGUAGE_RULE` + the shared `INJECTION_GUARD`
(`reviewer-core/src/prompt.ts:16`). The rules (`prompt.ts:12-19`, `ROLE`) state the
caps (summary ≤ 600 chars, ≤ 8 risks, ≤ 10 focus items), that risks cite changed or
blast-radius files, that focus lines must fall inside the listed new-side ranges, and
"do not invent files, lines or facts".

**User message** = the sections below, in this order, each fenced with
`wrapUntrusted(<label>, …)` (`renderBriefSections`, `prompt.ts:57`). Empty sections are
left out.

| Section | Label | Source (server side) |
|---|---|---|
| `## Title` | `pr-title` | PR title |
| `## Description` | `pr-description` | PR body |
| `## Linked issue #N` | `issue-#N` (or `issue-<i>`) | up to 3 same-repo issues re-fetched from the PR body |
| `## Document` | `doc:<path>` (or `doc-<i>`) | docs attached via Project Context to enabled agents and their skills, read at the base ref |
| `## Changed files` | `changed-files` | one line per file: `path [role] +a/-d \| new-side ranges: +c,d … \| finding lines: …` |
| `## Stated intent (derived, may be wrong)` | `intent` | stored intent; a stale one says `derived at <sha>, stale` |
| `## Blast radius` | `blast-radius` | blast summary, changed symbols, callers `file:line (of symbol)` |

A label that fails `isSafeLabel` (`reviewer-core/src/prompt.ts:63`) falls back to the
index form, so a hostile path or issue ref can't break the fence.

## Budget and cut order

The whole prompt (system + user) must fit **8,000 estimated tokens**, counted as
`ceil(chars / 4)` (the same unit as Project Context). `fitBriefPrompt`
(`reviewer-core/src/brief/fit.ts:25`) cuts in this fixed order until it fits:

1. attached docs, whole, from the last one (`fit.ts:57`);
2. issue bodies, last issue first; the title stays (`fit.ts:67`);
3. the PR body tail, keeping the longest prefix that fits (`fit.ts:80`);
4. blast callers, then symbols, from the tail; the section goes when empty (`fit.ts:102`);
5. changed files from the tail, each with its ranges and finding lines (`fit.ts:116`).

Every input is recorded in the brief's `inputs[]` with its token size and whether it
was truncated or dropped (never its content). If the prompt still does not fit after
step 5, the server answers 422 and makes no model call (plan decision SI2).

## Output schema

`BriefModelOutput` (`reviewer-core/src/brief/types.ts:9`) is sent out of band as a
strict JSON schema, so the prompt does not describe the JSON shape:
`{ summary, risks[{ kind, title, explanation, severity: high|medium|low, refs[{ file,
line_start|null, line_end|null }] }], review_focus[{ file, line, reason }] }`. It has
no `.max()`/`.min()` (strict-mode support varies by provider); caps are applied in
code.

## One call

`generateBrief` (`reviewer-core/src/brief/generate.ts:25`) makes exactly one
`completeStructured` call with `maxRetries: 0` and a `maxTokens` cap. A schema failure
is an error, not a re-prompt. Transport-level retries inside the provider adapter
(429/5xx/network) return no completion and are not counted as extra calls (plan
decision Q1).

## After the answer: grounding

`groundBrief` (`reviewer-core/src/brief/ground.ts:41`) keeps only what the facts back up:

- **Review focus:** kept only when `line` falls inside a new-side range of a file
  changed in this PR (all hunks, not only those shown to the model).
- **Risks:** each ref is kept when its file is a changed file or a file in the full
  blast-radius answer; a risk with no ref left is dropped. An invalid range
  (`line_start` null or < 1, `line_end < line_start`) keeps the file and drops the
  range (`normalizeRef`, `ground.ts:24`).
- **Caps:** first 8 risks and 10 focus items; summary trimmed and cut to 600 chars.
  An empty summary throws `BriefOutputError` → 502, nothing stored.
- **Counting:** `dropped.risks` / `dropped.review_focus` count validation and cap
  drops together.

The grounded brief is stored in `pr_brief.json` with the head SHA, model, tokens and
cost; it is shown as stale once the PR head moves.
