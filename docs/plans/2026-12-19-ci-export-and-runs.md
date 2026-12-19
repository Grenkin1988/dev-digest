# Development Plan: Export an agent to GitHub Actions and see its CI runs

Status: done
Run: 2026-12-19 `/sdd-run-lite` · fix rounds 1/2 · open: SI2 failed in the step 11 smoke check (follow-up), installations unique-index race, failed-fetch empty state (see the spec's *Implementation*)
Plan audit: ready for approval · 2026-12-19 · re-plans 0/2 (2 minor plan gaps found: Q31–Q33 added to Risks as resolved, one line-number fix; both fixed by the main session)

Spec: `specs/SPEC-05-ci-export-and-runs.md` (approved)
Execution mode: multi-agent, chosen by the user in review (to be run with `/sdd-run-lite`)

## Goal
A workspace user can:
- open a PR that adds one agent as a GitHub Actions review to a repository. It is one commit on `devdigest/ci` with the manifest, skills, an empty memory file, the bundled runner and a pinned workflow.
- see that agent's installations and its "Fail CI on" gate on a new agent CI tab.
- pull finished CI results into `agent_runs` (`source='ci'`, `pr_id` null) and list them on a new CI Runs page.

The runner adds `verdict`, `agent_id`, `repo` and `head_sha` to its artifact. The design is the smallest one that meets AC-1…AC-28.

## Context read
- `AGENTS.md`, `server/AGENTS.md`, `client/AGENTS.md`, `agent-runner/CLAUDE.md`, `agent-runner/README.md`. Points that apply:
  - modules are registered statically;
  - contracts are the route schemas;
  - adapters go through DI;
  - the client gets data only through `src/lib/hooks/*`, and all text goes through next-intl;
  - both `vendor/shared` copies diverge;
  - the runner reads env directly and keeps the `groundFindings` gate and the deterministic verdict.
- `server/INSIGHTS.md`, top 3:
  1. The PR feed and PR cost queries don't filter `source`, so CI rows must keep `pr_id` null (`:48`).
  2. A route test that calls `getContext` needs `overrides: { auth: fakeAuth }` (`:57`).
  3. Working copies may be CRLF; edit with the Edit tool, not scripted `\n` replaces (`:52`, `:59`).
- `client/INSIGHTS.md`, top 3:
  1. Kit `FormField`/`Textarea`/`SelectInput` don't wire labels; use a native element with `aria-label` (`:47`).
  2. Use `Badge`, not `Chip`, for read-only labels such as the "Outdated" badge (`:40`).
  3. `IconBtn` has no `disabled` prop; use `Button kind="tertiary"` (`:51`).
- `agent-runner/insights/INSIGHTS.md`, top 3:
  1. ncc inlines reviewer-core and shared into a bundle with no imports (`:9`).
  2. `reviewer-core` needs its own `pnpm install` before agent-runner typecheck or build (`:13`).
  3. Narrow `RunCiResult` on `artifact === null` (`:27`).
- `server/specs/README.md:15`, `client/specs/README.md:15`, `specs/README.md:18`: SPEC-05 pointer rows already exist. No other spec conflicts.
- Design JSX (N12 / N13 / CITab) was used for layout. Where the design's workflow text (`runner.mjs`, `--fail-on`) differs from the spec, AC-12 wins.

## Review outcomes
| Id | Outcome | Effect on the plan |
|----|---------|--------------------|
| SI1 | waived by user: edit approved | `client/src/vendor/ui/nav.ts` is in do-not-touch item 5 (step 12) |
| SI2 | open (non-blocking), kept as a Risk | Step 11 runs the bundle smoke check. If it fails, the follow-up adds `.devdigest/runner/package.json` |
| Spec Q31 | keep the edit, no confirmation | Step 16: the wizard holds a `workflowEdited` flag |
| Spec Q32 | no installation and a generic error; a retry resets the branch per AC-17 | Step 7: the installation is written only after the PR is opened or found |
| Spec Q33 | all four values | Step 15 reuses `CI_FAIL_ON_VALUES` and the `agents` `ciFailOnOptions` labels |
| Spec Q34 | pre-check through `x-oauth-scopes` when the header is present; otherwise the generic error | Steps 3 and 7 (`tokenScopes`); manual check by the user |
| Decision a | build locally, don't commit | Steps 6 and 17, plus the user build in step 11 |
| Decision b | slug rule (NFKD, `[a-z0-9-]`, ≤60 chars, fallback, `-2`/`-3` suffixes) | Step 5 |
| Decision c | `getDefaultBranch`, `tokenScopes`, `listWorkflowRuns`, `readRunArtifact`, plus `resetToBase` | Step 3 |
| Review Q1 | `status='done'` | Step 7 |
| Review Q2 | (a) the main session looks the SHAs up with `gh api` | Step 2 |
| Review Q3 | (a) `fflate` on the client | Gate step 1, step 16 |
| Review Q4 | `yaml@2.6.1` in server | Gate step 1, steps 5 and 7 |
| Review Q5 | `ran_at` = run `run_started_at`, falling back to `created_at` | Steps 3 and 5 |
| Review Q6 | no e2e flow | None |
| IMP1 | accepted | Step 5 `parseRepo` lowercases the repo |
| IMP2 | accepted | Steps 6–7: the one-per-repo check happens in the service |
| IMP3 | accepted | Step 7 skips known run ids; step 6 inserts with `onConflictDoNothing` |
| IMP4 | accepted | Step 5 workflow template |
| IMP5 | accepted | Step 13 shared `ci-runs-table` |
| IMP6 | accepted | Step 17 `.gitignore` cleanup |

## Scope
| Path | New / modify | Why |
|------|--------------|-----|
| `server/package.json`, `server/pnpm-lock.yaml` | modify (user) | add `yaml@2.6.1` |
| `client/package.json`, `client/pnpm-lock.yaml` | modify (user) | add `fflate@0.8.2` |
| `server/src/vendor/shared/contracts/eval-ci.ts` | modify (do-not-touch, approved) | contract changes, item 1 |
| `server/src/vendor/shared/adapters.ts` | modify (do-not-touch, approved) | GitHub port, item 2 |
| `server/src/adapters/github/octokit.ts` | modify | implement the 4 new methods and `resetToBase` |
| `server/src/adapters/mocks.ts` | modify | `MockGitHubClient` methods; `FakeRunnerBundle` |
| `server/src/db/schema/runs.ts` | modify | new `agent_runs` columns and unique index |
| `server/src/db/schema/ci.ts` | modify | new `ci_installations` columns |
| `server/src/db/migrations/0016_<generated>.sql`, `meta/0016_snapshot.json`, `meta/_journal.json` | new / modify (do-not-touch, approved; generated) | item 4 |
| `server/src/modules/ci/constants.ts` | new | file paths, branch, limits, error codes, action SHAs |
| `server/src/modules/ci/helpers.ts` | new | slug, repo parse, manifest, file list, artifact → row, run-url check |
| `server/src/modules/ci/workflow.ts` | new | pure workflow generator |
| `server/src/modules/ci/ports.ts` | new | `CiStore`, `RunnerBundleSource` |
| `server/src/modules/ci/repository.ts` | new | Drizzle `CiStore` |
| `server/src/modules/ci/service.ts` | new | `CiService` (export, installations, ingest, list) |
| `server/src/modules/ci/routes.ts` | new | 4 routes |
| `server/src/modules/index.ts` | modify | register `ci` |
| `server/src/adapters/ci-runner/fs-bundle.ts` | new | reads `agent-runner/dist/index.js` |
| `server/src/platform/config.ts` | modify | `runnerBundlePath` (derived, no env var) |
| `server/src/platform/container.ts` | modify | `ciService` getter, `ContainerOverrides.ciService` / `runnerBundle` |
| `agent-runner/src/context.ts` | modify | `headSha` from the event payload |
| `agent-runner/src/artifact.ts` | modify | 4 optional fields |
| `agent-runner/src/run.ts` | modify | pass verdict, agent_id, repo, head_sha |
| `client/src/vendor/shared/contracts/eval-ci.ts` | modify (do-not-touch, approved) | item 3 |
| `client/src/vendor/ui/nav.ts` | modify (do-not-touch, approved) | item 5 |
| `client/src/lib/hooks/keys.ts` | modify | `ciKeys` |
| `client/src/lib/hooks/ci.ts` | new | CI queries and mutations |
| `client/messages/en/ci.json` | modify | new keys (tab, wizard, errors, table) |
| `client/messages/en/agents.json` | modify | `editor.tabs.ci` |
| `client/src/components/ci-runs-table/CiRunsTable.tsx`, `helpers.ts`, `index.ts` | new | shared runs table |
| `client/src/app/ci-runs/page.tsx` | new | route |
| `client/src/app/ci-runs/_components/CiRunsView/CiRunsView.tsx`, `index.ts`, `styles.ts` | new | CI Runs screen |
| `client/src/app/agents/[id]/_components/AgentEditor/constants.ts`, `AgentEditor.tsx` | modify | CI tab |
| `client/src/app/agents/[id]/_components/AgentEditor/_components/CiTab/CiTab.tsx`, `helpers.ts`, `index.ts`, `styles.ts` | new | CI tab |
| `client/src/app/agents/[id]/_components/AgentEditor/_components/CiTab/_components/ExportWizard/ExportWizard.tsx`, `helpers.ts`, `constants.ts`, `index.ts`, `styles.ts` | new | wizard |
| `.gitignore` | modify (main session) | remove the stale lines 3-6 |
| `agent-runner/README.md`, `README.md` (root), `server/README.md` | modify (main session) | build steps, API map |
| Tests (see the *Tests* table) | new / modify | — |

## Out of scope
- Everything in the spec's Non-goals: N11; non-GHA targets (shown disabled); filters, pagination, auto-refresh, severity split and Trace; runs without a valid artifact; installation lifecycle; "Update CI config"; deleting stale branch files; more than one agent per repo; non-OpenRouter agents; zip-path installations; workflow lint beyond YAML parse; memory; studio parity; fork PRs; Settings changes; setting secrets; the legacy `ci_runs` table.
- The multi-run service and the PR feed, which are not touched (`run.repo.ts:58`, `:108`).
- The security review (`/security-review`) and `/pr-self-review`; both come later.
- Follow-ups (accepted):
  - build the runner in `scripts/dev.sh` or CI, plus a check that `dist/` is fresh;
  - workflow-permission detection for fine-grained tokens;
  - e2e flows for the wizard and ingest (need a GitHub mock);
  - `.devdigest/runner/package.json` if the SI2 smoke check fails;
  - a per-workspace unique `github_run_id`;
  - committing `dist/` for distribution.

## UI & API map
```
Agent editor ─ tabs: Config | Skills | Context | Evals | [CI]
┌ CI tab ───────────────────────────────────────────────────────────┐
│ Continuous Integration                          [+ Add to CI]      │
│ Fail CI on: [Block on critical (recommended) ▾]  (4 options)       │
│ ─ Installations ──────────────────────────────────────────────────  │
│ acme/payments-api · GitHub Actions · pr_open · v3 [Outdated] PR ↗  │
│   (empty: "Not in CI yet" + [Add to CI])                           │
│ ─ Recent CI runs (20) ─ shared CiRunsTable ──────────────────────── │
└────────────────────────────────────────────────────────────────────┘
┌ Export to CI (modal) ─ ① Target ② Preview ③ Configure ④ Install ──┐
│ ① (•) GitHub Actions [recommended]  ( ) CircleCI  coming soon (dis)│
│     ( ) Jenkins coming soon (dis)   ( ) Generic CLI coming soon    │
│ ② FILES TO CREATE                 │ <contents of selected file>    │
│   .devdigest/agents/<a>.yaml      │ (workflow: editable textarea;  │
│   .devdigest/skills/<s>.md …      │  runner: name only, no body)   │
│   .devdigest/memory.jsonl         │                                │
│   .devdigest/runner/index.js      │                                │
│   .github/workflows/devdigest-review.yml  [editable]               │
│ ③ Trigger: [x] opened [x] synchronize (locked)  [ ] reopened       │
│   Post results as: (•) GitHub review [rec] ( ) PR comment ( ) None │
│   Hint: blocking merges = "Fail CI on" + required status check     │
│ ④ Target repository [owner/name____]                               │
│   (•) Open a PR with these files [rec]   ( ) Copy files as a zip   │
│   Note: add OPENROUTER_API_KEY to Actions secrets                  │
│   Note: studio token needs `repo` + `workflow` scopes              │
│   <named error banner> / success: PR link ↗                        │
│                                      [Back]  [Continue | Install]  │
└────────────────────────────────────────────────────────────────────┘
Sidebar: SKILLS LAB … Eval Dashboard · [CI Runs] → /ci-runs
┌ CI Runs ──────────────────────────────────────────── [⟳ Refresh] ┐
│ ⚠ Could not read: acme/x, acme/y            (only when some failed) │
│ Time | PR | Repo | Agent | Verdict | Findings | Cost | Dur. | Run ↗ │
│ …latest 50, newest first; cost "—" if null; "deleted agent"       │
│ (empty: "No CI runs yet" + body from ci.json:3-4)                 │
└────────────────────────────────────────────────────────────────────┘
```

| Method | Route | What it does, in plain words |
|--------|-------|------------------------------|
| POST | `/agents/:id/export-ci` | `action:'files'`: builds the file set (manifest, skills, empty memory, runner, workflow) with no side effects. `action:'open_pr'`: commits those files to `devdigest/ci` in the repo, opens or reuses the PR and records the installation |
| GET | `/agents/:id/ci-installations` | Lists where this agent is installed (repo, status, exported version, PR link) |
| GET | `/ci/runs` | Lists ingested CI runs, newest first: 50, or 20 with `agent_id` |
| POST | `/ci/runs/refresh` | Reads the newest 30 workflow runs per installation from GitHub, stores new valid results, and reports how many are new and which repos failed |

## Constraints
- Do-not-touch edits are limited to exactly the five items below, inside the gate step 0. Source: `AGENTS.md` Do-not-touch; user approval 2026-12-19.
  1. `server/src/vendor/shared/contracts/eval-ci.ts`:
     - `CiExportInput`: `repo` optional, regex `^[A-Za-z0-9][A-Za-z0-9-]{0,38}/[A-Za-z0-9._-]{1,100}$`; `triggers` = `z.array(z.enum(['opened','synchronize','reopened'])).default(['opened','synchronize'])`; new `workflow: z.string().max(65536).optional()`; `base` removed.
     - `CiInstallation`: `+ status: z.enum(['pr_open'])`, `exported_version: int`, `pr_url: string | null`.
     - `CiExport`: `installation` becomes nullable.
     - `CiRun`: `+ repo: string | null`, `verdict: Verdict | null`, `agent_id: string | null`.
     - `CiResultArtifact`: `+ verdict?: Verdict`, `agent_id?`, `repo?`, `head_sha?` (all `.optional()`).
     - `AgentManifest`: `+ agent_id: z.string().optional()`.
     - new `CiRefreshResult = { new_runs: int, failed_repos: string[] }`.
  2. `server/src/vendor/shared/adapters.ts`:
     - `GitHubClient` gets `getDefaultBranch(repo): Promise<string>`, `tokenScopes(): Promise<string[] | null>`, `listWorkflowRuns(repo, workflowFile: string, limit: number): Promise<WorkflowRunMeta[]>` and `readRunArtifact(repo, runId: number, artifactName: string, fileName: string, maxBytes: number): Promise<string | null>`.
     - new `WorkflowRunMeta { id: number; url: string; startedAt: string; prNumber: number | null }`.
     - `CommitFilesPayload.resetToBase?: boolean`.
  3. `client/src/vendor/shared/contracts/eval-ci.ts`: the same edits as item 1, except `AgentManifest` (absent in this copy).
  4. `server/src/db/migrations/0016_*.sql`, `meta/0016_snapshot.json`, `meta/_journal.json`: produced only by `cd server && pnpm db:generate`, never hand-written.
  5. `client/src/vendor/ui/nav.ts`: one item `{ key: "ci-runs", label: "CI Runs", icon: "Workflow", href: "/ci-runs" }` in the SKILLS LAB group, after `eval` (`nav.ts:35`; the icon exists at `icons.tsx:79`).
- CI rows: `source='ci'`, `pr_id` always null, `status='done'`. Sources: AC-20, AC-23, Q1; `skills/helpers.ts:273` skips null `prId`.
- Routes don't touch the DB. `CiService` takes narrow deps (`CiStore`, `agents` getters, `github: () => Promise<GitHubClient>`, `runnerBundle: RunnerBundleSource`, `now`), never the Container. Skill `onion-architecture` §2, §3; `server/INSIGHTS.md` (narrow deps).
- File and GitHub access only through ports: `RunnerBundleSource` (fs adapter in `src/adapters/ci-runner/`) and `GitHubClient`. No `process.env` in `modules/**`. Skill `onion-architecture` §5.
- Each named error is an `AppError` with a stable code, and the client maps `ApiError.code` to an i18n key:

  | Code | Status |
  |------|--------|
  | `ci_invalid_workflow` | 400 |
  | `ci_unsupported_provider` | 400 |
  | `ci_unsupported_target` | 400 |
  | `ci_repo_required` | 400 |
  | `ci_runner_missing` | 503 |
  | `ci_repo_conflict` | 409 |
  | `ci_repo_not_accessible` | 400 |
  | `ci_missing_workflow_scope` | 403 |
  | `ci_github_token_missing` | 400 (wraps the `ConfigError` from `container.ts:511`) |

  Any other GitHub failure becomes `ExternalServiceError('GitHub request failed')`; the raw body is never forwarded. Sources: AC-18; `platform/errors.ts:7`; skill `security` (A10).
- Order of checks in `open_pr`:
  1. target, then provider, then YAML parse, then runner bundle (no GitHub call, AC-18);
  2. `repo` present;
  3. the DB one-agent-per-repo check (409);
  4. `github()` (token);
  5. `getDefaultBranch` (404/403 → `ci_repo_not_accessible`);
  6. `tokenScopes` (non-null and missing `workflow` → `ci_missing_workflow_scope`);
  7. `findOpenPr`;
  8. `commitFiles({ branch:'devdigest/ci', base: default, resetToBase: !openPr })`;
  9. `openPullRequest` when no PR exists;
  10. upsert the installation.

  Sources: AC-15…AC-18, Q32, Q34.
- `files` action: no GitHub call and no writes. `repo` is not required. The runner file is returned with its contents, so the zip can include it, with `editable:false`. Only the workflow has `editable:true`. Sources: AC-7, AC-19.
- Workflow template (fixed text in `workflow.ts`):
  - `on.pull_request.types` = `[opened, synchronize]` plus `reopened` when opted in;
  - `permissions: { contents: read, pull-requests: write }`;
  - job `if: github.event.pull_request.head.repo.full_name == github.repository`;
  - `actions/checkout@<sha> # v4` with `persist-credentials: false`; `actions/setup-node@<sha> # v4` with `node-version: 22`;
  - step `run: node .devdigest/runner/index.js` with `env:` `OPENROUTER_API_KEY: ${{ secrets.OPENROUTER_API_KEY }}`, `GITHUB_TOKEN: ${{ secrets.GITHUB_TOKEN }}`, `PR_NUMBER: ${{ github.event.pull_request.number }}`, `DEVDIGEST_POST_AS: <post_as>`;
  - `actions/upload-artifact@<sha> # v4` with `if: ${{ !cancelled() }}`, `name: devdigest-result`, `path: devdigest-result.json`, `if-no-files-found: ignore`;
  - no other `uses:`.

  Sources: AC-8, AC-12, AC-13, NFR security, IMP4.
- Manifest (`yaml` stringify of an `AgentManifestInput` parsed by `AgentManifest`): `name`, `provider:'openrouter'`, `model`, `system_prompt`, `skills` (slugs in link order), `strategy`, `ci_fail_on`, `agent_id`. Skills come from `enabledLinkedSkills` (`agents/repository.ts:263`). Source: AC-14.
- Slug: NFKD, strip `\p{M}`, lowercase, `[^a-z0-9]+` → `-`, trim `-`, cut to 60 characters, fall back to `agent`/`skill`, add `-2`/`-3`… on collision in link order. Source: decision b.
- Ingest, per installation:
  1. `listWorkflowRuns(repo, 'devdigest-review.yml', 30)`;
  2. drop run ids already stored;
  3. for each new run, `readRunArtifact(repo, id, 'devdigest-result', 'devdigest-result.json', 1_000_000)`;
  4. `JSON.parse` in a try, then `CiResultArtifact.safeParse`; a failure skips the run;
  5. insert with `onConflictDoNothing` on `github_run_id`.

  Any error on an installation's run list adds its repo to `failed_repos`. Any error on one artifact skips that run and also flags the repo. Sources: AC-20…AC-22, NFR performance, IMP3.
- Stored fields from the artifact are numbers, enums and the GitHub-supplied run URL only. The run URL is stored and rendered as a link only when it starts with `https://github.com/`. Source: spec *Untrusted inputs*.
- `readRunArtifact` skips artifacts that are expired or whose `size_in_bytes` is over the cap, and unzips with `fflate.unzipSync` using a `filter` that rejects any entry whose `originalSize` is over the cap or whose name isn't `fileName`. Skill `security`.
- One installation per repository per workspace: a lowercase `owner/name` lookup joined through `agents.workspace_id`. Re-export by the same agent upserts its row (agent + repo); a different agent gets 409. Sources: AC-16, AC-18, IMP1, IMP2.
- Client:
  - data only through `src/lib/hooks/ci.ts` and `ciKeys`; no `fetch` in components; all text through next-intl;
  - `'use client'` on leaf screens;
  - the shared table takes props only;
  - the runs page triggers the refresh mutation once on mount;
  - after a refresh, invalidate `ciKeys.runs`.

  Sources: `client/AGENTS.md`; skills `frontend-architecture` §7, `react-best-practices`, `next-best-practices`.
- ESM relative imports keep `.js` (server, agent-runner). Source: `AGENTS.md`.
- The runner keeps the `groundFindings` gate and the deterministic verdict. `verdict` is mapped from the computed `payload.event` (APPROVE→`approve`, COMMENT→`comment`, REQUEST_CHANGES→`request_changes`), never from `outcome.review.verdict`. Sources: `agent-runner/CLAUDE.md`; `run.ts:132`; AC-28.

## Skills for implementer
| Skill | Applies? | Files it governs | Key rules for this change / reason not applicable |
|-------|----------|------------------|----------------------------------------------------|
| onion-architecture | yes | `server/src/**` | rings: domain `ci/constants.ts`, `helpers.ts`, `workflow.ts` (pure); application `service.ts` and `ports.ts`; infrastructure `repository.ts`, `adapters/**`; presentation `routes.ts`; composition `container.ts`. Narrow deps, `ContainerOverrides.ciService` |
| fastify-best-practices | yes | `ci/routes.ts`, `modules/index.ts`, `platform/config.ts` | contract schemas in `schema`, one service call per handler, throw `AppError`, no try/catch error bodies |
| drizzle-orm-patterns | yes | `ci/repository.ts`, `db/schema/*.ts` | intent-named, workspace-scoped methods; `onConflictDoNothing({ target: githubRunId })`; left join `agents` for the name; `.limit()` |
| postgresql-table-design | yes | `db/schema/runs.ts`, `db/schema/ci.ts`, migration | nullable additive columns; `uniqueIndex` on `github_run_id`; `text` + enum for status; `timestamptz` already used |
| zod | yes | both `eval-ci.ts`, `ci/routes.ts`, `client/src/lib/hooks/ci.ts`, `platform/config.ts` | `safeParse` the untrusted artifact; `.optional()` for new artifact/manifest fields; parse at the edge only |
| typescript-expert | yes | every `.ts`/`.tsx` | strict types, `z.infer`, no `any`, explicit return types on port methods |
| frontend-architecture | yes | `client/src/**` (not vendor) | `CiRunsTable` promoted to `components/` (2 users); wizard colocated under `CiTab/_components`; pure helpers in `helpers.ts`; `CONSTANT_CASE` |
| react-best-practices | yes | client `.tsx`, `hooks/ci.ts` | derive "outdated" and whether the workflow is edited, don't sync with effects; one `useEffect` only for the mount refresh; aria labels; no `count && …` |
| next-best-practices | yes | `client/src/app/ci-runs/**`, agent route | thin `page.tsx`; `'use client'` on the view |
| react-testing-library | yes (test-writer) | `client/**/*.test.tsx` | user flows, `userEvent`, role queries, mocked `fetch` |
| unit-testing | yes (test-writer) | `server/test/*.test.ts`, `agent-runner/src/*.test.ts` | fixed clock, `MockGitHubClient`, comment before each assertion, pin the 50/20/30 limits with 51/21/31 items |
| security | yes | `ci/service.ts`, `routes.ts`, `adapters/github/octokit.ts`, `adapters/ci-runner/*`, `workflow.ts`, client run links | token stays on the server; no raw GitHub body; repo regex before any call; zip caps; `https://github.com/` link check; workflow env, never `run:` interpolation |
| mermaid-diagram | no | — | the plan needs no diagram |
| engineering-insights | executor, at the end | INSIGHTS of server, client, agent-runner | not invoked by the planner (it writes files) |
| pr-self-review | no | — | user-only |
| sdd-run / sdd-run-lite | no (orchestration) | — | run by the user, not implementation rules |
| unit-testing-workspace | no | — | eval workspace for the unit-testing skill, not a coding rule set |
| workflow-retro | no | — | post-run retrospective only |

## Steps
0. **Do-not-touch gate (approved)** (covers: prerequisite for AC-12…AC-28)
   - Owner: user · Lane: —
   - Files: do-not-touch items 1–5 (Constraints)
   - Change: none. The user approved these exact files on 2026-12-19. The main session restates the list to the implementer brief.
   - Acceptance: the brief names the 5 items.
   - Verify: —
1. **Dependency gate** (covers: AC-18, AC-14, AC-19)
   - Owner: user · Lane: —
   - Files: `server/package.json`, `server/pnpm-lock.yaml`, `client/package.json`, `client/pnpm-lock.yaml`
   - Change: `cd server && pnpm add -E yaml@2.6.1` · `cd client && pnpm add -E fflate@0.8.2`
   - Acceptance: both lockfiles updated; `pnpm typecheck` still passes in both packages.
   - Verify: `cd server && pnpm typecheck` · `cd client && pnpm typecheck`
2. **Resolve action SHAs** (covers: AC-12)
   - Owner: main session · Lane: —
   - Change: run read-only `gh api repos/actions/checkout/commits/v4 --jq .sha`, then the same for `actions/setup-node` and `actions/upload-artifact`. Pass the three 40-hex SHAs to the L1 brief.
   - Acceptance: three 40-character SHAs recorded in the brief.
   - Verify: each SHA matches `^[0-9a-f]{40}$`
3. **Shared contracts and GitHub port** (covers: AC-14, AC-15, AC-17, AC-18, AC-20, AC-28)
   - Owner: implementer · Lane: L1
   - Files: `server/src/vendor/shared/contracts/eval-ci.ts`, `server/src/vendor/shared/adapters.ts`, `server/src/adapters/github/octokit.ts`, `server/src/adapters/mocks.ts`
   - Change:
     - apply do-not-touch items 1 and 2;
     - Octokit:
       - `getDefaultBranch` = `repos.get().data.default_branch`;
       - `tokenScopes` = `users.getAuthenticated()` with `headers['x-oauth-scopes']` split on `,`, trimmed, `null` when the header is absent;
       - `listWorkflowRuns` = `actions.listWorkflowRuns({ workflow_id: file, per_page: limit })`, mapping `html_url`, `run_started_at ?? created_at`, `pull_requests[0]?.number ?? null`;
       - `readRunArtifact` = `actions.listWorkflowRunArtifacts`, then `downloadArtifact({ archive_format:'zip' })`, then `fflate.unzipSync` with a size and name filter, returning `strFromU8` or `null`;
       - `commitFiles`: when `resetToBase` is set, the parent is the `base` head and an existing ref is updated with `force:true`;
     - `MockGitHubClient`: scriptable fields for the new methods; record `commitFiles` payloads.
   - Acceptance: `pnpm typecheck` passes; existing GitHub tests pass.
   - Verify: `cd server && pnpm exec vitest run test/github-pagination.test.ts` · `pnpm typecheck`
4. **Schema and migration** (covers: AC-1, AC-3, AC-20, AC-21)
   - Owner: implementer · Lane: L1
   - Files: `server/src/db/schema/runs.ts`, `server/src/db/schema/ci.ts`, the generated `server/src/db/migrations/0016_*.sql`, `meta/0016_snapshot.json`, `meta/_journal.json`
   - Change:
     - `agent_runs`: `+ repo text`, `pr_number integer`, `github_run_id bigint` (mode number), `run_url text`, `verdict text enum ['approve','comment','request_changes']`, and `uniqueIndex('agent_runs_github_run_id_uq')` on `github_run_id`;
     - `ci_installations`: `+ status text enum ['pr_open'] not null default 'pr_open'`, `exported_version integer not null default 1`, `pr_url text`;
     - then run exactly `cd server && pnpm db:generate`.
   - Acceptance: one new migration of additive DDL only; `pnpm db:generate` reports no further diff on a second run.
   - Verify: `cd server && pnpm typecheck`
5. **ci domain: helpers and workflow** (covers: AC-7, AC-8, AC-12, AC-13, AC-14, AC-20, AC-24)
   - Owner: implementer · Lane: L1
   - Files: `server/src/modules/ci/constants.ts`, `server/src/modules/ci/helpers.ts`, `server/src/modules/ci/workflow.ts`
   - Change:
     - `constants.ts`: paths (`.devdigest/agents/`, `.devdigest/skills/`, `.devdigest/memory.jsonl`, `.devdigest/runner/index.js`, `.github/workflows/devdigest-review.yml`), `CI_BRANCH='devdigest/ci'`, `PR_TITLE='Add DevDigest CI review'`, `WORKFLOW_FILE`, `ARTIFACT_NAME`, `RESULT_FILE`, limits (30, 50, 20, 1_000_000), `CI_ERROR` codes, `ACTION_PINS` (step 2 SHAs).
     - `helpers.ts`: `slugify`, `uniqueSlugs`, `parseRepo` (regex + lowercase), `buildManifestYaml` (via `yaml.stringify` of `AgentManifest.parse`), `buildCiFiles(input)` (ordered file list, `editable` only on the workflow), `isGithubRunUrl`, `artifactToRunRow(artifact, run, installation)`.
     - `workflow.ts`: `generateWorkflow({ triggers, postAs })` as fixed template text (Constraints) and `isValidYaml(text)` (`yaml.parse` in a try).
   - Acceptance: pure; no I/O imports.
   - Verify: `cd server && pnpm typecheck` · `pnpm lint`
6. **Ports, repository, bundle adapter** (covers: AC-1, AC-16, AC-18, AC-20, AC-21, AC-24)
   - Owner: implementer · Lane: L1
   - Files: `server/src/modules/ci/ports.ts`, `server/src/modules/ci/repository.ts`, `server/src/adapters/ci-runner/fs-bundle.ts`, `server/src/adapters/mocks.ts`, `server/src/platform/config.ts`
   - Change:
     - `ports.ts`: `CiStore` with these methods:
       - `listInstallations(ws, agentId?)`
       - `findInstallationByRepo(ws, repo)` (joined through `agents`)
       - `upsertInstallation({ agentId, repo, exportedVersion, prUrl })` (update when agent + repo exist, else insert)
       - `knownRunIds(ws, ids)`
       - `insertCiRuns(rows)` (`onConflictDoNothing` on `github_run_id`)
       - `listCiRuns(ws, { agentId?, limit })` (`source='ci'`, newest first, left join for the agent name)
     - `ports.ts`: `RunnerBundleSource { read(): Promise<string | null> }`.
     - `fs-bundle.ts`: `readFile` of the configured path; `null` on `ENOENT`.
     - `mocks.ts`: `FakeRunnerBundle`.
     - `config.ts`: `runnerBundlePath = resolve(process.cwd(), '..', 'agent-runner', 'dist', 'index.js')` (derived, no env var).
   - Acceptance: the repository is the only file importing `drizzle-orm` here.
   - Verify: `cd server && pnpm typecheck` · `pnpm lint`
7. **CiService and container wiring** (covers: AC-1, AC-4, AC-7, AC-9, AC-14…AC-22, AC-24)
   - Owner: implementer · Lane: L1
   - Files: `server/src/modules/ci/service.ts`, `server/src/platform/container.ts`
   - Change:
     - `CiService` methods:
       - `exportCi(ws, agentId, input)`: the check order and the `files`/`open_pr` branches from *Constraints*; it uses `input.workflow ?? generateWorkflow()` and returns `{ files, installation, pr_url }`;
       - `listInstallations(ws, agentId)`: 404 if the agent is missing;
       - `listRuns(ws, agentId?)`: limit 20 with an agent, else 50;
       - `refreshRuns(ws)`: the ingest constraint, rows with `status='done'`, `source='ci'`, `prId: null`.
     - Container: `ciService` getter with deps `{ store: new CiRepository(db), agents: { getById, enabledLinkedSkills } from agentsRepo, github: () => this.github(), runnerBundle: overrides.runnerBundle ?? new FsRunnerBundle(config.runnerBundlePath), now }`; `ContainerOverrides.ciService?` and `runnerBundle?`.
   - Acceptance: no `fastify`, `drizzle-orm` or `db/schema` imports in `service.ts`.
   - Verify: `cd server && pnpm typecheck` · `pnpm lint`
8. **Routes and registration** (covers: AC-1, AC-15, AC-18, AC-20, AC-24)
   - Owner: implementer · Lane: L1
   - Files: `server/src/modules/ci/routes.ts`, `server/src/modules/index.ts`
   - Change:
     - the 4 routes from the API map, with response schemas `CiExport`, `z.array(CiInstallation)`, `z.array(CiRun)` and `CiRefreshResult`;
     - the export body and the `agent_id` query are loose (`z.unknown()` / string) and validated in the service, so a malformed `agent_id` is an `AppError` 400 (spec), not a zod 422 (pattern `eval/routes.ts:22-24`);
     - register `ci` in `modules/index.ts`.
   - Acceptance: `GET /ci/runs?agent_id=x` → 400; unknown agent → 404.
   - Verify: `cd server && pnpm exec vitest run test/eval-routes.test.ts` (regression) · `pnpm typecheck` · `pnpm lint`
9. **Apply migration**
   - Owner: user · Lane: — (after L1)
   - Change: `cd server && pnpm db:migrate`
   - Acceptance: the new columns exist.
   - Verify: —
10. **Runner artifact fields** (covers: AC-28)
    - Owner: implementer · Lane: L3
    - Files: `agent-runner/src/context.ts`, `agent-runner/src/artifact.ts`, `agent-runner/src/run.ts`
    - Change:
      - `PrContext.headSha` from `pull_request.head.sha` (nullable);
      - `buildResultArtifact` takes optional `verdict`, `agentId`, `repo`, `headSha` and sets them only when defined;
      - `runCi` passes the verdict mapped from `payload.event`, `manifest.agent_id`, `${owner}/${repo}` and `ctx.headSha`;
      - existing fields unchanged.
    - Acceptance: existing runner tests pass.
    - Verify: `cd agent-runner && pnpm exec vitest run src/run.test.ts` · `pnpm typecheck`
11. **Build the bundle and smoke-check it** (covers: AC-7, AC-18, SI2)
    - Owner: user · Lane: — (after L3)
    - Change: `cd reviewer-core && pnpm install` (if not installed) · `cd agent-runner && pnpm install && pnpm build` · from an empty temp dir run `node <repo>/agent-runner/dist/index.js`.
    - Acceptance: it prints `[agent-runner] FAILED:` and exits 1. If it exits 0 silently or throws a module-type error, record SI2 as failed and open the follow-up.
    - Verify: `echo $?` → `1`
12. **Client foundation: contract, nav, hooks, i18n** (covers: AC-1, AC-4, AC-20, AC-24, AC-27)
    - Owner: implementer · Lane: L2
    - Files: `client/src/vendor/shared/contracts/eval-ci.ts`, `client/src/vendor/ui/nav.ts`, `client/src/lib/hooks/keys.ts`, `client/src/lib/hooks/ci.ts`, `client/messages/en/ci.json`, `client/messages/en/agents.json`
    - Change:
      - do-not-touch items 3 and 5;
      - `ciKeys` = `{ runs: (agentId?) => ["ci","runs",agentId ?? "all"], runsAll: ["ci","runs"], installations: (agentId) => ["ci","installations",agentId] }`;
      - `hooks/ci.ts`: `useCiRuns(agentId?)`, `useRefreshCiRuns()` (invalidates `runsAll`), `useCiInstallations(agentId)`, `useExportCiFiles()` (mutation, `action:'files'`), `useInstallCi()` (mutation, `open_pr`; invalidates installations);
      - new message keys: `ciTab.*` (fail-on label, installations, outdated, not in CI yet, add to CI), `exportWizard.*` (coming soon, triggers, the corrected hint, scopes note, zip, success, `errors.<code>` + `errors.generic`), `runs.table.*` (repo, agent, verdict, duration, deletedAgent, run link), `runs.failedBanner`;
      - `agents.json` `editor.tabs.ci`.
    - Acceptance: typecheck passes; the nav shows "CI Runs".
    - Verify: `cd client && pnpm exec vitest run src/lib/hooks/keys.test.ts src/components/app-shell/helpers.test.ts` · `pnpm typecheck`
13. **Shared CiRunsTable** (covers: AC-1, AC-24)
    - Owner: implementer · Lane: L2
    - Files: `client/src/components/ci-runs-table/CiRunsTable.tsx`, `helpers.ts`, `index.ts`
    - Change:
      - props `{ runs: CiRun[] }`;
      - columns time, PR #, repo, agent (`t('deletedAgent')` when `agent_id` is null), verdict, findings, cost (`format-cost.ts`, "—" for null), duration, run link (`target="_blank" rel="noopener noreferrer"` only if `isGithubUrl`, else plain text);
      - pure `formatDuration` and `isGithubUrl` in `helpers.ts`.
    - Acceptance: the table renders from props only.
    - Verify: `cd client && pnpm typecheck` · `pnpm lint`
14. **CI Runs page** (covers: AC-20, AC-22, AC-24, AC-25, AC-26, AC-27)
    - Owner: implementer · Lane: L2
    - Files: `client/src/app/ci-runs/page.tsx`, `client/src/app/ci-runs/_components/CiRunsView/CiRunsView.tsx`, `index.ts`, `styles.ts`
    - Change:
      - thin `page.tsx` (pattern `app/eval/page.tsx`);
      - the view calls `useCiRuns()`, and `useRefreshCiRuns().mutate()` once on mount and on Refresh;
      - Refresh shows `refreshing` and is disabled while pending; rows stay visible;
      - a banner (`role="alert"`) lists `failed_repos` from the last refresh;
      - empty state uses `runs.emptyTitle` / `emptyBody`.
    - Acceptance: `/ci-runs` renders; the active sidebar key is `ci-runs` (`helpers.ts:38`).
    - Verify: `cd client && pnpm typecheck` · `pnpm lint`
15. **Agent CI tab** (covers: AC-1, AC-2, AC-3, AC-4, AC-5)
    - Owner: implementer · Lane: L2
    - Files: `client/src/app/agents/[id]/_components/AgentEditor/constants.ts`, `AgentEditor.tsx`, `_components/CiTab/CiTab.tsx`, `helpers.ts`, `index.ts`, `styles.ts`
    - Change:
      - add `{ key:"ci", labelKey:"editor.tabs.ci", icon:"Workflow" }` to `TABS` and render `<CiTab agent>`;
      - CiTab:
        - a native `<select aria-label>` over `CI_FAIL_ON_VALUES` (`ConfigTab/constants.ts:10`) with the `agents` `ciFailOnOptions` labels, saved with `useUpdateAgent` (`hooks/agents.ts:62`) as `{ ci_fail_on }`;
        - an installations list with repo, status, `v{exported_version}`, an `Outdated` `Badge` when `isOutdated(exported, agent.version)` (`helpers.ts`), and the PR link (https only);
        - the empty state "Not in CI yet" with Add to CI;
        - `<CiRunsTable runs>` from `useCiRuns(agent.id)`;
        - "Add to CI" opens the ExportWizard.
    - Acceptance: AC-1 elements are visible.
    - Verify: `cd client && pnpm exec vitest run "src/app/agents/[id]/_components/AgentEditor/AgentEditor.test.tsx"` · `pnpm typecheck`
16. **Export Wizard** (covers: AC-5…AC-11, AC-15, AC-18, AC-19)
    - Owner: implementer · Lane: L2
    - Files: `.../CiTab/_components/ExportWizard/ExportWizard.tsx`, `helpers.ts`, `constants.ts`, `index.ts`, `styles.ts`
    - Change:
      - kit `Modal`; steps Target → Preview → Configure → Install with Back/Continue;
      - wizard state in a `useReducer` (`helpers.ts`: `wizardReducer`, initial `{ step, target:'gha', triggers:{reopened:false}, postAs:'github_review', workflowText:null, workflowEdited:false, repo:'', installAction:'open_pr' }`);
      - entering Preview, and any Configure change while `!workflowEdited`, calls `useExportCiFiles` and stores the workflow text;
      - editing the workflow textarea sets `workflowEdited`;
      - state lives until the modal unmounts (AC-10);
      - Target radios: GHA plus 3 disabled `coming soon` (`constants.ts` `CI_TARGETS`);
      - Preview: file list plus a contents pane; the runner shows its name only; only the workflow is a textarea;
      - Install:
        - `owner/name` input (native, labelled), action radios, the two static notes;
        - Install with `open_pr` sends `{ target:'gha', action:'open_pr', repo, post_as, triggers, workflow }` and shows the PR link on success;
        - an error is shown via `errors.<ApiError.code>` or `errors.generic`;
        - Zip sends `action:'files'` with the current `workflow`, then `buildZip(files)` (`fflate.zipSync` + `strToU8`, in `helpers.ts`) and a Blob download of `devdigest-ci.zip`; no install call.
    - Acceptance: the steps can be completed with the keyboard; disabled targets have `aria-disabled`.
    - Verify: `cd client && pnpm typecheck` · `pnpm lint`
17. **Docs and repo hygiene** (covers: decision a)
    - Owner: main session · Lane: — (after the lanes)
    - Files: `.gitignore`, `agent-runner/README.md`, `README.md`, `server/README.md`
    - Change:
      - delete `.gitignore` lines 3-6 (the stale `!agent-runner/dist` lines and comment);
      - `agent-runner/README.md`: the server reads `agent-runner/dist/index.js` at export, and the bundle is not committed;
      - root `README.md`: the one-time `cd reviewer-core && pnpm install`, then `cd agent-runner && pnpm install && pnpm build`;
      - `server/README.md` API map: the 4 CI routes.
    - Acceptance: `git check-ignore agent-runner/dist/index.js` still reports it as ignored.
    - Verify: `git check-ignore -v agent-runner/dist/index.js`

## Lanes
| Lane | Package | Steps | Starts after | Why independent |
|------|---------|-------|--------------|-----------------|
| L1 | `server/` | 3, 4, 5, 6, 7, 8 | gate steps 0, 1, 2 | Owns the shared contracts and port. 6 steps and about 18 files, one step over the ~5-step cap: splitting it would need a 4th lane (the 3-lane maximum is already used by L2 and L3), and steps 5–8 all build on step 3's types |
| L2 | `client/` | 12, 13, 14, 15, 16 | L1 | Uses L1's contract shapes and routes; touches only `client/**` (about 24 files) |
| L3 | `agent-runner/` | 10 | L1 | Imports `CiResultArtifact` / `AgentManifest` from `server/src/vendor/shared` through its alias (step 3); touches only `agent-runner/src/**`. Runs in parallel with L2 |

## AC traceability
| AC | Steps | Tests | Note |
|----|-------|-------|------|
| AC-1 | 4, 6, 7, 8, 12, 13, 15 | `CiTab.test.tsx`, `ci-routes.test.ts`, `ci-store.it.test.ts` | |
| AC-2 | 15 | `CiTab.test.tsx` | |
| AC-3 | 4, 15 | `CiTab.test.tsx`, `CiTab/helpers.test.ts` | |
| AC-4 | 15 | `CiTab.test.tsx` | the version bump already exists (`agents/helpers.ts:82`) |
| AC-5 | 15, 16 | `ExportWizard.test.tsx` | |
| AC-6 | 16 | `ExportWizard.test.tsx` | |
| AC-7 | 5, 7, 16 | `ci-helpers.test.ts`, `ExportWizard.test.tsx` | |
| AC-8 | 5, 16 | `ci-workflow.test.ts`, `ExportWizard.test.tsx` | |
| AC-9 | 16 | `ExportWizard/helpers.test.ts`, `ExportWizard.test.tsx` | Q31 |
| AC-10 | 16 | `ExportWizard.test.tsx` | |
| AC-11 | 16 | `ExportWizard.test.tsx` | |
| AC-12 | 2, 5 | `ci-workflow.test.ts` | the SHA regex is pinned |
| AC-13 | 5 | `ci-workflow.test.ts` | |
| AC-14 | 5, 7 | `ci-helpers.test.ts` | |
| AC-15 | 3, 7, 8 | `ci-service.test.ts`, `github-ci-methods.test.ts` | |
| AC-16 | 6, 7 | `ci-service.test.ts`, `ci-store.it.test.ts` | |
| AC-17 | 3, 7 | `ci-service.test.ts`, `github-ci-methods.test.ts` | |
| AC-18 | 3, 7, 8, 16 | `ci-service.test.ts`, `ci-routes.test.ts`, `ExportWizard.test.tsx` | the workflow-scope case for fine-grained tokens is a manual check |
| AC-19 | 16 | `ExportWizard.test.tsx`, `ExportWizard/helpers.test.ts` | |
| AC-20 | 3, 5, 6, 7, 8, 14 | `ci-service.test.ts`, `github-ci-methods.test.ts`, `CiRunsView.test.tsx` | |
| AC-21 | 4, 6, 7 | `ci-service.test.ts`, `ci-store.it.test.ts` | |
| AC-22 | 7, 14 | `ci-service.test.ts`, `CiRunsView.test.tsx` | |
| AC-23 | 7 | `ci-store.it.test.ts` | a CI row never shows in `listRunsForPr` / usage |
| AC-24 | 6, 7, 13, 14 | `ci-store.it.test.ts`, `CiRunsTable.test.tsx`, `ci-helpers.test.ts` | |
| AC-25 | 14 | `CiRunsView.test.tsx` | |
| AC-26 | 14 | `CiRunsView.test.tsx` | |
| AC-27 | 12, 14 | `app-shell/helpers.test.ts` | |
| AC-28 | 10 | `agent-runner/src/run.test.ts`, `agent-runner/src/artifact.test.ts` | |

## Tests
| Owner | Path | What it pins |
|-------|------|--------------|
| implementer | `server/test/github-pagination.test.ts` (existing) | regression after the port change (step 3) |
| implementer | `server/test/eval-routes.test.ts` (existing) | regression after the container and module changes |
| implementer | `agent-runner/src/run.test.ts` (existing) | existing artifact fields unchanged; update an exact-artifact `toEqual` only if it breaks because of the 4 new optional fields (intended AC-28 change) |
| implementer | `client/src/app/agents/[id]/_components/AgentEditor/AgentEditor.test.tsx` (existing) | if it pins the 4 tab labels, update it to 5 tabs including "CI" (intended AC-1 change) |
| implementer | `client/src/lib/hooks/keys.test.ts` (existing) | regression |
| test-writer | `server/test/ci-helpers.test.ts` (new) | slug rule and dedupe; `parseRepo` (accepts, rejects, lowercases); manifest fields (AC-14); file list and `editable` (AC-7); `artifactToRunRow` (AC-20); `isGithubRunUrl` |
| test-writer | `server/test/ci-workflow.test.ts` (new) | triggers with and without `reopened` (AC-8); fork `if`; only `actions/*` with 40-hex SHAs; no `devdigest/review-action`; env keys and `DEVDIGEST_POST_AS`; upload `!cancelled()` + `if-no-files-found: ignore` (AC-12, AC-13); permissions |
| test-writer | `server/test/ci-service.test.ts` (new) | uses `MockGitHubClient`, an in-memory `CiStore` and `FakeRunnerBundle`: `files` makes no GitHub call; each AC-18 code, and no `commitFiles` call when a pre-check fails; 409 for another agent; new branch from the default branch (AC-15); open PR reused with the row updated (AC-16); no PR gives `resetToBase:true` and a new PR (AC-17); PR failure after the commit leaves no installation (Q32); ingest: 31 runs → 30 read; invalid or missing artifact skipped; second refresh inserts 0 (AC-21); one repo throwing still ingests the others and lists it (AC-22); `prId` null and `status` `done`; list limits: 51 → 50, 21 → 20 with an agent |
| test-writer | `server/test/ci-routes.test.ts` (new) | `app.inject` with `fakeAuth` and the `ciService` override: 404 unknown agent; 400 malformed `agent_id`; 409 mapping; response shapes |
| test-writer | `server/test/ci-store.it.test.ts` (new) | Testcontainers: unique `github_run_id` with `onConflictDoNothing`; one-per-repo lookup across the workspace; `listCiRuns` order, limit and deleted agent (name null); `listRunsForPr` and `usageForPulls` ignore CI rows (AC-23) |
| test-writer | `server/test/github-ci-methods.test.ts` (new) | Octokit adapter with a stubbed `octokit`: `resetToBase` parent = base head with force update; `readRunArtifact` returns null for expired, oversized or missing artifacts and returns the text from a real fflate zip; `tokenScopes` parses the header or returns null |
| test-writer | `agent-runner/src/artifact.test.ts` (new) | 4 optional fields present when given and absent otherwise; verdict from the deterministic event (AC-28) |
| test-writer | `agent-runner/src/run.test.ts` (extend) | the gate-tripped run writes `verdict:'request_changes'`, `repo`, `head_sha`, `agent_id` (AC-28) |
| test-writer | `client/src/components/ci-runs-table/CiRunsTable.test.tsx` (new) | columns; "—" for null cost; "deleted agent"; a non-github URL is not a link (AC-24) |
| test-writer | `client/src/app/ci-runs/_components/CiRunsView/CiRunsView.test.tsx` (new) | refresh fires on mount; failed-repos banner; empty state; Refresh loading keeps rows (AC-20, AC-22, AC-25, AC-26) |
| test-writer | `client/src/app/agents/[id]/_components/AgentEditor/_components/CiTab/CiTab.test.tsx` (new) | installations with Outdated; empty state; fail-on change sends a PUT with `ci_fail_on` (4 options); Add to CI opens the wizard (AC-1…AC-5) |
| test-writer | `client/src/app/agents/[id]/_components/AgentEditor/_components/CiTab/helpers.test.ts` (new) | `isOutdated` (AC-3) |
| test-writer | `client/src/app/agents/[id]/_components/AgentEditor/_components/CiTab/_components/ExportWizard/ExportWizard.test.tsx` (new) | steps and navigation; disabled targets; file list with the runner shown by name only; Configure regenerates the workflow until it is edited (AC-9); state kept after a failed install (AC-10); the named error shown for a `ci_repo_conflict` response (AC-18); success shows the PR link (AC-15); zip makes no `open_pr` call (AC-19) |
| test-writer | `client/src/app/agents/[id]/_components/AgentEditor/_components/CiTab/_components/ExportWizard/helpers.test.ts` (new) | `wizardReducer` edited flag; `buildZip` round-trips exactly the AC-7 paths (with fflate `unzipSync`) |
| test-writer | `client/src/components/app-shell/helpers.test.ts` (extend) | the SKILLS LAB group has `/ci-runs` with key `ci-runs` (AC-27) |

- Final run per touched package: `cd server && pnpm test && pnpm typecheck && pnpm lint` · `cd client && pnpm test && pnpm typecheck && pnpm lint` · `cd agent-runner && pnpm test && pnpm typecheck`. In `/sdd-run-lite` the main session also runs `scripts/verify.sh --full`.

## After implementation
- multi-agent:
  - in `/sdd-run`, architecture-reviewer (+ implementer fix rounds) runs before test-writer;
  - after test-writer, plan-verifier (`final`), then doc-writer, which marks the spec `implemented` with AC-to-code references;
  - in `/sdd-run-lite`, each lane's implementer also writes its package's Tests rows, and one `reviewer` replaces the two checkers;
  - caps: *Fix rounds and caps* in `.claude/agents/README.md`.
- Both modes: the user runs `/security-review` and `/pr-self-review` before any PR.
- Manual checks by the user:
  - a real export to a throwaway repo, giving a PR with one commit, a green run, and the run ingested on Refresh;
  - a classic PAT without `workflow`, which must give the named error with no branch change (Q34).

## Risks & open questions
- Spec Q31 (resolved): keep the user's workflow edit with no confirmation; a `workflowEdited` flag stops regeneration until the wizard closes (step 16).
- Spec Q32 (resolved): a PR failure after the commit records no installation and shows the generic error; a retry resets the branch per AC-17 (step 7).
- Spec Q33 (resolved): the CI tab offers all four `fail_on` values from `CI_FAIL_ON_VALUES` (step 15).
- Spec Q34 (resolved): a classic PAT without `workflow` gets the named error before any write; fine-grained tokens get no pre-check (steps 3, 7; residual risk below).
- SI2 (open, non-blocking): the ESM bundle may not run in a target repo whose root `package.json` says `"type":"commonjs"`, and a mismatch in `isDirectRun` (`agent-runner/src/index.ts:65`) would exit 0 without reviewing. Step 11's smoke check catches the second case only. The follow-up adds `.devdigest/runner/package.json`, which needs a spec revise of AC-7.
- A fine-grained PAT without workflow permission gets only the generic error (Q34, accepted).
- The `files` response carries the whole runner bundle (probably 1–3 MB) on each Preview or Configure regeneration. This is acceptable on localhost; a follow-up could fetch it only for the zip.
- `commitFiles` is wrapped in `withRetry` (`octokit.ts:269`). A retry after a partial failure may leave an orphan tree or commit object, but no extra ref change.
- Two exports racing could both pass the service-level one-per-repo check (IMP2, accepted).
- A same-repo PR author can edit `.devdigest/agents/*.yaml` in their own PR and change the review prompt for that PR. This is inherent to running from the working tree; fork PRs are skipped.
- `github_run_id` is unique globally, not per workspace (accepted follow-up).
- Exported text is published in plain files in the target repo (NFR, documented).

Self-check: lanes ok (L1 is one step over the cap, justified) · scope ok · ACs 28/28 · review ids 25/25 (SI1–2, spec Q31–Q34, decisions a–c, review Q1–Q6, IMP1–6)
