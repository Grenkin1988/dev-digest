# Development Plan: Project Context Folder

Status: approved
Plan audit: ready for approval · 2026-12-05 · re-plans 1/2

Spec: `specs/SPEC-01-project-context-folder.md` (approved, revision 3)
Execution mode: multi-agent — chosen by the user in review

Re-check of revision 3 (AC-4, AC-51, AC-60, AC-61): no new blocking issue.

## Goal
The user picks a repository's markdown docs (under `specs/` and `docs/` folders) and attaches them in order to an agent or a skill, separately for each repository. Every review run of that agent on that repository puts the docs, read at the PR base, into the prompt as untrusted `## Project context` blocks, with no extra LLM call. The run trace shows which docs were injected or skipped, why, and at what token cost. A Project Context page shows the doc tree, a preview, "used by" counts and a doc index that is refreshed by hand.

## Context read
- `AGENTS.md` and the `server/`, `client/`, `reviewer-core/` and `e2e/` `AGENTS.md` files:
  - do-not-touch: `vendor/shared` (both copies), `client/src/vendor/ui/`, `server/src/db/migrations/`;
  - modules are registered statically in `server/src/modules/index.ts`;
  - ESM relative imports keep `.js`;
  - client data goes through hooks over `src/lib/api.ts`, and UI text through next-intl;
  - reviewer-core is pure and fences untrusted text;
  - e2e takes the next flow number.
- `server/INSIGHTS.md`, top 3:
  1. The plumbing exists but nothing feeds it. Pass `specs` into the executor; don't build a parallel section (2026-12-05, `run-executor.ts:217`, `:321`, `:499`).
  2. The intent reader's `DOC_PATH_PATTERN` allowlist is enforced inside the adapter, and a new caller must not widen it. AC-63 forbids reusing it, so this feature gets its own reader (2026-11-27, `file-at-ref.ts:26`).
  3. Services take narrow deps and expose a `ContainerOverrides.<service>` seam. Hermetic route tests need `fakeAuth` (2026-11-24, 2026-11-27, 2026-12-01, 2026-11-25).
- `client/INSIGHTS.md`, top 3:
  1. Every next-intl namespace a component uses must be passed in its component tests.
  2. Use `fireEvent`; `@testing-library/user-event` is not installed (`IntentCard.test.tsx:2`).
  3. When two query keys cache the same entity, invalidate both.
- `reviewer-core/INSIGHTS.md`, top 3:
  1. The `spec-<i>` label must become the path, and the path must be constrained first (`prompt.ts:129`).
  2. After a prompt change, also run the server prompt tests.
  3. `@devdigest/shared` resolves to the server copy.
- `server/docs/`, `client/docs/`, `reviewer-core/docs/`: architecture docs plus ADR 0001 (intent fetch rules, which read at the head). Nothing contradicts reading at the base for this feature. `docs/agent-prompts/`: no prompt text changes.

## Review outcomes
| Id | Outcome | Effect on the plan |
|----|---------|--------------------|
| SI1 | Spec updated (rev 2): AC-51 is a server integration test | Step 10 plus `server/test/project-context-run.it.test.ts` |
| SI2 | Spec updated: AC-63/AC-64 | The new reader port uses its own path rules (Steps 3–4); the intent reader is untouched |
| SI3 | Spec updated: AC-61/AC-62 | `q` filter on the list; the attachment GETs return every attached doc with no cap |
| SI4 | Spec updated: AC-10 | A preview-local renderer with http(s)-only links; `vendor/ui` is unchanged (Step 12) |
| SI5 | Spec updated: the `nav.ts` edit is approved | Done in Gate 1 |
| SI6 | Spec updated (rev 3): AC-60 checks the not-cloned state | e2e flow 09 plus a client component test |
| Q1 | (a): two stop-and-confirm gates | Steps 1 and 2 |
| Q2 | The new `project-context` module owns both attachment tables | Agents and skills are reached only through injected functions (`agentInWorkspace`, `skillInWorkspace`, `enabledLinkedSkills`). The reason is the onion rule that a module never imports another module's repository (skill `onion-architecture` §5). AC-16 removed the version bump, so no transaction has to span modules. |
| Q3 | (a): jobs handler plus a `doc_index_state` table | Step 7 mirrors `repo_index_state` and its status/resync routes |
| Q4 | picomatch, pinned to an exact version | Step 3 |
| Q5 | Exclude the file (AC-65) | Step 3 helper |
| Q6 | 102,400 bytes of blob size (AC-66) | Step 4 adapter |
| Q7 | The repo goes in the path | `/agents/:id/repos/:repoId/context`, `/skills/:id/repos/:repoId/context` |
| IMP1 | accepted | `ProjectDocSource` port plus a git adapter |
| IMP2 | accepted | One resolver for both the run and the tab; "used by" counts come inside the list |
| IMP3 | accepted | `git cat-file --batch`, with an in-memory cache keyed by blob id |
| IMP4 | accepted | Pure rules live in `project-context/helpers.ts` |
| IMP5 | accepted | Reuse `estimateTokens`, the SkillsTab drag code, `useActiveRepo` and the repo-intel status polling pattern. Remove the stale hooks. |
| IMP6 | accepted | The engine labels blocks with the path and drops a doc whose path is unsafe as a label |
| AUD1 | fixed | Step `covers:` lines now match the AC traceability table (Steps 8, 10, 13, 14, 16) |
| AUD2 | fixed | Citations corrected: `repo-intel/routes.ts:32-56`, `run-executor.ts:190-204` |
| AUD3 | fixed | Scope and Step 16 name `client/messages/en/runs.json` and `RunTraceDrawer/_components/PromptBlock/PromptBlock.tsx` |
| AUD4 | fixed | Steps 11–16 each have an observable Acceptance line |
| AUD5 | fixed | Lanes: L1 starts after "L2 (Step 10 only)" |

## Scope
| Path | New / modify | Why |
|------|--------------|-----|
| `server/src/vendor/shared/contracts/platform.ts`, `client/src/vendor/shared/contracts/platform.ts` | modify (Gate 1) | Doc list, preview, attachment and index-status DTOs |
| `server/src/vendor/shared/contracts/trace.ts`, `client/src/vendor/shared/contracts/trace.ts` | modify (Gate 1) | Optional `project_docs` list on `RunTrace` |
| `client/src/vendor/ui/nav.ts` | modify (Gate 1) | "Project Context" sidebar item (AC-40) |
| `server/src/db/schema/context.ts` | modify (Gate 2) | Tables `agent_context_docs`, `skill_context_docs`, `doc_index_state` |
| `server/src/db/migrations/0014_*.sql` plus `meta/` | new (Gate 2, generated) | Output of `pnpm db:generate` only |
| `server/package.json`, lockfile | modify | `picomatch` (exact version) plus `@types/picomatch` |
| `server/src/platform/config.ts` | modify | `PROJECT_CONTEXT_GLOB`, `PROJECT_CONTEXT_BUDGET_TOKENS`, `PROJECT_CONTEXT_MAX_DOC_BYTES` |
| `server/src/modules/project-context/{constants,helpers,ports,deps,repository,service,index-job,routes}.ts` | new | The feature module |
| `server/src/adapters/git/project-docs.ts` | new | `ProjectDocSource` git adapter |
| `server/src/adapters/mocks.ts` | modify | `MockProjectDocSource` |
| `server/src/platform/container.ts` | modify | `projectDocs` and `projectContextService` getters plus overrides; `projectContext` dep for reviews |
| `server/src/modules/index.ts` | modify | Register `projectContext` |
| `server/src/modules/reviews/deps.ts`, `run-executor.ts` | modify | Resolve docs, pass `specs`, fill the trace and the log line |
| `reviewer-core/src/review/run.ts`, `reviewer-core/src/prompt.ts` | modify | `specs: {path, content}[]`, path label |
| `client/src/lib/hooks/project-context.ts`, `client/src/lib/hooks/keys.ts`, `client/src/lib/hooks/index.ts`, `client/src/lib/hooks/core.ts` | new / modify | Hooks and keys; remove the stale `useContextFiles`/`useReindexContext` |
| `client/src/components/project-context/` (`ContextDocPicker/`, `DocPreview/`, `helpers.ts`, `constants.ts`, `index.ts`) | new | Shared by the agent and skill tabs and the page |
| `client/src/app/agents/[id]/_components/AgentEditor/{AgentEditor.tsx,constants.ts}` plus `_components/ContextTab/` | modify / new | Agent Context tab |
| `client/src/app/skills/_components/SkillEditor/{SkillEditor.tsx,constants.ts}` plus `_components/ContextTab/` | modify / new | Skill Context tab |
| `client/src/app/repos/[repoId]/context/page.tsx` plus `_components/ProjectContextView/` | new | Project Context page |
| `client/src/app/repos/[repoId]/pulls/[number]/_components/RunTraceDrawer/_components/TraceBody/TraceBody.tsx`, `client/src/app/repos/[repoId]/pulls/[number]/_components/RunTraceDrawer/_components/PromptBlock/PromptBlock.tsx` | modify | "Specs read" rows and block label |
| `client/messages/en/{context,agents,skills,runs}.json` | modify | All new strings (AC-50). The trace strings live in `runs.json` (`specsRead` at `runs.json:35`). |
| `e2e/specs/09-agent-context-not-cloned.flow.json`, `e2e/specs/README.md` | new / modify | AC-60 |

## Out of scope
- Security review (`/security-review`) and `/pr-self-review`, which run later.
- Everything the spec lists as a non-goal:
  - automatic doc selection;
  - writing to the repo (Edit, upload, new folder);
  - the coverage ring and `insights/` docs;
  - per-repo search roots;
  - MCP tools;
  - versioning attachments;
  - e2e checks of review prompt content;
  - auto-indexing after a clone or resync;
  - de-duplicating context across map-reduce calls;
  - a real tokenizer;
  - a context chip on agent cards;
  - moving the section or renaming its heading.
- Changing the intent reader, `DOC_PATH_PATTERN` or `GitClient` in `vendor/shared/adapters.ts`.
- Any change to `AgentVersionConfig` (AC-16).

## UI & API map

**Sidebar (AC-40)**
```
WORKSPACE
  ⎇ Pull Requests
  ▤ Project Context      ← new item, href /repos/:repoId/context
SKILLS LAB
  ✦ Skills
  ▣ Agents
  ☑ Conventions
```

**Agent editor, Context tab (AC-17 to AC-26, AC-61, AC-62)**
```
[ Config ] [ Skills ] [ Context ]                     repo: acme/payments-api
┌──────────────────────────────────────────────────────────────────────────┐
│ Project context                                   [ 2 of 37 attached ]   │
│ [ filter docs…                         ]                                  │
│ ⚠ specs/old-api.md        missing                           [ Detach ]   │
│ ⋮⋮ [x] public-api.md   specs/     (specs)  ≈ 1,240 tokens  [ Preview ]   │
│ ⋮⋮ [x] layering.md     docs/arch/ (docs)   ≈   610 tokens  [ Preview ]   │
│    [ ] huge.md         docs/      (docs)   too large       [ Preview ]   │  ← checkbox disabled
│    [ ] setup.md        docs/      (docs)   ≈   300 tokens  [ Preview ]   │
│ (list truncated at 500, type to search all)                               │
│ ── Inherited from skills (read-only) ──                                   │
│    errors.md  specs/  (specs) ≈ 420 tokens   from: Breaking change        │
│ ┌ Preview: specs/public-api.md ───────────────────────────────────────┐  │
│ │ rendered markdown; raw HTML shown as text; only http(s) links click │  │
│ └─────────────────────────────────────────────────────────────────────┘  │
│ ≈ 2,270 / 8,000 tokens   (warning style when > 8,000)                     │
│ Injected as an untrusted block (## Project context) into every run.       │
└──────────────────────────────────────────────────────────────────────────┘
States: loading · error + [Retry] · "repository isn't cloned or synced yet" (AC-7/AC-60)
        · no repo in workspace → empty state with "Add a repository" link (AC-26)
Live region (sr-only): "public-api.md moved to position 1 of 2"
```

**Skill editor, Context tab (AC-27)**
```
[ Config ] [ Context ] [ Preview ] [ Stats ] [ Versions ]     repo: acme/payments-api
┌──────────────────────────────────────────────────────────────────────────┐
│ Project context to use                                  [ 1 attached ]   │
│ Any agent using this skill inherits these documents for this repository.  │
│ [ filter docs… ]                                                          │
│ ⋮⋮ [x] errors.md  specs/ (specs) ≈ 420 tokens             [ Preview ]    │
│    [ ] setup.md   docs/  (docs)  ≈ 300 tokens             [ Preview ]    │
│ ┌ Serializes as ─────────────────┐                                        │
│ │ ## Project context             │                                        │
│ │ specs/errors.md                │                                        │
│ └────────────────────────────────┘                                        │
│ ≈ 420 tokens                                                              │
└──────────────────────────────────────────────────────────────────────────┘
```

**Project Context page (AC-40 to AC-48)**
```
Project Context — acme/payments-api
Indexed: 37 files · 212 chunks · last 3 min ago  (embeddings off)   [ Refresh ]
   (or "Not indexed yet" [ Refresh ] · "Indexing…" · "Index failed: <message>")
┌ tree ───────────────────┬ public-api.md ─────────────────────────────────┐
│ ▾ docs/                 │ Used by 2 agents · 1 skill                      │
│     setup.md            │ ─────────────────────────────────────────────── │
│   ▾ arch/               │ (markdown preview, read-only, no Edit/toolbar)  │
│       layering.md       │                                                 │
│ ▾ specs/                │                                                 │
│     public-api.md  ◀    │                                                 │
└─────────────────────────┴─────────────────────────────────────────────────┘
Empty: "No project docs found under **/{specs,docs}/**/*.md" (configured roots)
Not cloned: "This repository isn't cloned or synced yet."
```

**Run trace drawer (AC-37, AC-39)**
```
CONFIG
  Specs read   specs/public-api.md  ≈ 1,240 tok
               docs/arch/layering.md ≈ 610 tok  (changed in PR)
               docs/huge.md          too_large
               specs/old-api.md      missing
PROMPT ASSEMBLY
  ▸ Project context — attached docs (untrusted)   ≈ 1,850 tok
(a trace stored before this feature: Specs read lists specs_read paths as before)
```

| Method | Route | What it does, in plain words | Called by |
|--------|-------|------------------------------|-----------|
| GET | `/repos/:id/context?q=` | Lists the repo's docs from its default branch: path, type, token estimate, "too large" flag and how many agents/skills use each doc. Sorted by path, at most 500 entries, says when it cut the list, and can be filtered by text. Answers "not available" when there's no clone. | Agent tab, skill tab, Project Context page |
| GET | `/repos/:id/context/doc?path=` | Returns one doc's text for the preview. 400 if it isn't a listable doc, 404 if it's gone, refused if it's over the size cap. | Preview in the tabs and on the page |
| GET | `/repos/:id/context/index` | Says whether the docs were ever indexed, are indexing now, finished or failed: file and chunk counts, when, embeddings on/off. | Project Context page (polled while running) |
| POST | `/repos/:id/context/reindex` | Starts re-indexing the docs into chunks; if it's already running, returns the running status and starts nothing. | Refresh button |
| GET | `/agents/:id/repos/:repoId/context` | The agent's attached docs for this repo in order (with "missing" flags, no 500 cap), plus the docs each enabled linked skill brings in. | Agent Context tab |
| PUT | `/agents/:id/repos/:repoId/context` | Replaces the agent's ordered list (0–50 paths). 400 with the offending paths if any is invalid, duplicated or too large; nothing is saved then. | Agent tab (tick, untick, reorder, detach) |
| GET | `/skills/:id/repos/:repoId/context` | The skill's attached docs for this repo in order, with "missing" flags. | Skill Context tab |
| PUT | `/skills/:id/repos/:repoId/context` | Replaces the skill's ordered list; same rules as the agent's. | Skill tab |

## Constraints
- Do-not-touch files change only in Gate 1 (contracts in both `vendor/shared` copies plus `vendor/ui/nav.ts`) and Gate 2 (schema plus the generated migration). The implementer stops after each gate for user confirmation. Source: `AGENTS.md` Do-not-touch; `client/AGENTS.md`; user answer Q1.
- The migration comes only from `pnpm db:generate` and is never hand-edited. The user applies it with `pnpm db:migrate`, because migrations are not applied on boot. Source: `server/AGENTS.md` Gotchas.
- Contract changes are additive and optional, so old traces and old clients still parse: `RunTrace.project_docs` is `.optional()` (AC-39). `IndexStatus` gains optional fields and the enum values `never`/`running` only. Source: `trace.ts:75-91`, `platform.ts:272`; skill `zod` (object-optional-vs-nullable).
- Route handlers parse with the Zod contract (params, query, body, response), call `getContext`, call one service method and set the status. They throw `AppError` subclasses (`NotFoundError`, a 400 error with `details: {paths}`) and never build error JSON. Source: skill `onion-architecture` §3; `repo-intel/routes.ts:32-56` (index-state GET and resync POST); `app.ts:129`.
- A response schema is enforced at runtime, so DTO enums must match the DB values exactly. Source: `server/INSIGHTS.md` 2026-11-24.
- Only `project-context/repository.ts` imports `drizzle-orm` or `db/schema`. Every method is scoped by `workspaceId`. Replace-list and replace-chunks run in one repository transaction (`replaceAgentDocs`, `replaceDocChunks`), and `tx` never leaks out. Source: skill `onion-architecture` (drizzle ring); skill `drizzle-orm-patterns` (transactions).
- Tables:
  - FKs `ON DELETE CASCADE` to `agents`/`skills`/`repos` (AC-15);
  - primary key `(agent_id, repo_id, path)` plus `position int NOT NULL`;
  - an index on `repo_id` (Postgres doesn't index FKs);
  - `text` columns, `timestamptz`, and a status `text` with an enum check.
  Source: skill `postgresql-table-design`.
- The service gets narrow deps: the repository, `ProjectDocSource`, config values, `repoRef(ws, repoId)`, `agentInWorkspace`, `skillInWorkspace`, `enabledLinkedSkills`, `embedder()` and `enqueue`. It never takes the `Container`. Source: `server/INSIGHTS.md` 2026-11-24; `reviews/deps.ts`.
- git runs with argument arrays and no shell (`simple-git` raw or `spawn('git', [...])`).
  - Branch or ref names come from `repos.default_branch` / `pull.base` and are checked against a ref-name pattern (no leading `-`, no `..`, no whitespace or control characters) before `rev-parse --verify`.
  - Symlinks (mode `120000`) and non-blobs are dropped from `ls-tree`.
  - The working tree is never read.
  Source: skill `security` (command injection, path traversal); `file-at-ref.ts:13-28` pattern.
- Path rules: the configured glob (picomatch, `dot: false`) plus AC-2, AC-5 and AC-65, with no `..`, no absolute paths and no empty segments. The same predicate runs at listing, preview, save and run time, so AC-64 holds. Source: AC-63, AC-64.
- The size cap is the blob byte size from `ls-tree -l`, default 102,400 (AC-66). UTF-8 is checked with `new TextDecoder('utf-8', { fatal: true })` on the bytes (AC-32). The token estimate is `estimateTokens` (`server/src/modules/skills/helpers.ts:116`), reused as `run-executor.ts:11` already does.
- reviewer-core stays pure: specs arrive as `{path, content}[]`, each wrapped with `wrapUntrusted(path, content)`. A path with `"`, `<`, `>`, `\` or a control character is dropped (defence in depth). `groundFindings` is untouched. Source: `reviewer-core/AGENTS.md`; `prompt.ts:47-51`.
- Project context is resolved outside the `repoIntelOn` gate (`run-executor.ts:190-204`, AC-53). It is best-effort: on failure, one `runLog.error` line and the run continues (AC-34). The run never reads `code_chunks` or enqueues indexing (AC-49).
- Client:
  - data only through hooks in `src/lib/hooks/project-context.ts` with a key factory in `keys.ts`;
  - no `fetch` or inline keys in components;
  - optimistic save with rollback on error (AC-20);
  - shared UI lives in `src/components/project-context/` because three screens use it;
  - route files stay thin.
  Source: `client/AGENTS.md`; skill `frontend-architecture` §1, §7, §8.
- Preview: a preview-local react-markdown instance (no rehype-raw), with `urlTransform`/`a` rendering only `http:`/`https:` as links and everything else as text. Images stay inert, as in the primitive. `client/src/vendor/ui/primitives/Markdown.tsx` must not change. Source: AC-10.
- Accessibility: checkboxes and Preview buttons have accessible names that include the path; the drag handle answers ArrowUp/ArrowDown; a `aria-live="polite"` region announces moves. Source: spec NFR; skill `react-best-practices` (Accessibility).
- e2e: the new flow is `09-…flow.json`, and the specs README gets a row. Source: `e2e/AGENTS.md`.

## Skills for implementer
| Skill | Applies? | Files it governs | Key rules for this change / reason not applicable |
|-------|----------|------------------|----------------------------------------------------|
| onion-architecture | yes | `server/src/modules/project-context/**`, `adapters/git/project-docs.ts`, `container.ts`, `reviews/run-executor.ts`, `reviewer-core/src/**` | Rings: helpers are pure, the port lives in `ports.ts`, the adapter in `src/adapters`, the repository is the only Drizzle user, the service takes narrow deps, routes stay thin. Register the module in `modules/index.ts`. Getter plus `ContainerOverrides` plus mock. |
| fastify-best-practices | yes | `project-context/routes.ts`, `container.ts` | Zod type-provider schemas for params/query/body/response; plugin builds the service once; job handler registered at plugin top; `app.inject` tests |
| drizzle-orm-patterns | yes | `project-context/repository.ts`, `db/schema/context.ts` | Intent-named methods; transactions inside the repository; `onConflict` for the index-state "start running" upsert; batch chunk inserts |
| postgresql-table-design | yes | `db/schema/context.ts` | Cascading FKs plus explicit `repo_id` indexes; `timestamptz`; `NOT NULL` with defaults; status check |
| zod | yes | both `platform.ts`/`trace.ts` copies, `platform/config.ts`, routes | Additive optional fields; `z.enum`; `.max(50)` on paths; `q` max length; env coercion with defaults |
| typescript-expert | yes | every changed `.ts`/`.tsx` | Strict types; discriminated union for list state; no `any`; `pnpm typecheck` (never `npx tsc`) |
| security | yes | adapter, helpers (path rules), routes, run-executor, reviewer-core, DocPreview | No shell; validate refs and paths; never follow symlinks; workspace-scoped 404; untrusted fencing; http(s)-only links; no raw HTML |
| frontend-architecture | yes | `client/src/**` (not vendor) | Shared picker/preview in `components/project-context`; route `_components/`; helpers pure and tested; key factory |
| react-best-practices | yes | client `.tsx`, hooks | Derive totals and order, don't store them; no effect-synced state; stable keys = path; live region; Retry |
| next-best-practices | yes | `app/repos/[repoId]/context/page.tsx` | Thin page; `'use client'` at the leaf view; `useParams` |
| react-testing-library | yes | client `*.test.tsx` | Flow tests with mocked `fetch`; role queries; repo deviation: `fireEvent`, not userEvent (`client/INSIGHTS.md`); pass every next-intl namespace |
| mermaid-diagram | no | — | The plan adds no diagram |
| engineering-insights | executor, at the end | `*/INSIGHTS.md` | Record findings, e.g. ls-tree symlink mode, cat-file batch, the TextDecoder fatal check |
| pr-self-review | no | — | User-only gate before a PR |
| sdd-run | no | — | Command the user runs to execute this plan; not a coding skill |

## Steps
1. **Gate 1: contracts and sidebar item (STOP for user confirmation)** — covers AC-4, AC-7, AC-10, AC-11, AC-13, AC-36, AC-40, AC-41, AC-59, AC-61, AC-62
   - Owner: implementer · Lane: L1
   - Files: `server/src/vendor/shared/contracts/platform.ts`, `client/src/vendor/shared/contracts/platform.ts`, `server/src/vendor/shared/contracts/trace.ts`, `client/src/vendor/shared/contracts/trace.ts`, `client/src/vendor/ui/nav.ts`
   - Change, applied identically in both copies:
     - `ProjectDocType`.
     - `ProjectDoc {path, type, tokens, too_large, used_by:{agents,skills}}`.
     - `ProjectDocList` as a discriminated union on `state`:
       - `available` → `{docs, truncated, total, search_roots}`;
       - `not_available` → `{reason}`.
     - `ProjectDocListQuery {q?: string.max(200)}`, `ProjectDocPreviewQuery {path}`, `ProjectDocPreview {path, content}`.
     - `AttachedDoc {path, missing, type?, tokens?, too_large?}`.
     - `AgentProjectContext {state, attached: AttachedDoc[], inherited: {skill_id, skill_name, docs: AttachedDoc[]}[]}` and `SkillProjectContext {state, attached}`.
     - `ProjectContextSave {paths: z.array(z.string().min(1)).max(50)}`.
     - `IndexStatus`: add enum values `never`/`running` and optional `files_indexed`, `last_indexed_at`, `embeddings_off`.
     - `trace.ts`: `ProjectDocTrace {path, origin:{kind:'agent'|'skill', skill_name?}, tokens, status: enum(6), changed_in_pr}` and `RunTrace.project_docs: z.array(ProjectDocTrace).optional()`.
     - `nav.ts`: `{ key: "context", label: "Project Context", icon: <existing icon name>, href: "/repos/:repoId/context" }` in WORKSPACE, with no `gKey`.
     - Grep the consumers of `IndexStatus` and keep them compiling.
   - Acceptance: both packages typecheck; the existing trace fixtures still parse. **The implementer reports the diff and waits for the user's OK before Step 2.**
   - Verify: `cd server && pnpm typecheck` · `cd client && pnpm typecheck` · `cd reviewer-core && pnpm typecheck`
2. **Gate 2: schema and generated migration (STOP for user confirmation)** — covers AC-12, AC-15, AC-41, AC-46, AC-47
   - Owner: implementer · Lane: L1
   - Files: `server/src/db/schema/context.ts`; `server/src/db/migrations/0014_*` (generated)
   - Change: add the three tables:
     - `agent_context_docs` (workspace_id, agent_id, repo_id, path, position), PK (agent_id, repo_id, path), cascades, index on repo_id;
     - `skill_context_docs`, the same with skill_id;
     - `doc_index_state` (repo_id PK cascade, workspace_id, status `running|done|error`, files_indexed, chunks_indexed, embeddings_off, error, started_at, finished_at).
     Then run `pnpm db:generate`. `code_chunks` is unchanged.
   - Acceptance: the generated SQL holds only these CREATEs and indexes. **The implementer stops; the user reviews the SQL and runs `pnpm db:migrate`.**
   - Verify: `cd server && pnpm typecheck`
3. **Config, dependency and domain rules** — covers AC-1, AC-2, AC-3, AC-4, AC-5, AC-6, AC-9, AC-13, AC-28, AC-32, AC-33, AC-35, AC-54, AC-57, AC-58, AC-59, AC-62, AC-64, AC-65
   - Owner: implementer · Lane: L1
   - Files: `server/package.json` (picomatch at an exact version), `server/src/platform/config.ts`, `server/src/modules/project-context/constants.ts`, `server/src/modules/project-context/helpers.ts`
   - Change:
     - Config: `searchGlob` (default `**/{specs,docs}/**/*.md`), `budgetTokens` (8000) and `maxDocBytes` (102400), env-backed.
     - Pure helpers:
       - `makeDocMatcher(glob)`;
       - `isSafeDocPath` (AC-2/AC-5, no `..`/absolute);
       - `docTypeOf` (nearest ancestor; `null` → excluded, AC-65);
       - `selectDocs(tree, matcher, maxBytes)`;
       - `listView(docs, {q, cap:500})`;
       - `resolveEffectiveDocs(agentPaths, skills[])` (AC-28, first occurrence wins, keeps origin);
       - `packProjectContext(reads, budget, changedFiles)` → `{injected, trace[], logLine}` (AC-32, AC-33, AC-35, AC-54);
       - `validateSave(paths, docsByPath, maxBytes)` → offending lists (AC-13);
       - `chunkMarkdown(text, 800)` (AC-57).
   - Acceptance: helpers have no I/O; typecheck passes.
   - Verify: `cd server && pnpm typecheck` · `pnpm lint`
4. **`ProjectDocSource` port, git adapter, mock, container** — covers AC-1, AC-2, AC-7, AC-29, AC-32, AC-63, AC-64, AC-66
   - Owner: implementer · Lane: L1
   - Files: `server/src/modules/project-context/ports.ts`, `server/src/adapters/git/project-docs.ts` (new), `server/src/adapters/mocks.ts`, `server/src/platform/container.ts`
   - Change:
     - Port: `resolveRef(repo, ref) → sha | null`, `listTree(repo, sha) → {path, mode, size, oid}[]`, `readBlobs(repo, sha, entries) → Map<path, Buffer>`.
     - Adapter:
       - validates the ref name;
       - `rev-parse --verify <ref>^{commit}`;
       - `ls-tree -r -l -z --full-tree`;
       - `cat-file --batch` via `spawn` with no shell;
       - a 10 s timeout, as in `file-at-ref.ts:8`;
       - an LRU of token estimates keyed by blob id (IMP3);
       - a missing clone directory → `resolveRef` returns null.
     - `MockProjectDocSource`, plus `ContainerOverrides.projectDocs` and its getter.
   - Acceptance: typecheck; `pnpm lint` accepts the adapter ring.
   - Verify: `cd server && pnpm typecheck` · `pnpm lint`
5. **Repository** — covers AC-12, AC-14, AC-15, AC-40, AC-42, AC-45, AC-46
   - Owner: implementer · Lane: L1
   - Files: `server/src/modules/project-context/repository.ts`
   - Change: workspace-scoped, intent-named methods:
     - `agentDocs`, `replaceAgentDocs` (transaction: delete plus insert with position = index), `skillDocs`, `replaceSkillDocs`;
     - `skillDocsFor(ws, skillIds, repoId)`;
     - `usageCounts(ws, repoId)`;
     - `getIndexState`;
     - `tryStartIndex` (atomic upsert that succeeds only when the row is not `running`, or its `started_at` is older than `INDEX_STALE_MS`);
     - `finishIndex`, `failIndex`;
     - `replaceDocChunks(ws, repoId, chunks)` (transaction: delete `source IN ('docs','spec')` for the repo, then insert).
   - Acceptance: typecheck; lint.
   - Verify: `cd server && pnpm typecheck` · `pnpm lint`
6. **Service: list, preview, attachments, usage** — covers AC-4, AC-6, AC-7, AC-8, AC-11, AC-13, AC-14, AC-16, AC-21, AC-24, AC-40, AC-61, AC-62, AC-64
   - Owner: implementer · Lane: L1
   - Files: `server/src/modules/project-context/service.ts`, `server/src/modules/project-context/deps.ts`, `server/src/platform/container.ts` (service getter plus override)
   - Change:
     - `listDocs(ws, repoId, q)`: 404 for a foreign repo; `not_available` when the ref can't be resolved; merges usage counts.
     - `previewDoc`: 400 if not listable, 404 if missing, `too_large` refused.
     - `getAgentContext` and `getSkillContext`: attached docs in stored order with metadata or `missing`, no cap; inherited docs via `enabledLinkedSkills`, excluding the agent's own paths.
     - `setAgentContext` and `setSkillContext`: validate against the full tree, then 400 `{paths}` or replace. No version call (AC-16).
     - `resolveForRun(ws, agent, repo, baseRef, changedFiles)` → `{specs, trace, logLine}`.
   - Acceptance: typecheck; lint (no Drizzle or Fastify imports).
   - Verify: `cd server && pnpm typecheck` · `pnpm lint`
7. **Doc indexing job** — covers AC-41, AC-42, AC-43, AC-44, AC-45, AC-46, AC-47, AC-55
   - Owner: implementer · Lane: L1
   - Files: `server/src/modules/project-context/index-job.ts`, `server/src/modules/project-context/service.ts`
   - Change:
     - `requestReindex`: `tryStartIndex`; if a run is already going, return the current status; otherwise enqueue `project-context.reindex`.
     - The handler:
       - lists docs at `origin/<default_branch>`;
       - chunks them;
       - embeds the chunks in batches when `embedder()` resolves, otherwise `embeddings_off=true`, and an embed failure also gives embeddings off;
       - `replaceDocChunks` (`source` = `spec` for type `specs`, otherwise `docs`);
       - `finishIndex`.
     - On error: `failIndex(message)`, and the old chunks stay.
     - `getIndexStatus`: `never` when there is no row.
     - The only trigger is the route.
   - Acceptance: typecheck.
   - Verify: `cd server && pnpm typecheck` · `pnpm lint`
8. **Routes and registration** — covers AC-4, AC-7, AC-8, AC-11, AC-13, AC-41, AC-42, AC-46, AC-55, AC-59, AC-62
   - Owner: implementer · Lane: L1
   - Files: `server/src/modules/project-context/routes.ts`, `server/src/modules/index.ts`
   - Change: the 8 routes in the table, with Zod schemas from Gate 1, `getContext`, one service call each. Register the job handler at plugin start. Add `projectContext` to `modules`.
   - Acceptance: the server boots in tests; typecheck and lint pass.
   - Verify: `cd server && pnpm typecheck` · `pnpm lint` · `pnpm exec vitest run --exclude '**/*.it.test.ts'`
9. **reviewer-core: path-labelled project context** — covers AC-5 (defence), AC-30, AC-31, AC-56
   - Owner: implementer · Lane: L2
   - Files: `reviewer-core/src/review/run.ts`, `reviewer-core/src/prompt.ts`
   - Change: `specs?: { path: string; content: string }[]` in `ReviewInput` and `PromptParts`; `wrapUntrusted(doc.path, doc.content)`; drop a doc whose path fails the label check. Position and heading stay the same; map-reduce already re-sends `promptParts` (`run.ts:350`). Update any existing test that asserts `spec-<i>` (an intended change, AC-30).
   - Acceptance: existing tests are green; typecheck passes.
   - Verify: `cd reviewer-core && pnpm test` · `pnpm typecheck` · `cd ../server && pnpm exec vitest run test/prompt-structured.test.ts test/prompt-callers.test.ts`
10. **Run executor integration** — covers AC-28, AC-29, AC-30, AC-31, AC-32, AC-33, AC-34, AC-35, AC-36, AC-38, AC-49, AC-51, AC-53, AC-54
    - Owner: implementer · Lane: L1 (starts after L2 Step 9)
    - Files: `server/src/modules/reviews/deps.ts`, `server/src/modules/reviews/run-executor.ts`, `server/src/platform/container.ts`
    - Change:
      - `ReviewDeps.projectContext` is an injected `resolveForRun`.
      - In `runOneAgent`, outside the `repoIntelOn` gate:
        - resolve with `origin/${pull.base}` and `diff.files` paths;
        - log `logLine`;
        - pass `specs` when it is non-empty;
        - keep the resolution in a variable outside `try`.
      - Success trace: `specs_read = injected paths` and `project_docs = trace`.
      - `traceFromBuffer` takes an optional resolution so failed or cancelled runs keep both (AC-38).
      - A resolver error gives one `runLog.error` line and no context.
    - Acceptance: typecheck; the existing review tests are green.
    - Verify: `cd server && pnpm typecheck` · `pnpm lint` · `pnpm exec vitest run test/prompt-structured.test.ts test/prompt-callers.test.ts`
11. **Client hooks and keys** — covers AC-18, AC-20, AC-25, AC-41, AC-46, AC-62
    - Owner: implementer · Lane: L3 (starts after L1 Steps 1 and 8)
    - Files: `client/src/lib/hooks/project-context.ts` (new), `client/src/lib/hooks/keys.ts`, `client/src/lib/hooks/index.ts`, `client/src/lib/hooks/core.ts`
    - Change:
      - `useProjectDocs(repoId, q)`, `useDocPreview(repoId, path)`, `useAgentContext`/`useSaveAgentContext`, `useSkillContext`/`useSaveSkillContext`;
      - saves are optimistic: `onMutate` snapshot, `onError` rollback, `onSettled` invalidates the attachment key and the `projectDocs` prefix (for "used by");
      - `useDocIndexStatus` polls every 2 s while `running`; `useReindexDocs`;
      - remove `useContextFiles`/`useReindexContext` and their export.
    - Acceptance:
      - every route in the UI & API map has exactly one hook, and its query key comes from `keys.ts`;
      - `git grep -n "useContextFiles\|useReindexContext" client/src` returns nothing;
      - `pnpm typecheck` and `pnpm lint` pass.
    - Verify: `cd client && pnpm typecheck` · `pnpm lint`
12. **Shared picker and preview** — covers AC-6, AC-10, AC-11, AC-17, AC-18, AC-19, AC-20, AC-22, AC-24, AC-25, AC-50, AC-61, AC-62
    - Owner: implementer · Lane: L3
    - Files: `client/src/components/project-context/{ContextDocPicker/,DocPreview/,helpers.ts,constants.ts,index.ts}`
    - Change:
      - Pure helpers: `mergeAttached(list, attached)` (missing at top, attached in order, then by path); `effectiveTokens`; `useServerFilter(truncated)`; `moveItem`.
      - The picker: rows with drag (reuse the SkillsTab drag code), ArrowUp/ArrowDown on the handle, live region, disabled checkbox when too large, Detach for missing docs, filter box (server `q` when truncated), loading/error/Retry states.
      - `DocPreview`: a local react-markdown with http(s)-only links; errors shown inside the preview area.
      - All strings via next-intl.
    - Acceptance:
      - the picker renders one row per doc, with a checkbox whose accessible name includes the path;
      - pressing ArrowDown on a focused handle calls the save with the new order and updates the live region text;
      - `DocPreview` renders `<b>x</b>` as literal text and a `mailto:` link as plain text;
      - `git diff --stat client/src/vendor/ui` is empty;
      - `pnpm typecheck` and `pnpm lint` pass.
    - Verify: `cd client && pnpm typecheck` · `pnpm lint`
13. **Agent Context tab** — covers AC-7, AC-17, AC-21, AC-22, AC-23, AC-26, AC-50, AC-60, AC-61
    - Owner: implementer · Lane: L3
    - Files: `client/src/app/agents/[id]/_components/AgentEditor/{AgentEditor.tsx,constants.ts}`, `.../_components/ContextTab/`
    - Change: add a `context` tab after `skills`; the repo comes from `useActiveRepo`; the badge, inherited list, footer with `≈ T / <budget>` and warning style, and the injection note; not-cloned and no-repo states.
    - Acceptance:
      - in the agent editor, the tab bar reads Config · Skills · Context;
      - opening Context with the dev seed (repo not cloned) shows the "isn't cloned or synced yet" message and no doc rows;
      - with no repo it shows the "Add a repository" link;
      - existing `AgentEditor.test.tsx` passes after its tab-count update.
    - Verify: `cd client && pnpm typecheck` · `pnpm exec vitest run "src/app/agents"`
14. **Skill Context tab** — covers AC-7, AC-26, AC-27, AC-50, AC-61
    - Owner: implementer · Lane: L3
    - Files: `client/src/app/skills/_components/SkillEditor/{SkillEditor.tsx,constants.ts}`, `.../_components/ContextTab/`
    - Change: add a `context` tab after `config`; badge "N attached", the inheritance text, the "Serializes as" box, and a `≈ T tokens` footer.
    - Acceptance:
      - in the skill editor, the tab bar reads Config · Context · Preview · Stats · Versions;
      - with attached docs, the "Serializes as" box shows `## Project context` followed by the paths in stored order;
      - the existing skills tests pass.
    - Verify: `cd client && pnpm typecheck` · `pnpm exec vitest run src/app/skills`
15. **Project Context page** — covers AC-7, AC-10, AC-40, AC-41, AC-42, AC-46, AC-47, AC-48, AC-50
    - Owner: implementer · Lane: L3
    - Files: `client/src/app/repos/[repoId]/context/page.tsx`, `.../_components/ProjectContextView/` (tree helper `groupByFolder`, `IndexStatusBar`), `client/messages/en/context.json` (replace the stale keys after grepping their usage)
    - Change: thin page, client view with a tree, a header, `DocPreview`, "Used by", the status bar with Refresh and progress, and the empty / not-cloned states.
    - Acceptance:
      - clicking the sidebar "Project Context" opens `/repos/<activeRepoId>/context` and highlights the item (`activeKeyFor` returns `context`);
      - on the seeded repo the page shows "Not indexed yet" with Refresh and the not-cloned message;
      - `page.tsx` only renders the view component;
      - `git grep -n "\.devdigest/specs" client/messages` returns nothing.
    - Verify: `cd client && pnpm typecheck` · `pnpm lint`
16. **Trace drawer** — covers AC-37, AC-39, AC-50
    - Owner: implementer · Lane: L3
    - Files: `client/src/app/repos/[repoId]/pulls/[number]/_components/RunTraceDrawer/_components/TraceBody/TraceBody.tsx`, `client/src/app/repos/[repoId]/pulls/[number]/_components/RunTraceDrawer/_components/PromptBlock/PromptBlock.tsx`, `client/messages/en/runs.json`
    - Change: when `project_docs` is present, show injected paths with `≈ T tokens`, skipped docs with their status and a "changed in PR" marker; otherwise render `specs_read` as before. Label the specs block "Project context — attached docs (untrusted)" with `≈ estimate(assembly.specs)`.
    - Acceptance:
      - a trace fixture with `project_docs` shows one "Specs read" entry per doc, with `≈ N tok` for injected docs and the status word for skipped ones;
      - a fixture without `project_docs` renders exactly as before (same paths, no error);
      - the specs prompt block heading reads "Project context — attached docs (untrusted)";
      - the existing RunTraceDrawer tests pass.
    - Verify: `cd client && pnpm typecheck` · `pnpm exec vitest run src/app/repos`

## Lanes
| Lane | Package | Steps | Starts after | Why independent |
|------|---------|-------|--------------|-----------------|
| L1 | `server/` (plus the coordinated shared files of Gate 1: both `vendor/shared` copies and `client/src/vendor/ui/nav.ts`) | 1, 2, 3, 4, 5, 6, 7, 8, 10 | L2 (Step 10 only) | Owns the contracts, schema and API; shared contracts belong in L1 by rule. Steps 1–8 start at once; Step 10 needs L2's `specs: {path, content}[]` shape |
| L2 | `reviewer-core/` | 9 | — | Touches only engine files; `ReviewInput` is local to reviewer-core |
| L3 | `client/` | 11, 12, 13, 14, 15, 16 | L1 (Gate 1 contracts and Step 8 routes) | Uses L1's contracts and routes; shares no file with L1 after Gate 1 |

## AC traceability
| AC | Steps | Tests | Note |
|----|-------|-------|------|
| AC-1 | 3, 4, 6 | `server/test/project-context-helpers.test.ts`, `server/test/project-docs-adapter.test.ts` | |
| AC-2 | 3, 4 | helpers, adapter (symlink, dot-dir, node_modules) | |
| AC-3 | 3 | helpers | |
| AC-4 | 1, 3, 6, 8 | helpers (sort, cap, truncated), `server/test/project-context-routes.test.ts` | |
| AC-5 | 3, 9 | helpers, `reviewer-core/test/prompt.test.ts` | |
| AC-6 | 3, 6, 12 | helpers, `ContextDocPicker.test.tsx` | |
| AC-7 | 6, 8, 13, 14, 15 | routes, agent `ContextTab.test.tsx`, `ProjectContextView.test.tsx`, e2e 09 | |
| AC-8 | 6, 8 | routes (foreign repo → 404 on all 8) | |
| AC-9 | 3 | `server/test/project-context-config.test.ts` | |
| AC-10 | 12, 15 | `DocPreview.test.tsx` | |
| AC-11 | 6, 8, 12 | routes, `DocPreview.test.tsx` | |
| AC-12 | 2, 5 | `server/test/project-context.it.test.ts` | |
| AC-13 | 3, 6 | helpers, routes | |
| AC-14 | 5 | it test (replace, last wins) | |
| AC-15 | 2 | it test (repo, agent and skill delete cascade) | |
| AC-16 | 6 | it test (agent version unchanged after a save) | |
| AC-17 | 12, 13 | agent `ContextTab.test.tsx` | |
| AC-18 | 11, 12 | `ContextDocPicker.test.tsx` | |
| AC-19 | 12 | `ContextDocPicker.test.tsx` (keyboard, live region) | Drag is checked by hand in a browser (jsdom limit) |
| AC-20 | 11, 12 | `ContextDocPicker.test.tsx` | |
| AC-21 | 6, 13 | service test, agent tab test | |
| AC-22 | 12, 13 | `client/src/components/project-context/helpers.test.ts`, agent tab test | |
| AC-23 | 13 | agent tab test | |
| AC-24 | 6, 12 | service test, picker test | |
| AC-25 | 12 | picker test | |
| AC-26 | 13, 14 | agent and skill tab tests | |
| AC-27 | 14 | skill `ContextTab.test.tsx` | |
| AC-28 | 3, 6 | helpers, service | |
| AC-29 | 4, 10 | `server/test/project-context-run.it.test.ts` (base ref passed), adapter | |
| AC-30 | 9, 10 | `reviewer-core/test/prompt.test.ts`, run it test | |
| AC-31 | 9 | prompt test (`</untrusted>` escaped), run it test (LLM call count unchanged) | |
| AC-32 | 3, 10 | helpers, adapter (not UTF-8), run it test | |
| AC-33 | 3 | helpers | |
| AC-34 | 10 | run it test (resolver throws) | |
| AC-35 | 3, 10 | helpers, run it test | |
| AC-36 | 1, 10 | run it test | |
| AC-37 | 16 | `TraceBody.test.tsx` | |
| AC-38 | 10 | run it test (failing mock LLM) | |
| AC-39 | 16 | `TraceBody.test.tsx` (old trace) | |
| AC-40 | 1, 15 | `ProjectContextView.test.tsx`, `client/src/components/app-shell/helpers.test.ts` (existing active key) | |
| AC-41 | 7, 15 | service test, view test | |
| AC-42 | 7 | `server/test/project-context-index.test.ts`, it test | |
| AC-43 | 7 | index test (fake embedder) | |
| AC-44 | 7 | index test (embedder throws) | |
| AC-45 | 7 | index test | |
| AC-46 | 5, 7 | it test (`tryStartIndex` twice) | |
| AC-47 | 7, 15 | index test, view test | |
| AC-48 | 15 | view test | |
| AC-49 | 10 | run it test (no job enqueued, no chunk read) | |
| AC-50 | 11–16 | every client test renders through next-intl messages | |
| AC-51 | 6, 10 | `server/test/project-context-run.it.test.ts` | |
| AC-52 | — | manual check with a real model | Not automated (spec: manual) |
| AC-53 | 10 | run it test (`repo_intel=false`) | |
| AC-54 | 3, 10 | helpers, run it test | |
| AC-55 | 7, 8 | index test (no other trigger), it test | |
| AC-56 | 9 | `reviewer-core/test/run.test.ts` (map-reduce: every chunk call has the section) | Behaviour already exists (`run.ts:350`); pinned by the test |
| AC-57 | 3 | helpers | |
| AC-58 | 3 | config test | |
| AC-59 | 1, 3, 6 | routes | |
| AC-60 | 13 | `e2e/specs/09-agent-context-not-cloned.flow.json`; agent `ContextTab.test.tsx` (attach plus reload) | |
| AC-61 | 6, 13, 14 | service test, agent tab test | |
| AC-62 | 3, 6, 12 | helpers, routes, picker test | |
| AC-63 | 4 | adapter test; existing `server/test/intent-*` stay green | |
| AC-64 | 3, 4 | helpers plus adapter (listed ⇒ readable) | |
| AC-65 | 3 | helpers | |
| AC-66 | 4 | adapter (102,400 vs 102,401 bytes) | |

## Tests
| Owner | Path | What it pins |
|-------|------|--------------|
| implementer | `reviewer-core/test/*.test.ts` (existing) | Run all; update any assertion of `spec-<i>` labels or `specs: string[]` fixtures (intended change, AC-30) |
| implementer | `server/test/prompt-structured.test.ts`, `server/test/prompt-callers.test.ts` (existing) | Run after Steps 9 and 10; update fixtures only for the new `specs` shape |
| implementer | `server/test/reviews.it.test.ts`, `server/test/intent-*.test.ts` (existing) | Must stay green (the run path changed; the intent reader is unchanged, AC-63) |
| implementer | `client/src/app/repos/[repoId]/pulls/[number]/_components/RunTraceDrawer/**/*.test.tsx`, `AgentEditor.test.tsx` (existing) | Run; update only the tab-count assertions that the new Context tab changes |
| test-writer | `server/test/project-context-helpers.test.ts` (new) | AC-1–AC-6, AC-13, AC-28, AC-32, AC-33, AC-35, AC-54, AC-57, AC-62, AC-64, AC-65 (plain unit, no mocks) |
| test-writer | `server/test/project-context-config.test.ts` (new) | AC-9, AC-58 defaults and env override |
| test-writer | `server/test/project-docs-adapter.test.ts` (new) | Real temp git repo under `server/test/` (same-drive rule, `server/INSIGHTS.md` 2026-12-01): `origin/<branch>` ref, symlink dropped, the cap at 102,400/102,401, non-UTF-8 bytes, bad ref refused, missing clone → null (AC-2, AC-7, AC-29, AC-63, AC-66) |
| test-writer | `server/test/project-context-routes.test.ts` (new) | `app.inject` with `overrides.projectContextService` over in-memory deps plus `fakeAuth`: 404 on every route for a foreign repo, 400s with paths, more than 50 paths, preview 400/404/too large, `not_available`, `q` (AC-4, AC-7, AC-8, AC-11, AC-13, AC-59, AC-62) |
| test-writer | `server/test/project-context-service.test.ts` (new) | Fakes: inherited list without own paths, `missing` flags past the cap, no version call (AC-16, AC-21, AC-24, AC-61) |
| test-writer | `server/test/project-context-index.test.ts` (new) | Fakes: chunks plus `source`, embeddings on/off/failing, failure keeps chunks, `never` status, single trigger (AC-41–AC-45, AC-47, AC-55) |
| test-writer | `server/test/project-context.it.test.ts` (new, Postgres) | Ordered replace, last write wins, cascades on repo/agent/skill delete, version unchanged, `tryStartIndex` lock (AC-12, AC-14, AC-15, AC-16, AC-46) |
| test-writer | `server/test/project-context-run.it.test.ts` (new, Postgres) | AC-51: attach via PUT, read back in order, run with mock LLM plus `MockProjectDocSource`; prompt has `## Project context` with path-labelled blocks; `specs_read`/`project_docs` filled; plus AC-29, AC-31, AC-34, AC-35, AC-36, AC-38, AC-49, AC-53, AC-54 |
| test-writer | `reviewer-core/test/prompt.test.ts`, `reviewer-core/test/run.test.ts` (new cases) | Path label, unsafe label dropped, `</untrusted>` escaped, map-reduce repeats the section (AC-5, AC-30, AC-31, AC-56) |
| test-writer | `client/src/components/project-context/helpers.test.ts` (new) | Merge order, missing at top, effective T dedup, server-filter switch (AC-17, AC-22, AC-24, AC-62) |
| test-writer | `client/src/components/project-context/ContextDocPicker/ContextDocPicker.test.tsx` (new) | Tick saves, appends to the end, keyboard move plus announcement, rollback on failure keeps the filter, too-large disabled, Detach, loading/Retry (AC-6, AC-18–AC-20, AC-24, AC-25) |
| test-writer | `client/src/components/project-context/DocPreview/DocPreview.test.tsx` (new) | Raw HTML as text; only http(s) are links; mailto and relative are text; error inside the area (AC-10, AC-11) |
| test-writer | `client/src/app/agents/[id]/_components/AgentEditor/_components/ContextTab/ContextTab.test.tsx` (new) | Badge, inherited list, footer and warning, not-cloned, no-repo, attach plus reload persistence via mocked `fetch` (AC-7, AC-17, AC-21–AC-23, AC-26, AC-60, AC-61) |
| test-writer | `client/src/app/skills/_components/SkillEditor/_components/ContextTab/ContextTab.test.tsx` (new) | Badge, text, "Serializes as", footer (AC-27) |
| test-writer | `client/src/app/repos/[repoId]/context/_components/ProjectContextView/ProjectContextView.test.tsx` (new) | Tree, "Used by", status texts, Refresh while running, empty state with roots, not-cloned (AC-40, AC-41, AC-46–AC-48) |
| test-writer | `client/src/app/repos/[repoId]/pulls/[number]/_components/RunTraceDrawer/_components/TraceBody/TraceBody.test.tsx` (new or extended) | Per-doc rows and statuses, block label, old trace (AC-37, AC-39) |
| test-writer | `e2e/specs/09-agent-context-not-cloned.flow.json` (new) plus `e2e/specs/README.md` row | AC-60 on the seeded, uncloned repo |

- Final run per touched package: `pnpm test` · `pnpm typecheck` · `pnpm lint` in `server/` and `client/`; `pnpm test` · `pnpm typecheck` in `reviewer-core/`; plus `cd server && pnpm exec vitest run test/prompt-structured.test.ts test/prompt-callers.test.ts`, `cd e2e && pnpm typecheck` and `cd e2e && pnpm e2e:hermetic`.

## After implementation
- Multi-agent order:
  1. architecture-reviewer, plus implementer fix rounds;
  2. test-writer;
  3. plan-verifier (`final`);
  4. doc-writer: marks SPEC-01 `implemented` with AC-to-code references; adds the new module to `server/docs/architecture.md`; documents the env vars in `README.md`; adds the e2e row.
  The caps are in *Fix rounds and caps* in `.claude/agents/README.md`.
- The implementer runs `engineering-insights` at the end.
- The user runs `/security-review` and `/pr-self-review` before any PR.

## Risks & open questions
- **`cat-file --batch` on Windows:** stdin/stdout streaming through `spawn` is new to this codebase. If it proves flaky, the fallback is one `git cat-file blob <oid>` per doc, still with no shell, keeping the in-memory oid cache. Inference: the cost then grows with the doc count on the first listing only.
- **react-markdown outside `vendor/ui`:** the client lint may forbid importing it outside `vendor/ui` (unverified). If it does, the implementer reports it rather than editing `Markdown.tsx`; AC-10 forbids changing the UI kit.
- **Stale "running" rows:** an index state stuck at `running` after a crash is treated as stale after `INDEX_STALE_MS` (10 minutes is an assumption). AC-46 is still met for real concurrent clicks.
- **Sidebar icon:** `nav.ts` needs an icon name that exists in `client/src/vendor/ui/icons.tsx` (unverified which; `pnpm typecheck` catches a wrong one, see the `client/INSIGHTS.md` Pencil note).
- **Removing the old hooks:** `useContextFiles`/`useReindexContext` must have no consumers (`client/src/lib/hooks/index.ts:18` exports them; no other usage was found).
- **Map-reduce cost:** map-reduce runs repeat up to the budget (8,000 tokens) per chunk call, as AC-56 accepts. This is a cost point to watch with large budgets.
- **Manual checks:** AC-52 stays a manual check with a real model. Drag (as opposed to keyboard) reordering is checked by hand in a browser.
