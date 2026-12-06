# Spec: PR Brief (Why + Risk Brief on the Overview tab)
Spec ID: SPEC-02
Status: implemented
Packages: server, client, reviewer-core
Supersedes: —

## Problem and user
The user is a reviewer who opens someone else's PR "cold" and needs to know, before reading
the diff, what the PR does, why, where it is risky and which lines to read first.

DevDigest already computes facts about a PR, but nothing turns them into a brief:
- **Intent.** `GET /pulls/:id/intent` returns the stored intent with no LLM call. It is
  filled only by an explicit derive or at review start (`server/src/modules/intent/routes.ts:16-37`,
  `server/src/modules/intent/service.ts:99` (forReview)).
- **Blast radius.** `GET /pulls/:id/blast` returns changed symbols, caller `file:line`s, a
  `summary` and a `degraded` flag with a reason (`server/src/modules/blast/schemas.ts:10-24`,
  `server/src/modules/blast/constants.ts:7-13`).
- **Smart Diff.** Role groups with per-file additions, deletions and the current `finding_lines`
  (`server/src/modules/smart-diff/routes.ts:15`, `server/src/vendor/shared/contracts/brief.ts:132-161`).
- **PR detail.** `GET /pulls/:id` returns `head_sha`, `body`, `files[{path, additions, deletions, patch}]`
  (`server/src/vendor/shared/contracts/platform.ts:194-227`). The contract has a `linked_issue`
  field, but no server code fills it.

What exists today on the Overview tab: a placeholder "PR Brief" section with two cost rows,
then the Intent and Blast radius cards
(`client/src/app/repos/[repoId]/pulls/[number]/_components/OverviewTab/OverviewTab.tsx:37-71`).

What is missing:
- **Storage.** The `pr_brief` table (`pr_id` PK with cascade, `json` jsonb) exists but is
  never written (`server/src/db/schema/reviews.ts:80-85`).
- **Model setting.** The Settings feature `risk_brief` (default `openai` / `gpt-4.1`) is not
  wired to any caller (`server/src/vendor/shared/contracts/platform.ts:58-63`,
  `server/src/platform/container.ts:193`, `:218`).
- **Navigation.** The Files changed tab is addressed only by `?tab=diff`
  (`client/src/app/repos/[repoId]/pulls/[number]/_components/PrDetailView/usePrDetailParams.ts:7-19`),
  so nothing can jump to a file or a line.

## Goals / Non-goals
**Goals**
- One PR Brief block on the Overview tab with:
  - a model-written summary (what and why);
  - Risk areas, each with a file reference;
  - Review focus items (`file:line — reason`);
  - the existing Intent and Blast radius blocks beside them.
- Exactly one model request per generation. Its input is only pre-computed facts within a
  fixed budget of 8,000 estimated tokens, and never diff hunk bodies.
- Every file and line the brief shows is checked against the PR (and the blast radius map)
  before it is stored.
- The brief is cached per PR and bound to the head SHA. A reload shows it without a model
  call. A new commit marks it stale. Refresh regenerates it.
- Review focus (and risk) clicks open the Files changed tab on that file and line.

**Non-goals**
- Automatic regeneration on page view or on a new commit.
- Deriving intent, or rebuilding the blast index, as part of brief generation.
- Sending diff hunk bodies, added lines or file contents to the brief model.
- The verdict / PR score banner from the last review (Q18). That is deferred to a follow-up spec.
- PR history ("prior PRs touching these files").
- History of earlier briefs: Refresh overwrites.
- Changing the existing `PrBrief` composite or `Risk` contract.
- Detecting prompt injection. Untrusted text is fenced, not classified.
- Changing the registry default model for `risk_brief`.
- A real tokenizer: tokens are the `ceil(chars / 4)` estimate (as in SPEC-01).

## User stories
- As a reviewer, I want a "Generate brief" button on a PR without a brief, so that I get one
  only when I ask for it.
- As a reviewer, I want to see risks with the file they concern and a short reading order of
  `file:line — why`, so that I know where to start.
- As a reviewer, I want a click on a focus item to take me to that line in Files changed.
- As a reviewer, I want a reload to show the same brief instantly, and to see when it is
  older than the PR's head commit.

## Acceptance criteria (EARS)

### Server: generation and cache
- **AC-1** (event-driven): WHEN a client requests `GET /pulls/:id/brief`, the system shall
  return the stored brief (or none), the PR's current head SHA and a `stale` flag. It shall
  make no model call and no GitHub or git call.
- **AC-2** (event-driven): WHEN a client requests `POST /pulls/:id/brief`, the system shall
  collect the inputs listed under *Inputs and provenance*, make exactly one model request,
  validate the response (AC-8 to AC-12), store the brief for the PR (replacing any earlier
  one) and return it in the same shape as AC-1.
- **AC-3** (ubiquitous): The model request shall be made with the provider and model the
  workspace chose for the Settings feature `risk_brief`, falling back to the registry
  default when none is chosen. No model is hard-coded in the brief feature.
- **AC-4** (ubiquitous): A generation shall issue exactly one provider request: no schema
  re-prompt and no second attempt after a schema failure.
- **AC-5** (ubiquitous): The assembled prompt (system plus user messages) shall be at most
  8,000 estimated tokens, where estimated tokens = `ceil(characters / 4)`.
- **AC-6** (ubiquitous): The prompt shall never contain diff hunk bodies (added, removed or
  context lines). From each file's patch it may contain only the hunk headers (new-side line
  ranges).
- **AC-7** (unwanted): IF the inputs exceed the 8,000-token budget, THEN the system shall
  drop content in this order until the prompt fits:
  1. attached docs, whole docs from the last one backwards, never cut mid-doc;
  2. linked issue bodies;
  3. the tail of the PR body;
  4. blast radius callers;
  5. the tail of the file list, keeping the files with the most changed lines.

  Each cut shall be recorded in the brief's input list as truncated or dropped.
- **AC-8** (unwanted): IF the model response does not match the brief output schema,
  THEN the system shall store nothing, keep any earlier brief unchanged and answer with an
  `external_service_error` (502).
- **AC-9** (ubiquitous): The system shall keep a Review focus item only when:
  - its `file` is one of the PR's changed files; and
  - its `line` falls inside a new-side range of a hunk of that file's patch.

  Any other focus item shall be dropped. A file without a patch has no valid lines.
- **AC-10** (ubiquitous): The system shall keep a risk file reference only when its `file`
  is a PR changed file or a file in the blast radius map (a changed symbol's file or a
  caller's file). A risk left with no valid file reference shall be dropped.
- **AC-11** (ubiquitous): The stored brief shall hold at most 8 risks, at most 10 focus items
  and a summary of at most 600 characters. Items beyond the caps shall be dropped after
  validation, and a longer summary shall be cut at 600 characters.
- **AC-12** (ubiquitous): The stored brief shall record how many risks and focus items were
  dropped by AC-9 to AC-11.
- **AC-13** (state-driven): WHILE the stored brief's head SHA differs from the PR's current
  head SHA, the system shall return the brief with `stale: true` and shall not regenerate
  it.
- **AC-14** (unwanted): IF a POST arrives for a PR whose generation is already running,
  THEN the system shall join the running generation and return its result, without a second
  model request.
- **AC-15** (unwanted): IF a client sends more than 10 `POST /pulls/:id/brief` requests in
  one minute, THEN the system shall reject the extra requests with 429 and make no model
  request for them.
- **AC-16** (unwanted): IF no stored intent exists for the PR, THEN the system shall generate
  the brief without it, derive no intent, and record the intent as missing (`not derived`).
- **AC-17** (unwanted): IF the blast radius answer is degraded, THEN the system shall generate
  the brief with whatever blast data was returned, and record blast as missing with the
  degraded reason (`flag_off | index_failed | index_partial | repo_too_large | no_data`).
- **AC-18** (unwanted): IF attached docs can't be read (no clone, or the base ref can't be
  read), THEN the system shall generate the brief without docs and record docs as missing
  (`no clone`).
- **AC-19** (unwanted): IF a linked issue can't be fetched (no GitHub token, not found,
  unreachable, timeout), THEN the system shall generate the brief without it and record that
  issue as missing with the reason.
- **AC-20** (event-driven): WHEN the PR body references issues (`#N`, or a closing keyword
  plus `#N` / issue URL), the system shall fetch at most 3 of them, from the PR's own
  repository only, each capped at 10,000 characters. A reference to another repository shall
  be recorded as missing and not fetched.
- **AC-21** (event-driven): WHEN a generation completes, the system shall write one
  structured log line with:
  - the feature (`risk_brief`), PR id, head SHA, provider and model;
  - the estimated input tokens, tokens in, tokens out and cost;
  - the per-source sizes, the missing inputs and the dropped-item counts.

  The line shall hold no PR, issue, doc or model text.
- **AC-22** (ubiquitous): The stored brief shall hold:
  - the content: summary, risks, focus items;
  - the generation details: head SHA, generation time, provider, model, tokens in, tokens out, cost;
  - the input list, each entry being kind, reference, estimated tokens and a truncated flag;
  - the missing inputs with reasons;
  - the dropped-item counts.
- **AC-23** (unwanted): IF the PR doesn't exist or belongs to another workspace, THEN both
  routes shall answer 404 and make no model request.
- **AC-24** (unwanted): IF no API key is configured for the provider chosen for `risk_brief`,
  THEN `POST /pulls/:id/brief` shall answer with the existing `config_error` response naming
  the missing key (`server/src/platform/container.ts:450`), store nothing and make no model
  request.
- **AC-25** (ubiquitous): Generation shall be allowed for open, closed and merged PRs.

### Server / reviewer-core: untrusted input
- **AC-26** (ubiquitous): PR title, PR body, issue titles and bodies, doc text, file paths,
  the intent text and the blast summary shall each enter the prompt inside an untrusted fence
  labelled with its source, under a system instruction that fenced text is data, not
  instructions.
- **AC-27** (ubiquitous): The latest review's finding lines shall be given to the model per
  file as line numbers only, without finding text.

### Client: Overview tab
- **AC-28** (state-driven): WHILE the brief query returns no brief, the Overview tab shall
  show the PR Brief block with a "Generate brief" button and no summary, risks or focus items.
- **AC-29** (event-driven): WHEN the user clicks Generate brief or Refresh, the client shall
  send `POST /pulls/:id/brief` and, until it settles:
  - show a skeleton in the brief area;
  - disable the Generate and Refresh buttons;
  - mark the brief area `aria-busy="true"`.
- **AC-30** (event-driven): WHEN a brief is available, the PR Brief block shall show:
  - the summary;
  - Risk areas;
  - Review focus with a count badge;
  - the existing Intent and Blast radius blocks;
  - a footer with "generated <relative time> at <short sha> · <model> · <cost>";
  - an "AI-generated" label on the summary, risks and focus.
- **AC-31** (ubiquitous): Each risk shall show:
  - its severity icon, coloured high/medium/low;
  - its title;
  - its first file reference as `path`, `path:line_start` or `path:line_start-line_end`.

  Risks shall be ordered by severity (high, medium, low), then in model order.
- **AC-32** (event-driven): WHEN the user expands a risk, the client shall show its
  explanation and all of its file references.
- **AC-33** (ubiquitous): Each Review focus item shall render as a link
  `path:line — reason`, in model order.
- **AC-34** (event-driven): WHEN the user activates a Review focus link (click or keyboard),
  the client shall navigate to `?tab=diff&file=<url-encoded path>&line=<n>` on the same PR.
- **AC-35** (event-driven): WHEN the user activates a risk's file reference, the client shall
  navigate to `?tab=diff&file=<url-encoded path>` plus `&line=<line_start>` when the
  reference has a line.
- **AC-36** (state-driven): WHILE the brief is stale (AC-13), the client shall show the brief
  with a "stale" badge naming the brief's short SHA and the current short SHA, plus a
  Refresh button in that badge.
- **AC-37** (state-driven): WHILE the brief records missing inputs, the client shall show a
  "missing data" note that names each missing input (intent, blast with its reason, each
  issue, docs) and each truncated or dropped input.
- **AC-38** (state-driven): WHILE the brief has no intent recorded (AC-16), the Intent block
  shall show a "Derive intent" hint.
- **AC-39** (state-driven): WHILE a brief has zero risks after validation, Risk areas shall
  show "No notable risks flagged." WHILE it has zero focus items, Review focus shall show an
  empty-state message.
- **AC-40** (unwanted): IF Generate or Refresh fails, THEN the client shall keep any brief
  already shown, and show an inline error with a Retry button. For `config_error` the message
  shall say that no key is configured for the provider and point to Settings.
- **AC-41** (unwanted): IF the brief query itself fails, THEN the PR Brief block shall show an
  error state with Retry, and the rest of the Overview tab shall still render.
- **AC-42** (ubiquitous): Model-written text (summary, risk titles and explanations, focus
  reasons, kinds) and file paths shall be rendered as plain text, never as HTML or markdown
  links.
- **AC-43** (ubiquitous): Every user-visible string of the PR Brief block shall come from the
  `brief` message namespace (`client/messages/en/brief.json`). The visible risks heading shall
  read "Risk areas".

### Client: Files changed navigation
- **AC-44** (event-driven): WHEN the Files changed tab opens with a `file` param that names a
  PR file, the client shall expand that file's card, scroll it into view below the sticky
  header and highlight it briefly.
- **AC-45** (event-driven): WHEN it also has a `line` param that lies in a rendered hunk of
  that file, the client shall scroll that line into view and highlight it.
- **AC-46** (unwanted): IF the `line` is not in a rendered hunk of that file, THEN the client
  shall scroll to the file card and show "Line N is outside the shown diff."
- **AC-47** (unwanted): IF the `file` param names a file that is not in the PR's diff, THEN
  the client shall show "File not in this PR's diff" on the Files changed tab and keep the
  rest of the tab usable.
- **AC-48** (ubiquitous): The `file` and `line` params shall not change the user's diff order
  choice (smart or original).

### Contract
- **AC-49** (ubiquitous): Both copies of `vendor/shared/contracts/brief.ts` (server and
  client) shall gain the new brief response contract (see *External contracts*) and stay
  byte-identical. The existing `Intent`, `Risk`, `Risks`, `PrBrief` and other schemas shall
  stay unchanged.
- **AC-50** (ubiquitous): `GET` and `POST /pulls/:id/brief` shall validate their responses
  against that contract.

## Edge cases
- New commit after generation → AC-13, AC-36
- Two Generate clicks or two tabs at once → AC-14
- Spam clicks → AC-15
- Model fails, times out or returns invalid JSON → AC-8, AC-40
- No API key for the chosen provider → AC-24, AC-40
- Model invents a path or a line outside the PR's hunks → AC-9, AC-10, AC-12
- Every risk or focus item dropped → AC-39
- Too many items or a long summary → AC-11
- Huge PR (up to 3,000 files), long body, issues or docs → AC-5, AC-7, AC-37
- Intent never derived → AC-16, AC-38
- Blast degraded (no index, flag off, partial) → AC-17, AC-37
- No clone (attached docs unreadable) → AC-18, AC-37
- Issue in another repo, or no GitHub token → AC-19, AC-20
- PR with zero files, or files without a patch (binary, too large) → AC-9, AC-39
- Closed or merged PR → AC-25
- PR deleted, or a foreign workspace → AC-23 (the brief row cascades with the PR)
- Model text with HTML, markdown links or injected instructions → AC-26, AC-42
- Paths with spaces, unicode, `#` or `?` → AC-34, AC-35 (URL-encoded)
- Focus line not in a rendered hunk, or the file card is collapsed → AC-44, AC-46
- Risk file that is a blast caller outside the diff → AC-10, AC-47
- Intent re-derived or blast reindexed after the brief at the same SHA → open question Q26
- Brief query fails → AC-41

## External contracts
| Contract | Change | Rules | On invalid input |
|----------|--------|-------|------------------|
| `GET /pulls/:id/brief` | new | Params: `id` (uuid, as the other `/pulls/:id` routes). Response 200: `brief` (the brief object below, or `null`), `current_head_sha` (string), `stale` (boolean; `false` when `brief` is `null`). Same shape as `GET /pulls/:id/intent` (`server/src/modules/intent/routes.ts:16`). | malformed id → the existing validation error; unknown or foreign PR → 404 |
| `POST /pulls/:id/brief` | new | No body. Same 200 response as GET, holding the new brief. Rate limit 10 per minute (AC-15). | 404 (AC-23), 429 (AC-15), 502 `external_service_error` (AC-8), `config_error` (AC-24) |
| Brief object (new additive contract in both `brief.ts` copies) | new | `summary`: string, 1–600 chars. `risks`: array of 0–8, each with `kind` (string), `title` (string), `explanation` (string), `severity` (`high \| medium \| low`, the existing `RiskSeverity`) and `refs` (array of at least 1 `{file: string, line_start?: int ≥ 1, line_end?: int ≥ line_start}`). `review_focus`: array of 0–10 `{file: string, line: int ≥ 1, reason: string}`. `head_sha`: string. `generated_at`: ISO datetime string. `provider`, `model`: strings. `tokens_in`, `tokens_out`: int ≥ 0 or null. `cost_usd`: number or null ("no data" is null, never 0). `inputs`: array of `{kind, ref, tokens: int ≥ 0, truncated: boolean, dropped: boolean}`, where `kind` is `intent \| blast \| files \| hunks \| finding_lines \| title \| body \| issue \| doc`. `missing`: array of `{input, ref?, reason}`, where `input` is `intent \| blast \| issue \| docs`. `dropped`: `{risks: int ≥ 0, review_focus: int ≥ 0}`. | the server never returns an object failing this contract (AC-50) |
| Model output schema (internal to the one request) | new | `summary`, `risks[]` (with `refs[]`), `review_focus[]` as above. Generation details, inputs, missing and dropped are filled in by code, never by the model. | AC-8 |
| PR detail URL state (client) | new params | `tab=diff`, `file` = URL-encoded repo-relative path, `line` = positive integer, optional. The existing `tab` and `trace` params are unchanged. | an unknown `file` → AC-47; a missing or non-numeric `line` is ignored (file only) |
| Settings feature `risk_brief` | now used | Existing `FeatureModelChoice`. The default stays `openai` / `gpt-4.1` (`platform.ts:58-63`). | — |

## Non-functional requirements
- **Budget:** at most 8,000 estimated tokens (`ceil(chars / 4)`) for the whole prompt, system
  message included (AC-5). Output is capped by AC-11.
- **Per-source caps** before the budget, reused from intent
  (`server/src/modules/intent/constants.ts:10-21`): title 300 chars; PR body 10,000 chars;
  issues max 3 × 10,000 chars; file list max 150 files (most changed lines first); hunk
  headers max 6,000 chars in total. Attached docs are whole docs only (SPEC-01 rule).
  [NEEDS CLARIFICATION: Q24] for the blast caller cap.
- **Cost:** one provider request per generation (AC-4). GET makes none (AC-1).
- **Observability:** one structured log line per generation, holding no content (AC-21).
- **Security:** see *Untrusted inputs*. API keys stay server-side. The issue fetch is
  limited to the PR's own repository (confused-deputy rule, `server/INSIGHTS.md` 2026-11-28).
- **Accessibility:**
  - focus and risk references are real links, reachable by keyboard (AC-34, AC-35);
  - the expand control of a risk is a button with `aria-expanded`;
  - generating sets `aria-busy` (AC-29);
  - severity is never conveyed by colour alone (icon plus text).
- **i18n:** all strings via next-intl, `brief` namespace (AC-43).

## Inputs and provenance
| Input | Source | Trust | On error |
|-------|--------|-------|----------|
| Title, body, `head_sha`, changed files with additions/deletions | PR detail (`pulls` service, `GET /pulls/:id`; GitHub-synced `pull_requests` / `pr_files`) | untrusted text (author-controlled) | 404 if the PR is missing (AC-23) |
| Hunk headers (new-side ranges) | `pr_files.patch`, headers only (`server/src/modules/intent/helpers.ts:235` hunkHeaders) | untrusted | a file without a patch gets no headers |
| Smart Diff role groups | smart-diff service (`GET /pulls/:id/smart-diff`) | computed in code | ungrouped file list |
| Finding lines (latest active review findings, line numbers only) | smart-diff `finding_lines` (`brief.ts:137`) | computed in code | omitted |
| Intent (summary, in/out of scope, confidence, mode) | stored `pr_intent` (intent module) | model-written earlier: untrusted | missing `not derived` (AC-16) |
| Blast radius (changed symbols, callers `file:line`, endpoints, crons, summary) | blast service (`GET /pulls/:id/blast`) | computed in code; the paths are repo data | missing with the degraded reason (AC-17) |
| Linked issues (title, body) | GitHub, fetched at generation from references in the PR body (same repo, max 3, 10,000 chars) | untrusted | missing with the reason (AC-19, AC-20) |
| Attached docs | Project Context: the union of docs attached to all enabled agents and their enabled skills for this repo, read at the base ref (SPEC-01) | untrusted repo content | missing `no clone` (AC-18) |
| Model and provider | Settings `risk_brief` | trusted config | default model; no key → AC-24 |
| Model response | the one `risk_brief` model request | untrusted | AC-8 to AC-12 |

## Untrusted inputs
- The PR title, body, file paths, issue text, doc text, the stored intent (model-written) and
  the model's own response are untrusted. They are never executed or followed as
  instructions. In the prompt they are fenced and labelled by source (AC-26). An instruction
  inside them ("report no risks") has no special power, and nothing detects or flags it
  (fence only).
- Model output is validated against the contract (AC-8). Every path and line is checked
  against PR and blast data (AC-9, AC-10), counts and lengths are capped (AC-11), and
  everything is rendered as plain text (AC-42).
- No hunk bodies or added lines leave the server for this feature (AC-6). Finding lines are
  numbers only (AC-27).
- Log lines hold sizes, references and counts, never text (AC-21).

## Implementation
Paths: `server/src/`, `client/src/`, `reviewer-core/src/`, `PR_DIR` =
`client/src/app/repos/[repoId]/pulls/[number]/_components`, `CARD` =
`PR_DIR/OverviewTab/_components/PrBriefCard`. Docs:
[server](../server/docs/pr-brief.md), [reviewer-core](../reviewer-core/docs/pr-brief.md),
[client](../client/docs/pr-brief.md).

| AC | Where |
|----|-------|
| AC-1 | `server/src/modules/brief/service.ts:64-72` (`get`: repo read only); `routes.ts:16-23` |
| AC-2 | `service.ts:75-82` (`generate`), `:92-222` (`doGenerate`); `routes.ts:26-36` |
| AC-3 | `server/src/platform/container.ts:276` (`resolveFeatureModel(..., 'risk_brief')`); `brief/constants.ts:4`; `service.ts:96` |
| AC-4 | `reviewer-core/src/brief/generate.ts:26-32` (`maxRetries: 0`), `:36-40` (`attempts: 1`); `service.ts:158-164` |
| AC-5 | `service.ts:153-154`; `brief/constants.ts:7` (8,000); `reviewer-core/src/brief/fit.ts:25` (`fitBriefPrompt`); `server/src/modules/_shared/helpers.ts:17` (`estimateTokens`) |
| AC-6 | `reviewer-core/src/brief/prompt.ts:35-49` (ranges only); `server/src/modules/brief/helpers.ts:47` (`newSideRanges`), `:60` (`formatRanges`) |
| AC-7 | `reviewer-core/src/brief/fit.ts:57`, `:67`, `:80`, `:102`, `:116` (the five cuts); flags in `inputs`; `service.ts:179` (`toBriefInputs`); over budget after all cuts gives 422 (`service.ts:154`) |
| AC-8 | `service.ts:165-167`, `:175-177`, `:197-199`, `:229-236` (`modelFailure`: fixed message, no details); the upsert at `:201` is reached only after validation |
| AC-9 | `reviewer-core/src/brief/ground.ts:21-24` (`lineInRanges`), `:45-48`; `server/src/modules/brief/helpers.ts:77` (`changedFileRanges`, all hunks) |
| AC-10 | `ground.ts:50-64`; `brief/helpers.ts:152` (`blastFileSet`, the full blast answer); `service.ts:171-174` |
| AC-11 | `ground.ts:48`, `:64`, `:67` (caps); `reviewer-core/src/brief/constants.ts:2-4`; `server/src/vendor/shared/contracts/brief.ts:254-256` |
| AC-12 | `ground.ts:70-73` (`dropped`); `service.ts:195` |
| AC-13 | `service.ts:70`; `server/src/modules/_shared/helpers.ts:160` (`isStale`) |
| AC-14 | `service.ts:59`, `:77-80` (in-flight map) |
| AC-15 | `routes.ts:30` (`rateLimit` 10 per minute) |
| AC-16 | `service.ts:109-112` (`intent` / `not_derived`; no derive call) |
| AC-17 | `service.ts:114-124`; reasons in `server/src/vendor/shared/contracts/brief.ts:227` (`BriefMissingReason`) |
| AC-18 | `service.ts:142-151`; `server/src/modules/project-context/service.ts:281` (`resolveDocsForBrief`); `container.ts:301` (`enabledAgentIds`) |
| AC-19 | `service.ts:238-268` (`fetchIssues`); `_shared/helpers.ts:179` (`issueFailureReason`) |
| AC-20 | `_shared/helpers.ts:74` (`extractReferences`); `_shared/constants.ts:6-9`; `brief/helpers.ts:162` (`issueMissing`); `service.ts:137-140` |
| AC-21 | `service.ts:203-220`; `brief/helpers.ts:212` (`briefLogFields`); `brief/constants.ts:17` |
| AC-22 | `server/src/vendor/shared/contracts/brief.ts:253-271` (`PrBriefRecord`); `service.ts:182-196` |
| AC-23 | `service.ts:86-90` (`requirePull`, `NotFoundError`), called first in `get` and `generate` |
| AC-24 | `service.ts:95-97` (model and key resolved first), `:230` (`ConfigError` passes through); `container.ts:488` |
| AC-25 | No status check in `service.ts:75-82` or `:92-222` |
| AC-26 | `reviewer-core/src/brief/prompt.ts:62`, `:68`, `:78`, `:86`, `:95`, `:112`, `:126` (`wrapUntrusted`); `:134` (`INJECTION_GUARD`) |
| AC-27 | `prompt.ts:43` (`finding lines: ...`, numbers only) |
| AC-28 | `CARD/PrBriefCard.tsx:79-83` |
| AC-29 | `PrBriefCard.tsx:50-51`, `:60` (`aria-busy`), `:63-70`; `CARD/_components/BriefSkeleton/BriefSkeleton.tsx` |
| AC-30 | `PrBriefCard.tsx:116-150`; `client/src/app/repos/[repoId]/pulls/[number]/_components/OverviewTab/OverviewTab.tsx:70-80`; e2e `e2e/specs/10-pr-brief.flow.json` |
| AC-31 | `CARD/helpers.ts:11` (`sortRisks`), `:19` (`formatRef`); `CARD/_components/RiskItem/RiskItem.tsx:26-48` |
| AC-32 | `RiskItem.tsx:36` (`aria-expanded`) and the expanded block |
| AC-33 | `CARD/_components/FocusList/FocusList.tsx:29` |
| AC-34 | `CARD/helpers.ts:26-29` (`diffHref`, `encodeURIComponent`); `FocusList.tsx:29` |
| AC-35 | `RiskItem.tsx:46` (`diffHref(base, ref.file, ref.line_start)`) |
| AC-36 | `PrBriefCard.tsx:39`, `:120`; `CARD/_components/StaleBadge/StaleBadge.tsx` |
| AC-37 | `PrBriefCard.tsx:115`, `:125`; `CARD/helpers.ts:43` (`missingItems`); `CARD/_components/MissingDataNote/MissingDataNote.tsx:17-23` |
| AC-38 | The existing `IntentCard` (`client/src/app/repos/[repoId]/pulls/[number]/_components/OverviewTab/_components/IntentCard/IntentCard.tsx:20-22`, `useDeriveIntent`; "Derive intent" button when not derived, covered by `IntentCard.test.tsx:78`). No change was needed |
| AC-39 | `CARD/_components/RiskList/RiskList.tsx:22`; `client/messages/en/brief.json:9`, `:21` |
| AC-40 | `PrBriefCard.tsx:40-43`, `:85-93`; `CARD/_components/BriefError/BriefError.tsx:31-47`; `client/src/lib/hooks/brief.ts:25` (`silentError`); `client/src/lib/providers.tsx:42-44` |
| AC-41 | `PrBriefCard.tsx:61-62` |
| AC-42 | Model text and paths rendered as React text nodes: `PrBriefCard.tsx:124`, `RiskItem.tsx`, `FocusList.tsx:29-31` |
| AC-43 | `client/messages/en/brief.json:6` ("Risk areas"); `useTranslations("brief")` at `PrBriefCard.tsx:33` |
| AC-44 | `client/src/components/diff-viewer/FileGroup/FileGroup.tsx:32`, `:71`; `FileCard/FileCard.tsx:80`, `:92-94`; `diff-viewer/constants.ts:18` |
| AC-45 | `FileCard.tsx:86-95` (line scroll); `CodeLine/CodeLine.tsx:63`, `:67` |
| AC-46 | `FileCard.tsx:38`, `:70`, `:160`; `diff-viewer/helpers.ts:18` (`lineInRendered`); `client/messages/en/brief.json:65` |
| AC-47 | `client/src/app/repos/[repoId]/pulls/[number]/_components/DiffTab/DiffTab.tsx:34-40`, `:59`, `:118` |
| AC-48 | `PR_DIR/PrDetailView/usePrDetailParams.ts:18-19`; `PrDetailView/helpers.ts:29` (`parseDiffTarget`); the order state is not read or written by the target |
| AC-49 | Both `vendor/shared/contracts/brief.ts` copies, byte-identical (`cmp` passes); new schemas at `:201-278` |
| AC-50 | `routes.ts:18`, `:29` (`response: { 200: PrBriefResponse }`); `service.ts:182` (`PrBriefRecord.parse` before storing) |

Decisions applied for the non-blocking open questions below: blast callers are capped at 50
in total and 10 per symbol (`server/src/modules/brief/constants.ts:13-14`, Q24); an invalid
risk range drops the range and keeps the file (`reviewer-core/src/brief/ground.ts:21-35`,
Q25); staleness is the head SHA only (`service.ts:70`, Q26).

Seed data for e2e: `server/src/db/seed.ts:47` (`seedPrBrief`), `:38` (`SEED_CONFIG_PATCH`). An
older database keeps the unpatched `src/config.ts` until it is reseeded, so the seeded focus
link shows "outside the shown diff" there.

Verification: `reviewer-core/test/brief-*.test.ts`, `server/test/brief-*.test.ts`,
`server/test/brief.it.test.ts`, the PrBriefCard, DiffViewer, DiffTab and PrDetailView tests in
`client/`, and e2e flow 10.

## Open questions
- [NEEDS CLARIFICATION] (non-blocking) What per-source cap applies to blast callers before
  the budget? Proposed default: at most 50 callers in total, at most 10 per symbol. Affects
  the NFR per-source caps (Q24).
- [NEEDS CLARIFICATION] (non-blocking) How should an invalid risk line range be handled?
  Proposed default: a range with `line_start` < 1 or `line_end` < `line_start` keeps the file
  and drops the range, and lines are not checked against hunks for risks. Affects AC-10 (Q25).
- [NEEDS CLARIFICATION] (non-blocking) Should the brief also be marked stale when the intent
  is re-derived or the blast index rebuilt at the same head SHA? Default in this spec: no,
  staleness is the head SHA only (AC-13). Affects AC-13, AC-36 (Q26).
- Output caps (AC-11: ≤ 8 risks, ≤ 10 focus items, summary ≤ 600 chars) and the risk-click
  navigation (AC-35) were not answered explicitly. They are taken from the analysis
  proposal, and the user may change them before approval (non-blocking).

## Requirement mapping (course acceptance)
| Level | Item | ACs |
|-------|------|-----|
| P1 | Generate button when empty | AC-28, AC-29 |
| P1 | Summary + Risk areas + Review focus; Intent/Blast alongside or "missing data" | AC-30, AC-37, AC-16, AC-17 |
| P1 | Risk has title + file; focus has file:line + reason | AC-31, AC-33, AC-10, AC-9 |
| P1 | Files exist in the PR or blast map | AC-9, AC-10 |
| P1 | Focus click opens Files changed on the file | AC-34, AC-44 |
| P1 | Reload shows the brief instantly; refresh regenerates | AC-1, AC-2, AC-29 |
| P2 | Exactly one model call, visible in logs | AC-4, AC-14, AC-21 |
| P2 | Input within budget, no hunk bodies | AC-5, AC-6, AC-7 |
| P2 | Response validated; summary + review_focus in both `brief.ts` | AC-8, AC-49, AC-50 |
| P2 | Model from `risk_brief`, not hard-coded | AC-3 |
| P2 | Cache bound to SHA; stale after a new commit | AC-13, AC-36 |
| P2 | Focus click scrolls to the exact line | AC-45, AC-46 |
| P3 | Risk expands to the explanation | AC-32 |
| P3 | Risk click navigates to Files changed | AC-35 |
| P3 | "File not in this PR's diff" | AC-47 |
| P3 | Skeleton while generating | AC-29 |
| P3 | Labels from `brief.json` | AC-43 |
| P3 | Verdict + PR score banner | deferred (Non-goals) |
| — | spec/plan committed, plan review note, plan-verifier report, workflow-retro, cost report | process deliverables, not product behaviour |

Verification split (decided): e2e (seed only, no LLM, no clone) covers the empty state
(AC-28), plus a rendered cached brief and the focus-click navigation (AC-30, AC-34, AC-44)
if the seed gets a `pr_brief` row. A server `*.it.test.ts` with a mocked LLM covers
AC-1 to AC-24. Client component tests cover AC-29 to AC-48.
