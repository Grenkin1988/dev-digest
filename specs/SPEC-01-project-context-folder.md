# Spec: Project Context Folder
Spec ID: SPEC-01
Status: implemented
Packages: client, server, reviewer-core
Supersedes: —

## Problem and user
The user is a DevDigest operator who configures review agents and skills. A repository
often holds the rules a reviewer should enforce (specs, architecture docs, invariants such
as "module `api/` does not import `db/` directly"). Today no reviewer ever sees them:

- The engine already accepts project docs. `ReviewInput.specs` (`reviewer-core/src/review/run.ts:126`)
  becomes a `## Project context` section with one `<untrusted>` block per doc, labelled
  `spec-<i>` (`reviewer-core/src/prompt.ts:127-130`, `:151`).
- But the executor never passes any: `reviewPullRequest` is called without `specs`
  (`server/src/modules/reviews/run-executor.ts:217-243`). The trace always says
  `specs_read: []` (`run-executor.ts:321`, `:499`).
- The trace contract (`server/src/vendor/shared/contracts/trace.ts:89`) and the trace drawer
  (`client/src/app/repos/[repoId]/pulls/[number]/_components/RunTraceDrawer/_components/TraceBody/TraceBody.tsx:39-51`)
  already show "Specs read", which is always empty.
- Agents and skills are workspace-wide. Neither has a repo or any doc link
  (`server/src/db/schema/agents.ts:8-63`, `server/src/db/schema/skills.ts:5-21`).
- Their editors have no Context tab (`client/src/app/agents/[id]/_components/AgentEditor/AgentEditor.tsx:24`,
  `client/src/app/skills/_components/SkillEditor/SkillEditor.tsx:49-52`).
- There is no Project Context page. The client has hooks for it, but they call routes that don't
  exist (`client/src/lib/hooks/core.ts:150-165`, `GET /repos/:id/context`, `POST /repos/:id/context/reindex`).
- The `code_chunks` table (`server/src/db/schema/context.ts:31-47`, `source` enum
  `code | docs | spec`) exists, but nothing writes to it.

This feature lets the user pick a repository's markdown docs by hand and attach them to
agents and skills for that repository. A review run injects them as untrusted
`## Project context`, and the trace shows what was read and how many tokens it cost. It is
small on purpose, so that it shows quickly whether a spec changes reviewer behaviour.

## Goals / Non-goals
**Goals**
- Discover `.md` docs under the configured roots of a repository, with type and an
  estimated token size.
- Attach docs to an agent, or to a skill, for one repository. Order is significant.
- Inject the effective doc set into every review run of that agent on that repository,
  with no extra LLM call.
- Show in the run trace which docs were read, their token sizes, and which were skipped and why.
- A repo-scoped Project Context page: doc tree, preview, "used by" counts, and an index
  status with Refresh. Docs are split into chunks, with embeddings when they are enabled.

**Non-goals**
- Automatic, PR-driven doc selection (a later feature). The doc index is built now only for
  the status display and for that later selector.
- Editing, creating, uploading or deleting files in the repository. The Edit toggle and the
  "+ / new folder / upload" toolbar of mockup 2 are out.
- The coverage ring of mockup 2.
- An `insights/` root and `INSIGHTS.md` files. **This deviates on purpose from mockups 3/4,**
  which show an `insights` type badge.
- Per-repository search-roots configuration (one server-wide setting for now).
- Exposing project context through `mcp-server` tools.
- Versioning attachments with the agent or skill (AC-16).
- An e2e flow that runs a review or checks prompt content (AC-51 is a server integration test).
- Automatic doc indexing after a clone or a repo-intel resync (future). In feature 1,
  indexing runs only on manual Refresh.
- Deduplicating project context across map-reduce chunk calls.
- A real tokenizer: token counts are the `≈ ceil(chars / 4)` estimate.
- A context chip on agent cards (UX8, rejected).
- Changing the position of `## Project context` in the prompt.
- Mockup 4's `## Project specifications` heading (the heading stays `## Project context`).

## User stories
- As an operator, I want to tick `specs/public-api.md` on my Security Reviewer for
  `acme/payments-api`, so that its reviews of that repo enforce the documented rules.
- As an operator, I want a skill to carry its own docs, so that every agent using the skill
  gets them without configuring each agent.
- As an operator, I want the run trace to list the docs and their token cost, so that I can
  see exactly what the reviewer was given.

## Acceptance criteria (EARS)

### Discovery and listing
- **AC-1** (ubiquitous): The system shall treat as a project doc of a repository every file
  that matches the configured search roots (default glob `**/{specs,docs}/**/*.md`) in the
  tree of `origin/<default_branch>` of that repository's clone.
- **AC-2** (ubiquitous): The system shall exclude from project docs every path with a segment
  equal to `node_modules` or `.git`, or starting with `.`. It shall also exclude every symlink
  entry and every file whose name does not end in `.md`.
- **AC-3** (ubiquitous): The system shall give each doc a type equal to the name of the
  nearest ancestor folder named `specs` or `docs`. For example, `docs/specs/a.md` is `specs`.
  The only type values shall be `specs` and `docs`.
- **AC-4** (event-driven): WHEN the client requests the doc list of a repository
  (optionally narrowed by the text filter of AC-62), the system shall return, for each doc:
  - its repo-relative path with `/` separators, on every OS;
  - its type;
  - its estimated size in tokens (`ceil(characters / 4)` of its content);
  - whether it exceeds the per-doc limit (AC-6).

  The list is sorted by path and holds at most 500 entries. If there are more, the
  response says the list was truncated. The agent and skill tabs still show every attached
  doc past the cap, through the attachment routes (AC-61).
- **AC-5** (unwanted): IF a path contains `"`, `<`, `>`, `\`, a newline or another control
  character, THEN the system shall not list it, preview it, accept it in an attachment, or
  read it during a run.
- **AC-6** (unwanted): IF a doc is larger than 100 KB, THEN the system shall list it marked
  "too large". The client shall disable its checkbox, and its token estimate shall not count
  toward any total.
- **AC-7** (unwanted): IF the repository has no clone, or `origin/<default_branch>` can't be
  read, THEN the doc list request shall answer with an explicit "not available" state
  instead of a server error. The agent tab, the skill tab and the Project Context page shall
  show a message that the repository isn't cloned or synced yet.
- **AC-8** (unwanted): IF the repository doesn't belong to the caller's workspace, THEN
  every route of this feature shall answer 404 for it.
- **AC-9** (ubiquitous): The search roots shall be one server-wide setting read from server
  configuration, defaulting to `**/{specs,docs}/**/*.md`. A changed value shall take
  effect after a server restart.

### Preview
- **AC-10** (event-driven): WHEN the user opens Preview on a doc (agent tab, skill tab or
  Project Context page), the client shall show its content read at `origin/<default_branch>`,
  rendered as markdown with raw HTML shown as text (never interpreted). Only `http:` and
  `https:` links shall be clickable. `mailto:`, relative links and every other scheme
  shall render as plain text. This rule belongs to the preview and shall not change the
  shared UI kit (`client/src/vendor/ui`).
- **AC-11** (unwanted): IF the preview path is not a listable doc of that repository (AC-1,
  AC-2, AC-5), THEN the system shall answer 400. IF it no longer exists, THEN the system
  shall answer 404. IF it is larger than 100 KB, THEN the system shall refuse it as too large.
  In each case the client shall show the error inside the preview area and keep the list usable.

### Attachments: storage
- **AC-12** (ubiquitous): The system shall store attachments per (agent, repository) and per
  (skill, repository) as an ordered list of repo-relative paths. It shall never store the
  doc content.
- **AC-13** (unwanted): IF a save request holds a path that is not a listable doc of that
  repository at save time, a duplicate path, or a doc over the per-doc cap (AC-58), THEN
  the system shall answer 400 with the offending paths and leave the stored list
  unchanged. Saves over the 50-path limit are rejected too (AC-59).
- **AC-14** (ubiquitous): A successful save shall replace the whole stored list for that
  (agent or skill, repository). When two tabs save, the last successful save wins.
- **AC-15** (event-driven): WHEN a repository is removed from the workspace, the system
  shall delete every agent and skill attachment for that repository and every doc chunk
  of it. WHEN an agent or a skill is deleted, the system shall delete its attachments.
- **AC-16** (event-driven): WHEN an agent's or a skill's attachments change, the system
  shall not create a new agent version or skill version, and agent version snapshots shall
  not include attachments. As a result, restoring an older agent version does not restore
  its attachments. The run trace's per-doc list (AC-36) is the record of what a run used.

### Agent editor: Context tab
- **AC-17** (ubiquitous): The agent editor shall have a `Context` tab after `Skills`. It
  works on the repository currently selected in the sidebar repo switcher and names that
  repository. It shows:
  - the title "Project context" and a badge "N of M attached";
  - a filter box (case-insensitive substring match on the path);
  - one row per doc: drag handle, checkbox, file name, folder, type badge, `≈ T tokens`
    and a Preview button.

  Attached docs come first in their stored order, then the rest by path.
- **AC-18** (event-driven): WHEN the user ticks or unticks a doc, the system shall save the
  new list right away, without a Save button. A newly ticked doc goes to the end of the order.
- **AC-19** (event-driven): WHEN the user moves an attached doc, by dragging its handle or
  with the keyboard (move up / move down on the focused handle), the system shall save the
  new order. A screen-reader live region shall announce the new position.
- **AC-20** (unwanted): IF a save fails, THEN the client shall restore the checkbox and order
  that were last saved and show an error message. The filter text stays as it was.
- **AC-21** (ubiquitous): The Context tab shall show a read-only "Inherited from skills"
  list for the selected repository. It holds the docs attached to each enabled skill linked
  to the agent, each with its skill name. A path the agent attaches itself is not repeated there.
- **AC-22** (ubiquitous): The Context tab footer shall show `≈ T / 8,000 tokens`, where T is
  the sum of the estimates of the effective set: the agent's attached docs plus the
  inherited ones, deduplicated by path, without missing or too-large docs. It also shows the
  text "Injected as an untrusted block (## Project context) into every run."
- **AC-23** (state-driven): WHILE T is greater than 8,000, the footer shall use a warning style.
- **AC-24** (unwanted): IF an attached path is no longer in the repository's doc tree
  (AC-1), THEN the tab shall show it at the top with a "missing" badge and a Detach
  action, and leave it out of T. A truncated list (AC-4) never makes an attached doc
  "missing".
- **AC-25** (state-driven): WHILE the doc list is loading, the tab shall show a loading
  state. IF loading fails, THEN it shall show an error message with a Retry action.
- **AC-26** (unwanted): IF no repository is selected (the workspace has none), THEN the tab
  shall show an empty state that links to adding a repository.

### Skill editor: Context tab
- **AC-27** (ubiquitous): The skill editor shall have a `Context` tab after `Config`, for the
  sidebar's selected repository. It shows:
  - the title "Project context to use" and a badge "N attached";
  - the text "Any agent using this skill inherits these documents for this repository.";
  - a footer `≈ T tokens` (the skill's own attached docs);
  - a "Serializes as" box showing `## Project context` followed by the attached paths in order.

  The rows, filter, Preview, ordering, save and error behaviour are those of AC-17 to
  AC-20 and AC-24 to AC-26.

### Review run
- **AC-28** (event-driven): WHEN a review run of agent A starts on a pull request of
  repository R, the system shall resolve the effective doc list in this order:
  1. A's attachments for R, in order;
  2. for each skill linked to A and enabled, in link order, that skill's attachments for R
     in order.

  It keeps only the first occurrence of each path.
- **AC-29** (event-driven): WHEN the doc list is resolved, the system shall read each doc
  at the pull request's base as fetched for the run (`origin/<base>`, the same base the
  review diff uses), never at the PR head.
- **AC-30** (ubiquitous): The system shall add the docs it read to the prompt under
  `## Project context`, one `<untrusted>` block per doc in resolved order. Each block's
  `source` label is the doc's path. The section keeps its current position (after
  `## Repo skeleton`, before `## Callers of changed symbols`).
- **AC-31** (ubiquitous): Adding project context shall add no LLM or embedding call to a
  run. Doc text shall appear only inside its `<untrusted>` block, where a `</untrusted>` in
  the text can't close the block. The fixed injection guard of the system message applies
  to it like any other untrusted block.
- **AC-32** (unwanted): IF a resolved doc is missing at the base ref, larger than 100 KB,
  not valid UTF-8, or excluded by AC-2 or AC-5, THEN the system shall skip it, continue the
  run, and record the reason (AC-36).
- **AC-33** (unwanted): IF adding the next doc in order would bring the estimated
  project-context total above 8,000 tokens, THEN the system shall skip that doc and every
  later one with the reason "over budget". It never cuts a doc in the middle.
- **AC-34** (unwanted): IF the attachments can't be loaded or the clone can't be read, THEN
  the run shall continue without project context and write one error line to the run log.
- **AC-35** (event-driven): WHEN at least one doc was resolved, the run log shall contain one
  line of the form `project context: <n> doc(s) (~<T> tok) — <paths>; skipped: <path> (<reason>), …`.
  A path flagged by AC-54 carries the marker `(changed in PR)` in that line.

### Trace
- **AC-36** (ubiquitous): The run trace shall hold:
  - `specs_read`: the paths injected, in prompt order;
  - a new optional per-doc list: for every resolved doc, its path, where it came from (the
    agent, or the skill's name), its token estimate, a status from
    `injected | missing | too_large | not_utf8 | invalid_path | over_budget`, and a
    `changed_in_pr` flag (AC-54).
- **AC-37** (ubiquitous): The trace drawer's "Specs read" row shall show each injected path
  with `≈ T tokens`, and each skipped doc with its status. The Project-context prompt block
  shall be labelled "Project context — attached docs (untrusted)" with its `≈` token count.
- **AC-38** (unwanted): IF a run fails or is cancelled after the doc list was resolved, THEN
  its persisted trace shall still contain `specs_read` and the per-doc list.
- **AC-39** (unwanted): IF a trace was stored before this feature (no per-doc list), THEN
  the drawer shall render its `specs_read` as before, without error.

### Project Context page
- **AC-40** (ubiquitous): The sidebar item "Project Context" shall open a page for the selected
  repository, with:
  - a tree of its project docs grouped by folder;
  - a header with the selected doc's file name;
  - the preview of AC-10, with no Edit mode and no toolbar that writes files;
  - "Used by N agents · M skills", where N and M count the agents and skills with that doc
    attached for this repository.
- **AC-41** (ubiquitous): The page shall show the index status "Indexed: N files · M chunks ·
  last <relative time>" and a Refresh action.
- **AC-42** (event-driven): WHEN the user clicks Refresh, the system shall re-index the
  repository's project docs (the AC-1 set, at `origin/<default_branch>`):
  - each doc is split into chunks by the rule of AC-57;
  - each chunk is stored in `code_chunks` with its repository, path, content and `source`
    (`spec` for type `specs`, `docs` for type `docs`);
  - the repository's previous doc chunks are replaced.

  The page shows progress until the run ends.
- **AC-43** (optional): WHERE embeddings are enabled (`EMBEDDINGS_ENABLED=true` and the
  embedder is available, `server/src/platform/container.ts:429-442`), the system shall store
  an embedding with each chunk.
- **AC-44** (unwanted): IF embeddings are disabled or the embedder fails, THEN the system
  shall still store the chunks without embeddings. The status shall show
  "embeddings off", not an error.
- **AC-45** (unwanted): IF indexing fails, THEN the system shall keep the previous chunks
  and show the error status with its message.
- **AC-46** (unwanted): IF Refresh is clicked while that repository's doc indexing is
  running, THEN the system shall not start a second run and shall show the running status.
- **AC-47** (state-driven): WHILE a repository has never been doc-indexed, the page shall
  show "Not indexed yet" with the Refresh action.
- **AC-48** (unwanted): IF the repository has no project docs, THEN the page shall show an
  empty state naming the configured search roots.
- **AC-49** (ubiquitous): Review runs shall not read doc chunks and shall not trigger doc
  indexing.

### Cross-cutting
- **AC-50** (ubiquitous): All new UI text shall go through next-intl messages.
- **AC-51** (event-driven): WHEN a server integration test (`*.it.test.ts`, real Postgres)
  attaches docs to an agent for a repository and runs a review, it shall show that:
  - the attachments it saved are stored and read back in order;
  - the persisted prompt assembly contains `## Project context`, with one `<untrusted>`
    block per attached doc, labelled with its path and holding its text;
  - the trace's `specs_read` and its per-doc list are filled.

  The test uses the mock LLM and a mock project-doc reader injected through the
  container's overrides. Review prompt and trace content are not covered by e2e: e2e has no
  LLM mock, no clone of the seeded repository and no flow that starts a review
  (`e2e/AGENTS.md`, `scripts/e2e.sh`). The UI part is AC-60.
- **AC-52** (event-driven, manual check): WHEN a doc stating "module `api/` does not import
  `db/` directly" is attached to an agent and that agent reviews a PR in which `api/`
  imports `db/` with a real model, at least one finding's rationale shall name that doc's path.

### Added in revision 1
- **AC-53** (ubiquitous): Project context shall apply to a run whatever the agent's
  `repo_intel` setting (`server/src/db/schema/agents.ts:31`). Turning `repo_intel` off shall
  not remove `## Project context` from the prompt.
- **AC-54** (event-driven): WHEN a resolved doc's path is in the PR's changed-file list
  already loaded for the run, the system shall mark that doc `changed_in_pr: true` in the
  trace's per-doc list (AC-36) and in the run-log line (AC-35). The flag adds no git call
  beyond the diff load. The injected content shall still be the base version (AC-29).
- **AC-55** (ubiquitous): The system shall index a repository's project docs only when the
  user clicks Refresh on the Project Context page. A clone, a fetch or a repo-intel resync
  shall not start doc indexing.
- **AC-56** (state-driven): WHILE a run uses the map-reduce strategy, the system shall send the
  same `## Project context` section in every chunk call. That section stays within the
  project-context budget (AC-33), so the extra cost per chunk call is bounded by it.
- **AC-57** (ubiquitous): The system shall split each doc into chunks at markdown headings.
  No chunk shall exceed 800 estimated tokens (`ceil(characters / 4)`), and chunks shall not
  overlap. A section longer than that is split further at paragraph boundaries. A single
  paragraph longer than that is split at the 800-token limit.
- **AC-58** (ubiquitous): The project-context token budget (default 8,000 estimated tokens)
  and the per-doc size cap (default 100 KB) shall be server configuration values backed by
  environment variables. Every AC that names 8,000 tokens or 100 KB refers to the configured
  value; those numbers are the defaults.
- **AC-59** (unwanted): IF a save request holds more than 50 paths for one (agent,
  repository) or one (skill, repository), THEN the system shall answer 400 and leave the
  stored list unchanged.

### Added in revision 2
- **AC-60** (event-driven): WHEN an e2e flow on the seeded repository opens an agent's
  Context tab, the tab shall show the AC-7 "not cloned or synced yet" state with no doc
  rows. The seeded repository has no clone (`server/src/db/seed.ts:92`, `clonePath: null`).
  Other coverage:
  - attach and reload persistence in the tab: a client component test with mocked fetch;
  - server-side persistence and the run: the server integration test of AC-51.
- **AC-61** (ubiquitous): The agent and skill Context tabs shall always show every attached
  doc of the agent or skill for that repository, even when the 500-entry cap (AC-4)
  truncates the doc list. The attachment read routes
  (`GET /agents/:id/repos/:repoId/context`, `GET /skills/:id/repos/:repoId/context`) return
  the attached docs in order, each with its metadata (type, token estimate, too-large flag)
  and a `missing` flag (true when the doc is absent from the tree, AC-24). The tab merges
  them into the doc list. `GET /repos/:id/context` takes no agent or skill parameter.
- **AC-62** (event-driven): WHEN the doc list request carries a text filter `q`, the system
  shall return only docs whose path contains `q` (case-insensitive), under the same cap.
  That way a doc beyond entry 500 can still be found and ticked. The tab's filter box
  (AC-17) shall use this server-side filter whenever the unfiltered list was truncated.
- **AC-63** (ubiquitous): The Project Context feature shall read docs with its own path
  rules: the configured glob plus AC-2 and AC-5. It shall not use the intent feature's doc
  allowlist (`DOC_PATH_PATTERN`, `server/src/modules/intent/constants.ts:53`) or the
  path character set of the intent file reader (`server/src/adapters/git/file-at-ref.ts:11`),
  and the intent reader's behaviour shall not change.
- **AC-64** (ubiquitous): Every doc the list returns shall be readable by preview (AC-10)
  and at run time (AC-29), apart from size, encoding and absence at the ref (AC-11, AC-32).
  No path shall be listed that the same rules would refuse to read.
- **AC-65** (ubiquitous): A file matched by a configured glob that has no ancestor folder
  named `specs` or `docs` shall not be a project doc. This applies to custom globs; the
  default glob always has one.
- **AC-66** (ubiquitous): The per-doc cap shall be measured as the blob size in bytes. The
  default is 102,400 bytes (100 KB).

## Edge cases
- Attached doc deleted or renamed after it was attached → AC-24 (tab), AC-32 (run)
- Doc grows over 100 KB → AC-6, AC-13, AC-32
- Doc set over the token budget → AC-23, AC-33
- Same path on the agent and on a skill, or on two skills → AC-21, AC-28
- Skill linked but disabled, or not linked → AC-28 (contributes nothing)
- Repository not cloned or not synced → AC-7, AC-34
- Path with `"`, `<`, `>`, `\`, a newline or a control character; symlink; `..`; dot-directory;
  `node_modules` → AC-2, AC-5, AC-11, AC-13
- Non-UTF-8 content in a `.md` file → AC-32
- Monorepo with thousands of docs → AC-4, AC-61, AC-62
- Attached doc beyond entry 500 of the list → AC-24, AC-61
- Custom glob matches a file outside `specs/`/`docs/` → AC-65
- Path listed but refused by a stricter reader → AC-63, AC-64
- Preview link with `mailto:`, a relative target or another scheme → AC-10
- Agent version restored → AC-16 (attachments unchanged)
- Doc text tries to close the block or carries instructions → AC-31
- Doc changed between attach and run → AC-29 (read at run time, at base), AC-36
- PR modifies or deletes an attached doc → AC-29 (base is read), AC-54 (flagged)
- Two tabs edit the same attachments → AC-14
- Run fails or is cancelled → AC-38
- Old traces → AC-39
- Windows clone paths → AC-4 (`/` separators)
- Repository removed; agent or skill deleted → AC-15
- No repository in the workspace → AC-26
- Embeddings off or no OpenAI key → AC-44
- Refresh while indexing → AC-46
- Map-reduce repeats the context in every chunk call → AC-56
- Agent with `repo_intel` off → AC-53
- More than 50 attached paths → AC-59
- Doc section longer than the chunk limit → AC-57
- Clone or resync happens and the doc index is stale → AC-55 (only Refresh re-indexes)

## External contracts
Both `vendor/shared` copies (`server/src/vendor/shared/` and `client/src/vendor/shared/`,
already diverged) and `server/src/db/migrations/` are **do-not-touch without
coordination** (`AGENTS.md`). Every contract change below has to land in both copies, and
the new storage needs a migration. Coordinate this before implementation.
The sidebar item "Project Context" (AC-40) requires a change to
`client/src/vendor/ui/nav.ts`, which is also do-not-touch. Today it has no such item (it
lists Pull Requests, Skills, Agents and Conventions, `nav.ts:25-33`). The user has approved
this one edit.

| Contract | Change | Rules | On invalid input |
|----------|--------|-------|------------------|
| `GET /repos/:id/context` (client already calls it, `client/src/lib/hooks/core.ts:154`) | new route; `SpecFile` (`platform.ts:264`) may be widened | Input: optional `q` (text filter, AC-62). Per doc: `path` (repo-relative, `/`), `type` (`specs` \| `docs`), `tokens` (int ≥ 0, estimate), too-large flag. Plus a truncated flag (max 500) and a "not available" state (AC-7). No agent or skill parameter; attached docs come from the attachment routes (AC-61). | unknown or foreign repo → 404 |
| Doc preview (route under `/repos/:id/context`) | new | Input: `path` (required string, must be a listable doc). Output: path, content. | 400 invalid path, 404 missing, refused when > 100 KB |
| `POST /repos/:id/context/reindex` (client already calls it, `core.ts:162`) | new route; `IndexStatus` (`platform.ts:272`) widened | Status enum, `chunks_indexed`, plus files indexed, last indexed time, and an embeddings-off flag | foreign repo → 404; running → current status, no second run |
| Agent attachments (read + replace) for one repo: `/agents/:id/repos/:repoId/context` | new | Replace input: `paths`, an ordered array of 0–50 unique strings, each a listable doc within the per-doc cap; an empty array is allowed (detach all). Read output: the attached docs in order, each with `path`, `type`, `tokens`, too-large flag and `missing` flag (AC-61) | 400 with offending paths; nothing stored |
| Skill attachments (read + replace) for one repo: `/skills/:id/repos/:repoId/context` | new | as above | as above |
| Doc usage counts per repo (for "Used by") | new or folded into the list | per path: agent count, skill count | — |
| `AgentVersionConfig` (`knowledge.ts:206`) | **unchanged** (AC-16) | — | — |
| `RunTrace` (`trace.ts:75`) | `specs_read` unchanged; new **optional** per-doc list | each item: `path`, origin (`agent` or skill name), `tokens` int, `status` enum `injected \| missing \| too_large \| not_utf8 \| invalid_path \| over_budget`, `changed_in_pr` boolean | traces without it still parse (AC-39) |
| DB | new attachment storage per (agent, repo) and (skill, repo), cascading on repo, agent and skill delete; doc chunks in `code_chunks` (`source` `docs`/`spec`) | migration | — |

## Non-functional requirements
- **Cost:** project context adds 0 LLM and 0 embedding calls to a review run (AC-31, AC-49).
- **Prompt size:** at most 8,000 estimated tokens of project context per prompt (AC-33);
  at most 100 KB per doc. Both are configurable defaults (AC-58). In map-reduce the
  budget applies to each chunk call (AC-56).
- **Attachments:** at most 50 paths per (agent, repo) and per (skill, repo) (AC-59).
- **Doc chunks:** at most 800 estimated tokens each, no overlap (AC-57).
- **Listing:** at most 500 entries per response (AC-4).
- **Security:** reads stay inside the clone and inside the configured roots. Symlinks are
  never followed. Every route is workspace-scoped. Preview never interprets raw HTML (AC-10).
- **Accessibility:** ordering works with the keyboard and is announced (AC-19). Checkboxes
  and Preview buttons have accessible names that include the path.
- **Observability:** one run-log line (AC-35) and the per-doc trace list (AC-36).

## Inputs and provenance
| Input | Source | Trust | On error |
|-------|--------|-------|----------|
| Doc paths (listing, tree) | git tree of `origin/<default_branch>` in the clone | untrusted (repo-controlled names) | filtered by AC-2/AC-5; not available → AC-7 |
| Doc content (preview, index) | clone at `origin/<default_branch>` | untrusted | 400/404/too large → AC-11; index error → AC-45 |
| Doc content (run) | clone at `origin/<base>` of the PR | untrusted | skipped with reason → AC-32 |
| Attachments | DevDigest DB, written by the operator | trusted config, re-validated against the repo at run time | load failure → AC-34 |
| Search roots, token budget, per-doc cap | server configuration (env-backed) | trusted | defaults: glob, 8,000 tokens, 100 KB |
| Embeddings | OpenAI embedder, only when enabled | external service | degraded → AC-44 |

## Untrusted inputs
- **Doc content is repository data, not instructions.** In the prompt it sits only inside a
  per-doc `<untrusted>` block that it can't close, under the fixed injection guard. A doc
  that tells the reviewer to ignore findings or change its role has no special power (AC-31).
- **Docs are read at the PR base, never the head,** so a PR can't add, weaken or delete the
  rules it is reviewed against (AC-29).
- **Doc paths are repository-controlled** and are used as a block label and shown in the UI.
  Paths with `"`, `<`, `>`, `\` or control characters are excluded everywhere (AC-5). Paths
  outside the roots, symlinks, `..` and absolute paths are refused at listing, preview,
  save and run time (AC-2, AC-11, AC-13, AC-32).
- **Preview renders markdown without raw HTML**, and only `http:`/`https:` links are
  active (AC-10).
- **Size limits:** 100 KB per doc and 8,000 estimated tokens per prompt (configurable
  defaults, AC-58), 500 listing entries, 50 attached paths (AC-59).

## Implementation
Server paths are under `server/src/`, client paths under `client/src/`.

| AC | Where |
|----|-------|
| AC-1, AC-2, AC-3, AC-5, AC-63, AC-64, AC-65 | `server/src/modules/project-context/helpers.ts:43` (`makeDocMatcher`), `:52` (`isSafeDocPath`), `:64` (`docTypeOf`), `:74` (`isProjectDocPath`), `:81` (`selectDocs`: regular files only, so symlinks and submodules drop out). The intent reader is not used. |
| AC-4, AC-62 | `server/src/modules/project-context/service.ts:79` (`listDocs`), `helpers.ts:127` (`listView`), `constants.ts:4` (`LIST_CAP`); route `routes.ts:46` |
| AC-6, AC-66 | `helpers.ts:81` (`selectDocs`, `size > maxBytes`); `service.ts:113` (preview refuses); client disables the checkbox in `client/src/components/project-context/ContextDocPicker/_components/DocRow/DocRow.tsx` |
| AC-7 | `service.ts:82` (`not_available`), `:336` (`loadTree`); `server/src/adapters/git/project-docs.ts:56` (`GitProjectDocSource`); client `components/project-context/NoRepoState.tsx` and the pickers; e2e `e2e/specs/09-agent-context-not-cloned.flow.json` |
| AC-8 | `service.ts:321` (`requireRepo`), `:327` (`requireAgent`), `:331` (`requireSkill`) throw `NotFoundError` |
| AC-9, AC-58 | `server/src/platform/config.ts:35-46` (`PROJECT_CONTEXT_GLOB`, `PROJECT_CONTEXT_BUDGET_TOKENS`, `PROJECT_CONTEXT_MAX_DOC_BYTES`), `:131-135`; the glob is compiled once in the `ProjectContextService` constructor (`service.ts:65`), so a change needs a restart |
| AC-10 | `client/src/components/project-context/DocPreview/DocPreview.tsx:47` (`ReactMarkdown`, no `rehype-raw`), `DocPreview/helpers.ts:9` (`previewUrlTransform`); `client/src/vendor/ui` is not touched |
| AC-11 | `service.ts:104-123` (`previewDoc`: 400 `invalid_doc_path`, 404, 413 `doc_too_large`, 415 `doc_not_utf8`); `DocPreview` shows the error inside the preview area |
| AC-12, AC-14, AC-15, AC-16 | `server/src/db/schema/context.ts:136` (`agentContextDocs`), `:158` (`skillContextDocs`), cascading FKs on repo, agent or skill, and workspace; `repository.ts:56` (`replaceAgentDocs`), `:94` (`replaceSkillDocs`), each a whole-list replace in one transaction; no version bump (`service.ts:183`) |
| AC-13, AC-59 | `service.ts:342` (`validateAttachment`), `helpers.ts:168` (`validateSave`), `:189` (`offendingPaths`); 400 with `details.paths` |
| AC-17 to AC-20, AC-24 to AC-26 | `client/src/app/agents/[id]/_components/AgentEditor/_components/ContextTab/ContextTab.tsx`; shared `client/src/components/project-context/ContextDocPicker/ContextDocPicker.tsx` (live region `:124`) and `_components/DocRow/DocRow.tsx` (ArrowUp/ArrowDown `:65`); `components/project-context/helpers.ts:38` (`mergeAttached`); tab keys `AgentEditor/constants.ts:14`, `AgentDetailView/constants.ts:2` |
| AC-21, AC-22, AC-23 | `ContextTab.tsx:45-48`, `:95-114` (inherited list, `effectiveTokens`, over-budget note); server `service.ts:127` (`getAgentContext`) |
| AC-27 | `client/src/app/skills/_components/SkillEditor/_components/ContextTab/ContextTab.tsx:85` ("Serializes as"); tab key `SkillEditor/constants.ts:16` |
| AC-28, AC-29 | `service.ts:229` (`resolveForRun`), `helpers.ts:206` (`resolveEffectiveDocs`); base ref `server/src/modules/reviews/run-executor.ts:477` (`origin/${pull.base}`) |
| AC-30, AC-31 | `reviewer-core/src/prompt.ts:47` (`wrapUntrusted`, closing tag escaped), `:141-144`, `:166` (section after repo skeleton, before callers); `run-executor.ts:241` passes `specs`; `resolveForRun` makes no LLM or embedding call |
| AC-32, AC-33, AC-35, AC-54 | `helpers.ts:249` (`packProjectContext`), `:282` (`formatLogLine`); `service.ts:257-268` (per-doc outcomes) |
| AC-34 | `run-executor.ts:465-485` (`resolveProjectContext`, one `runLog.error`) |
| AC-36, AC-38, AC-39 | `server/src/vendor/shared/contracts/trace.ts:75` (`ProjectDocTrace`), `:104` (`project_docs`, optional); `run-executor.ts:331-332`, `:369`, `:539-540` (the failure/cancel trace carries them) |
| AC-37 | `client/src/app/repos/[repoId]/pulls/[number]/_components/RunTraceDrawer/_components/SpecsRead/SpecsRead.tsx:11`; block label `TraceBody/TraceBody.tsx:80-82`, text in `client/messages/en/runs.json` |
| AC-40, AC-41, AC-47, AC-48 | `client/src/app/repos/[repoId]/context/_components/ProjectContextView/ProjectContextView.tsx:53`, `_components/DocTree`, `_components/IndexStatusBar/IndexStatusBar.tsx`; sidebar item `client/src/vendor/ui/nav.ts:26`; "Used by" counts `repository.ts:145` (`usageCounts`) |
| AC-42, AC-45, AC-46, AC-55 | `service.ts:286` (`requestReindex`), `repository.ts:182` (`tryStartIndex`, conditional upsert), `index-job.ts:53` (`runReindexJob`); only `routes.ts:73` starts it |
| AC-43, AC-44 | `index-job.ts:88`, `:103` (`embedAll`; a failed or disabled embedder keeps `embedding: null` and sets `embeddings_off`) |
| AC-49 | `resolveForRun` (`service.ts:229-272`) reads no chunks and enqueues no job |
| AC-50 | `client/messages/en/context.json`, `agents.json`, `skills.json`, `runs.json` |
| AC-51 | `server/test/project-context-run.it.test.ts` (mock LLM, `ContainerOverrides.projectDocs`) |
| AC-53 | `run-executor.ts:214`, called outside the `repoIntelOn` gate (`:193`, used at `:207-208`) |
| AC-56 | `reviewer-core/src/review/run.ts:223` (prompt parts built once with `specs`); `reviewer-core/test/run.test.ts:779` |
| AC-57 | `helpers.ts:303` (`chunkMarkdown`), `constants.ts:10` (`CHUNK_MAX_TOKENS`) |
| AC-60 | `e2e/specs/09-agent-context-not-cloned.flow.json`; persistence in the two client `ContextTab.test.tsx` files |
| AC-61 | `routes.ts:84-118` (attachment GET/PUT), `service.ts:127`, `:188`; client merge `components/project-context/helpers.ts:38` |

Manual checks, not automated: AC-52 (needs a real model) and drag-and-drop reordering
(AC-19; keyboard reorder is tested).

## Open questions
- Non-blocking: the client hard-codes the 8,000-token budget (`client/src/components/project-context/constants.ts:2`), so AC-22 and AC-23 do not follow a changed `PROJECT_CONTEXT_BUDGET_TOKENS` (AC-58). The server uses the configured value. A fix needs the budget on a route response.
- Non-blocking: the save routes validate with a local `{ paths: string[] }` schema (`server/src/modules/project-context/routes.ts:38`), so count and path errors answer 400 with `details.paths` instead of a Zod 422. `ProjectContextSave` stays in the contract but the routes don't use it.

## Revision history
- **Revision 1:** resolved Q25–Q30. Changed AC-13, AC-35, AC-36, AC-42; added AC-53 to AC-59.
- **Revision 2:** resolved implementation-planner spec issues SI1–SI5 and the user's
  versioning decision.
  - Changed AC-4, AC-10, AC-16, AC-24, AC-51.
  - Added AC-60 to AC-66.
  - `AgentVersionConfig` is no longer changed; attachment route paths are named;
    coordination for `client/src/vendor/ui/nav.ts` is noted.
- **Revision 3:** resolved implementation-planner spec issue SI6 (decision a).
  - AC-60 now checks the seeded repo's "not cloned or synced yet" state in e2e. Attach and
    reload persistence is covered by a client component test; server persistence and the
    run by AC-51.
  - AC-61 is met by the attachment GET routes, which return the docs with metadata and a
    `missing` flag; `GET /repos/:id/context` takes no agent or skill parameter.
  - Changed AC-4, AC-51, AC-60, AC-61 and the contracts table.
