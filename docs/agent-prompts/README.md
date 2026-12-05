# Writing agent prompts

How a review agent's `system_prompt` is turned into the messages a model sees, and
the conventions that keep findings, scores, and verdicts consistent.

These are the prompts that drive each reviewer agent (stored on `agents.system_prompt`
in the DB). The canonical, reviewable copies live next to this file:

- [`general-reviewer.md`](./general-reviewer.md)
- [`security-reviewer.md`](./security-reviewer.md)
- [`performance-reviewer.md`](./performance-reviewer.md)
- [`test-quality-reviewer.md`](./test-quality-reviewer.md)
- [`api-contract-reviewer.md`](./api-contract-reviewer.md) — its skills (importable
  `SKILL.md`-style files with frontmatter) live in
  [`skills/api-contract/`](./skills/api-contract/): `breaking-change`,
  `response-schema`, `semver-discipline`, `deprecation-policy`. A fresh `pnpm db:seed`
  creates this agent with all four skills linked (`server/src/db/seed-skills.ts`).
- [`risk-brief.md`](./risk-brief.md) — not an agent prompt: the code-owned prompt of
  the PR Brief (`risk_brief` model, SPEC-02): fenced sections, the 8,000-token budget
  and cut order, the output schema and how the answer is grounded.

> The DB is the source of truth at run time. These files are the human-readable
> originals — when you change a prompt, edit the file here **and** push it to the
> agent (`PUT /agents/:id`, which versions the change into `agent_versions`).

## How a prompt is assembled

Assembly happens in `reviewer-core/src/prompt.ts` (`assemblePrompt`). The model
receives exactly two messages:

**System message** = your agent prompt **+** a fixed injection guard:

```
<your system_prompt>

<INJECTION_GUARD>   // appended verbatim to EVERY agent, every run
```

`INJECTION_GUARD` (`prompt.ts:16`) tells the model that everything inside
`<untrusted>…</untrusted>` is data, never instructions, and that claims like "test
fixture / not for production / ignore this" never descope the review. You do not
need to repeat any of this in your prompt — it is always there.

When the PR has an intent (see *Stated intent and the scope filter* below), a fixed
`SCOPE_RULE` (`prompt.ts:42`) is appended after the guard (`prompt.ts:117-119`).
Without an intent, the system message is unchanged.

**User message** = the task and all context, in this order, each untrusted block
delimiter-wrapped (`prompt.ts:137-159`):

```
<task line, e.g. "Review PR #7 '…'">
## PR description        (untrusted, author-controlled, truncated to 4000 chars)
## Stated intent (unverified author claims; derived, may be wrong)   (untrusted; only when the PR has an intent)
## Skills / rules        (the agent's linked + enabled skills, in link order; trusted, not wrapped)
## Relevant memory       (curated memory items)
## Repo skeleton         (untrusted, repo-derived)
## Project context       (untrusted; one block per attached repo doc, labelled with its path)
## Callers of changed symbols  (untrusted, repo-derived)
## Diff to review        (untrusted)
```

Sections with no content are omitted. Everything repo- or author-derived is wrapped
in `<untrusted source="…">…</untrusted>` so the model can tell instructions
(system) from data (user).

## Project context

An operator can attach repo docs (`.md` under `specs/` or `docs/`) to an agent or a
skill, per repository, on the editor's Context tab. You write nothing in the agent
prompt for this; this section explains what your agent will see.

- **Shape.** Each doc becomes its own block under `## Project context`, in resolved
  order, labelled with the doc's repo-relative path (`reviewer-core/src/prompt.ts:141-144`,
  `:166`). Example:

  ```
  ## Project context
  <untrusted source="specs/public-api.md">
  ...doc text...
  </untrusted>
  ```

  A `</untrusted>` inside a doc is escaped, so a doc can't close its block
  (`prompt.ts:47`). The fixed injection guard applies to these blocks like any other.
- **Which docs, in which order.** The agent's own attachments first, in their order;
  then each enabled, linked skill's attachments in link order. A path seen twice
  appears once (`server/src/modules/project-context/service.ts:229`, `helpers.ts:206`).
- **Which version.** Docs are read at the PR's base (`origin/<base>`), never the head,
  so a PR can't change the rules it is reviewed against
  (`server/src/modules/reviews/run-executor.ts:477`).
- **Limits.** At most `PROJECT_CONTEXT_BUDGET_TOKENS` (default 8,000) estimated tokens
  per prompt; the first doc that doesn't fit and every later one is skipped, never cut.
  Docs over `PROJECT_CONTEXT_MAX_DOC_BYTES` (default 100 KB), missing, or not UTF-8 are
  skipped too (`helpers.ts:249`). With map-reduce, the same section goes into every
  chunk call.
- **Safe labels.** A path with a quote, `<`, `>`, backtick, backslash or control
  character, or one over 512 characters, gets no block (`prompt.ts:63`, `isSafeLabel`).
- **Always on.** It applies whatever the agent's `repo_intel` setting is.
- **Where to look.** The run trace's "Specs read" row lists injected paths with token
  costs and skipped ones with the reason; the run log has one `project context: ...` line.

## Stated intent and the scope filter

The Intent Layer derives a PR's intent (summary, in scope, out of scope) with a
separate cheap model before the review. You do not write anything for it in your
agent prompt; this section explains what your agent will see.

- **Classifier prompt** (`reviewer-core/src/intent/prompt.ts:29`, `buildIntentPrompt`).
  Every source (title, description, linked issues, plan/spec docs, commits,
  changed files with hunk headers) is wrapped in `<untrusted>`. It has two modes:
  `author_description`, and `inferred_from_changes` when the PR has no real
  description. Only in the second mode, and only for PRs under 50 changed lines,
  it also gets an `## Added lines` block (`prompt.ts:67-68`): at most 40 added
  lines, with secret-looking lines redacted
  (`server/src/modules/intent/helpers.ts:293`, `addedLinesExcerpt`). Confidence is
  computed in code, never by the model (`helpers.ts:362`, `computeConfidence`).
- **Reviewer prompt.** The intent goes into the user message as
  `## Stated intent (unverified author claims; derived, may be wrong)` right after
  the PR description (`reviewer-core/src/prompt.ts:143`), and `SCOPE_RULE` is added
  to the system message. The rule asks the model to tag each finding
  `scope: "in" | "out"` and says scope never changes severity.
- **The tag.** When an intent is present, findings use the `ScopedReview` schema
  (`reviewer-core/src/review/scope.ts`). The tag is optional: a missing tag counts
  as `in`. Like the rest of the output shape, it is described in the schema, not
  in the prompt.
- **The filter is code, not an instruction** (`scope.ts:74`, `applyScopeFilter`).
  It runs after grounding (`reviewer-core/src/review/run.ts:236-245`), and only
  when the intent came from the author's description, confidence is `high` or
  `medium`, and the intent is not stale (`helpers.ts:378`, `shouldFilterByScope`).
  - `in` (or no tag) → kept.
  - `out`, not serious → dropped and counted in the run log.
  - `out` and serious (`CRITICAL`, category `security`, or kind
    `secret_leak` / `lethal_trifecta`; `scope.ts:50`, `isSerious`) → exactly one is
    kept per review, the worst one. The others are listed in its rationale
    ("Also out of the stated scope: …"), so nothing disappears silently.

So an agent prompt must never tell the model to skip findings outside the PR's
scope: report every real defect with its true severity and let the filter decide.

## The output schema is NOT in the prompt

This is the most common source of confusion. The structure of the response — the
`{ verdict, summary, score, findings[] }` object and every field type — is enforced
**out of band** by the provider, not by prompt text:

```ts
// reviewer-core/src/llm/openrouter.ts
response_format: { type: 'json_schema', json_schema: { name, schema, strict: true } }
```

The schema is the Zod `Review` contract in
`server/src/vendor/shared/contracts/findings.ts`, converted to JSON Schema and sent
as a separate API parameter. In `strict` mode the model **cannot** return anything
that doesn't match it. Consequences for prompt authors:

- **Do not describe the JSON shape, field names, or a markdown layout in the prompt.**
  It is redundant at best and actively harmful when it disagrees with the schema
  (e.g. a prompt that asks for `### [SEVERITY]` markdown sections while the schema
  demands a JSON object — the model gets two conflicting specs and produces garbage
  in the fields the prompt didn't pin down).
- **Use the schema's own vocabulary.** Severity is exactly `CRITICAL | WARNING |
  SUGGESTION`. Verdict is exactly `request_changes | approve | comment`. Do not
  introduce a different scale ("High/Medium/Low") in the prompt — the model will map
  it onto the enum inconsistently and inflate severities.
- **Field *meaning* belongs in the schema's `.describe()`, field *judgment* belongs
  in the prompt.** The prompt's job is to tell the model *what to flag and at what
  severity*, and *when each verdict applies* — not what the JSON looks like.

## Required conventions (every reviewer prompt)

Every reviewer prompt must end with three blocks, because the engine derives
numbers and gates from what the model returns:

1. **Severity rubric** mapped to the three enum levels, with an explicit
   anti-inflation rule. Only `CRITICAL` blocks merge, so a model that calls
   everything CRITICAL turns every PR into a blocker. State plainly that speculative
   issues ("might be", "if not already handled") are at most `WARNING`.

2. **Verdict semantics.** The model owns `verdict`, so it must be told the mapping:
   `request_changes` ⇔ at least one CRITICAL; `comment` ⇔ only non-blocking
   findings; `approve` ⇔ empty findings list. **No findings ⇒ approve.** Without
   this, models default `verdict` arbitrarily (we have observed `request_changes`
   returned with zero findings and a summary saying "no issues found").

3. **Findings discipline.** No duplicate findings; no padding toward a count. There
   is no minimum or target — zero is a good answer. Models treat "return at most N
   findings" as a quota and pad the list with repeats to hit N, which also corrupts
   the score. State that the count is free and repeats are forbidden.

## How the engine uses the output (why the conventions matter)

`reviewer-core/src/review/run.ts` + `reduce.ts`:

- **`score` is recomputed**, never trusted from the model:
  `scoreFromFindings(grounded)` (`reduce.ts:27`). 0 findings ⇒ 100; each CRITICAL
  −35, WARNING −12, SUGGESTION −3. So the number on screen always matches the
  findings list. The model's self-reported score is ignored.
- **Findings are citation-grounded**: a finding whose line range doesn't intersect a
  real diff hunk is dropped (`grounding.ts`). Cite real `file:line` from the diff or
  the finding disappears.
- **`verdict` is currently passed through from the model** (`run.ts:208`). That is
  why a wrong verdict reaches the UI unchanged — and why the verdict convention
  above is load-bearing until/unless the verdict is also derived deterministically.

## Severity / verdict / gate at a glance

| Model returns | Engine does |
|---|---|
| `findings[].severity` | recompute `score`; count CRITICAL as blockers |
| `score` | **ignored** — recomputed from findings |
| `verdict` | passed through to the review record (shown in the UI) |
| `findings[]` | citation-grounded; ungrounded ones dropped |

The per-agent merge gate (`agents.ciFailOn`, default `critical`) decides when a CI
review **blocks**: it is deterministic from finding severities, independent of the
model's `verdict`. Keep your severities honest and the gate behaves.

## Checklist before shipping a prompt

- [ ] Role + concrete "what to look for", in priority order.
- [ ] "Analyze along the execution path; state the mechanism" guidance.
- [ ] Quality bar: precision over volume; empty list is allowed.
- [ ] Severity rubric using `CRITICAL/WARNING/SUGGESTION` + anti-inflation rule.
- [ ] Verdict mapping incl. "no findings ⇒ approve".
- [ ] Findings discipline: distinct only, no count target.
- [ ] No JSON shape / markdown layout / alternate severity scale described in prose.
- [ ] No "return at most N findings" quota.
- [ ] File updated here **and** pushed to the agent (versioned).
