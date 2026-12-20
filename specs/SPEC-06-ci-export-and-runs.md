# Spec: Export an agent to GitHub Actions and see its CI runs
Spec ID: SPEC-06
Status: implemented
Packages: client, server, agent-runner
Supersedes: —

## Problem and user

**User:** a DevDigest workspace user who has tuned a review agent in the studio and wants it to
run automatically on every pull request of a GitHub repository, without the studio running.

**Today**, an agent only runs inside the studio:

- The agent editor has Config, Skills, Context and Evals tabs and no CI tab
  (`client/src/app/agents/[id]/_components/AgentEditor/constants.ts:11` (TABS)).
- There is no server `ci` module (`server/src/modules/` has none).
- The building blocks exist, but nothing connects them:
  - The export contracts exist: `CiExportInput`, `CiExport`, `CiInstallation`, `CiRun`,
    `CiResultArtifact` and `AgentManifest` (`server/src/vendor/shared/contracts/eval-ci.ts:133-238`).
  - The GitHub port can make one atomic commit on a branch and open or find a PR
    (`server/src/vendor/shared/adapters.ts:155-163`, `server/src/adapters/github/octokit.ts:266` (commitFiles)).
  - The `agent_runs.source` column already accepts `'ci'` (`server/src/db/schema/runs.ts:28`).
  - The standalone CI runner exists in `agent-runner/`:
    - It reads one `.devdigest/agents/*.yaml` manifest (`agent-runner/src/manifest.ts:40`).
    - It runs the same reviewer-core pipeline.
    - It computes the verdict deterministically from the manifest's `ci_fail_on` (`agent-runner/src/run.ts:132-138`).
    - It writes `devdigest-result.json` (`agent-runner/src/run.ts:149`).
    - It posts according to `DEVDIGEST_POST_AS` (`agent-runner/src/index.ts:25-33`).
    - It exits non-zero when the gate trips.

**This spec** wires those pieces into the smallest flow that works end to end:

- An Export Wizard commits the agent, its skills, the runner and a workflow to a `devdigest/ci`
  branch and opens a PR.
- A CI Runs page pulls finished run results back from GitHub on demand.
- An agent CI tab lists where the agent is installed and its recent CI runs.

The implementation is deliberately minimal. We will iterate once real usage shows what users
need.

Design: "CI & Export — N11 / N12 / N13" section of the DevDigest design file. In scope:

- Export to CI Wizard (N12).
- CI Runs (N13).
- "Agent Editor · CI" (agent CI tab).
- "CI Runs · empty".

The existing UI strings in `client/messages/en/ci.json` follow the same screens.

## Goals / Non-goals
**Goals**
- Export one agent to one GitHub repository as a reviewable PR (never a direct commit to the
  default branch).
- The generated workflow runs the bundled runner directly, with no third-party action.
- Pull finished CI run results back into `agent_runs` (`source='ci'`) when the user asks for it.
- Show CI runs on a CI Runs page and on the agent CI tab, plus the installation list and the
  "Fail CI on" gate.

**Non-goals**
- **Targets other than GitHub Actions.** CircleCI, Jenkins and Generic CLI are shown but disabled.
- **Agent Performance (N11).**
- **CI Runs page extras:**
  - auto-refresh;
  - filters (date, agent, repo, status, source);
  - pagination;
  - a per-severity split of findings;
  - a "Trace" link.
- **Runs without a valid result artifact.** In-progress, failed, cancelled, expired or invalid
  runs are not ingested or shown.
- **Installation lifecycle:** detecting PR merged or closed, workflow removed, or an installation
  deleted. The only status is `pr_open`.
- **An "Update CI config" button.** To update, the user runs the wizard again.
- **Detecting skill-body or skill-link changes for "outdated".** The badge compares agent
  versions only.
- **More than one agent per repository.**
- **Agents whose provider is not OpenRouter.**
- **Deleting files that are no longer generated** (for example a skill unlinked since the last
  export) from the `devdigest/ci` branch.
- **The zip path does not create an installation**, and its runs are not ingested.
- **Validating user edits to the workflow** beyond "it parses as YAML". No warnings.
- **Agent memory.** `.devdigest/memory.jsonl` always ships empty, and the runner does not read it.
- **Parity with studio reviews.** CI runs get no repo-intel, project context or memory.
- **Fork PRs.** They are skipped. `pull_request_target` is never used.
- **Settings changes**, beyond a static hint naming the token scopes needed.
- **Setting repository secrets from the studio.**
- **Using the legacy `ci_runs` table.**
- **Rejected UX proposals:** "Reset to generated" (UX2), a public-repo warning (UX3) and
  auto-refresh (UX6).

## User stories
- As a workspace user, I want to open a PR in my repo that adds my agent as a GitHub Actions
  review, so that the CI config goes through code review like any other change.
- As a workspace user, I want to see the results of CI reviews in the studio (verdict, findings,
  cost, link to the job), so that I can judge how the agent behaves on real PRs.

## Acceptance criteria (EARS)

**Agent CI tab**

- **AC-1** (event-driven): WHEN the user opens an agent and selects the CI tab, the system
  shall show:
  - the agent's installations, each with its repository, status (`pr_open`), the exported agent
    version and a link to the opened PR;
  - the "Fail CI on" selector;
  - the agent's latest 20 ingested CI runs, newest first;
  - an "Add to CI" button.
- **AC-2** (state-driven): WHILE the agent has no installations, the CI tab shall show an empty
  state ("Not in CI yet") with an "Add to CI" action.
- **AC-3** (state-driven): WHILE the agent's current `version` is greater than the version an
  installation was exported with, the CI tab shall show an "Outdated" badge on that
  installation row.
- **AC-4** (event-driven): WHEN the user changes "Fail CI on" on the CI tab, the system shall
  save it to the agent's existing `ci_fail_on` field. That field and its values are the same as
  the Config tab's (`server/src/modules/agents/routes.ts:109` (PUT /agents/:id)). Saving bumps
  the agent version (`server/src/modules/agents/helpers.ts:82` (isConfigChange)), so the
  installations become "Outdated" (AC-3). The new value reaches a repository only after the
  user exports again.

**Export Wizard**

- **AC-5** (event-driven): WHEN the user clicks "Add to CI", the system shall open the Export
  Wizard with four steps (Target → Preview → Configure → Install), Back/Continue navigation,
  and GitHub Actions preselected as the target.
- **AC-6** (ubiquitous): The Target step shall show GitHub Actions marked "recommended", and
  CircleCI, Jenkins and Generic CLI as disabled options labelled "coming soon".
- **AC-7** (event-driven): WHEN the user reaches the Preview step, the system shall list every
  file that will ship and show the selected file's contents. The files are:
  - `.devdigest/agents/<agent>.yaml`;
  - one `.devdigest/skills/<skill>.md` per enabled linked skill;
  - an empty `.devdigest/memory.jsonl`;
  - `.devdigest/runner/index.js`, listed by name only with no contents shown;
  - `.github/workflows/devdigest-review.yml`.

  Only the workflow shall be editable.
- **AC-8** (ubiquitous): The Configure step shall offer:
  - triggers `pull_request: opened` and `synchronize` (always on) and `reopened` (opt-in,
    default off);
  - "Post results as" with GitHub review (default, "recommended"), PR comment, and None
    (exit code only);
  - a static hint that blocking merges needs "Fail CI on" plus a required status check in the
    repository's branch protection.
- **AC-9** (event-driven): WHEN the user changes a Configure option, the system shall regenerate
  the workflow preview to match, unless the user has already edited the workflow by hand. In
  that case the edited text is kept. [NEEDS CLARIFICATION: Q31]
- **AC-10** (ubiquitous): The wizard shall keep the user's edits and choices when moving
  between steps and after a failed Install, until the wizard is closed.
- **AC-11** (ubiquitous): The Install step shall have:
  - a target repository input (`owner/name`, free text);
  - an "Open a PR with these files" action (recommended);
  - a "Copy files as a zip" action;
  - a static note to add `OPENROUTER_API_KEY` to the repository's Actions secrets;
  - a static note that the studio's GitHub token needs the `repo` and `workflow` scopes.

**Generated workflow**

- **AC-12** (ubiquitous): The generated workflow shall:
  - run on `pull_request` with the configured types;
  - skip the job when the PR head repository is not the base repository (fork PRs);
  - use only GitHub-owned `actions/*` actions (checkout, setup-node, upload-artifact), each
    pinned to a full commit SHA;
  - run the review with `node .devdigest/runner/index.js`;
  - pass `OPENROUTER_API_KEY` from repository secrets, the job's `GITHUB_TOKEN`, the PR number
    and `DEVDIGEST_POST_AS` set to the chosen "Post results as" value.

  It shall not contain `uses: devdigest/review-action` or any non-`actions/*` action.
- **AC-13** (ubiquitous): The generated workflow shall upload `devdigest-result.json` as an
  artifact named `devdigest-result` whenever the file exists, including when the review step
  exited non-zero because the gate tripped.
- **AC-14** (ubiquitous): The exported manifest shall carry:
  - the agent's current model, system prompt and strategy;
  - its enabled linked skills;
  - its current `ci_fail_on`;
  - its studio agent id.

**Install: open a PR**

- **AC-15** (event-driven): WHEN the user clicks Install with "Open a PR with these files" and
  a repository, the system shall do three things.
  - Commit all files, with the workflow exactly as shown in Preview, as ONE commit on branch
    `devdigest/ci`. The branch is created from the repository's default branch, which is read
    from GitHub.
  - Open a PR into the default branch titled "Add DevDigest CI review".
  - Record an installation (agent, repository, target `gha`, status `pr_open`, exported agent
    version, PR url).

  On success it shall show the PR link. The default branch itself is never written to.
- **AC-16** (event-driven): WHEN the user installs again and `devdigest/ci` already has an open
  PR, the system shall add one new commit to that branch, reuse that PR, and update the
  existing installation row instead of creating a second one.
- **AC-17** (event-driven): WHEN the user installs and `devdigest/ci` exists but has no open
  PR, the system shall reset the branch to the current default-branch head, commit the files,
  and open a new PR.
- **AC-18** (unwanted): IF the export or install request fails, THEN the system shall create
  no commit and no installation, and shall show one of these named reasons:
  - the edited workflow is not valid YAML;
  - the agent's provider is not OpenRouter;
  - the runner bundle is not available on the server;
  - another agent is already installed in that repository (HTTP 409);
  - the repository is not found or not accessible with the studio token;
  - the token lacks the `workflow` scope;
  - the GitHub token is not configured.

  Any other failure shall show a generic message. The raw GitHub response body shall never be
  shown.

  The first three cases are checked before any GitHub call. [NEEDS CLARIFICATION: Q32]
- **AC-19** (event-driven): WHEN the user clicks "Copy files as a zip", the system shall
  download a zip with exactly the files from AC-7, the workflow as currently edited included.
  It shall make no GitHub call and create no installation.

**CI run ingest**

- **AC-20** (event-driven): WHEN the CI Runs page opens, or the user clicks Refresh there, the
  system shall do the following for every installation in the workspace:
  - read the 30 most recent runs of `devdigest-review.yml` from GitHub with the studio token;
  - for each run with a `devdigest-result` artifact that passes the `CiResultArtifact`
    contract, insert one `agent_runs` row.

  The row has:
  - `source='ci'`;
  - the installation's agent;
  - repository, PR number, GitHub run id and run url;
  - verdict, findings count, cost and duration, taken from the artifact;
  - `pr_id` always null.

  Runs without such an artifact are skipped.
- **AC-21** (ubiquitous): Ingest shall be idempotent. A GitHub run id already stored is never
  inserted twice, so refreshing repeatedly does not duplicate rows.
- **AC-22** (unwanted): IF reading one installation's runs or artifacts fails (rate limit, 404,
  expired artifact, invalid artifact), THEN the system shall skip that run or installation,
  still ingest the rest, and show a single error banner on the CI Runs page naming the
  repositories that failed.
- **AC-23** (ubiquitous): CI runs (`source='ci'`) shall never appear in the PR feed, a PR's
  agent-runs list or a PR's cost. This follows from `pr_id` always being null for CI runs
  (`server/src/modules/reviews/repository/run.repo.ts:58`, `:108`).

**CI Runs page**

- **AC-24** (state-driven): WHILE ingested CI runs exist, the CI Runs page shall show the
  latest 50, newest first. The columns are: time, PR number, repository, agent, verdict,
  findings count, cost, duration, and a link that opens the GitHub Actions run in a new tab.
  Cost shall show "—" when null, never `$0`. An agent deleted since the run shall show as
  "deleted agent".
- **AC-25** (state-driven): WHILE there are no ingested CI runs, the CI Runs page shall show
  the empty state "No CI runs yet" with the text from `client/messages/en/ci.json:3-4`.
- **AC-26** (state-driven): WHILE a refresh is in progress, the CI Runs page shall show a
  loading state on the Refresh button and keep the current rows visible.
- **AC-27** (ubiquitous): CI Runs is reachable from the app sidebar ("CI Runs", which
  `client/src/components/app-shell/helpers.ts:38` already maps). All new UI text goes through
  next-intl.

**Runner**

- **AC-28** (ubiquitous): The runner's `devdigest-result.json` shall add four optional fields:
  - `verdict` (`approve` | `comment` | `request_changes`), which is the deterministic review
    event the runner computed, not the model's self-reported verdict;
  - `agent_id`, taken from the manifest;
  - `repo` (`owner/name`);
  - `head_sha` of the reviewed PR head.

  Existing fields are unchanged.

## Edge cases
- Re-export while the PR is open → AC-16.
- `devdigest/ci` left over from a merged or closed PR → AC-17.
- A second agent exported to a repository that already has one → AC-18 (409). The runner
  accepts only one manifest (`agent-runner/src/manifest.ts:40`).
- The agent uses the openai or anthropic provider, which the runner cannot call
  (`agent-runner/src/index.ts:39`) → AC-18.
- The token has no `workflow` scope → AC-18.
- The runner bundle has not been built (`agent-runner/dist/` absent) → AC-18.
- The edited workflow is not valid YAML → AC-18.
- Commit succeeded but PR creation failed → Q32.
- Gate trips and the review step exits 1 → AC-13 (artifact still uploaded).
- Run in progress, failed hard, or artifact expired or invalid → AC-20 (skipped), AC-22.
- Repeated Refresh → AC-21.
- One repository unreachable during refresh → AC-22.
- Fork PR → AC-12 (job skipped).
- `cost_usd` null → AC-24.
- Agent deleted after runs were ingested → AC-24.
- `ci_fail_on` changed after export → AC-4, AC-3.
- Configure changed after a manual workflow edit → AC-9, Q31.

## External contracts

All contract and DB changes below touch do-not-touch paths and **require coordination**:
- `server/src/vendor/shared/contracts/eval-ci.ts`, and the diverged client copy
  `client/src/vendor/shared/contracts/eval-ci.ts`, which has no `AgentManifest`;
- a new migration in `server/src/db/migrations/`.

| Contract | Change | Rules | On invalid input |
|----------|--------|-------|------------------|
| `POST /agents/:id/export-ci` | new route (contract `CiExportInput` / `CiExport` exists) | Body: `target` (only `gha` accepted); `action` `files` (generate only: used by Preview and zip, no side effect) or `open_pr`; `repo` `owner/name`, required for `open_pr`; `post_as` `github_review` (default), `pr_comment` or `none`; `triggers` subset of `opened`/`synchronize`/`reopened`, where `opened` and `synchronize` are always included and the default has no `reopened` (the contract default must change, `eval-ci.ts:180`); optional `workflow` text (the user-edited YAML). `base` is not taken from the client: the server reads the default branch. Response: generated `files` (path, contents, editable), `installation` and `pr_url` (null for `files`). | 404 agent not found; 400 unparsable workflow YAML, non-OpenRouter agent or non-`gha` target; 409 another agent installed in the repository; a named error for missing runner bundle, repository not accessible, missing `workflow` scope or missing GitHub token (AC-18). |
| `GET /agents/:id/ci-installations` | new route | Returns installations of this agent: id, repo, target `gha`, status `pr_open`, exported agent version, pr_url, installed_at. | 404 agent not found |
| `GET /ci/runs` | new route | Optional `agent_id`. Returns at most 50 CI runs (20 when the CI tab asks for one agent), newest first: id, ran_at, pr_number, repo, agent id and name (null if deleted), verdict, findings_count, cost_usd (nullable), duration (from artifact), run url. | 400 on a malformed `agent_id` |
| `POST /ci/runs/refresh` | new route | Runs the ingest (AC-20 to AC-22). Returns the number of new runs and the list of repositories that failed. | — |
| `CiInstallation` (shared) | changed | Adds status (`pr_open`), exported agent version and pr_url. | — |
| `CiRun` (shared) | changed | Adds repo, verdict, agent id and duration (from artifact). | — |
| `CiResultArtifact` (shared; written by the runner, parsed on ingest) | changed: 4 optional fields (AC-28) | `verdict` uses the `Verdict` enum (`server/src/vendor/shared/contracts/findings.ts:26`); `agent_id`, `repo` and `head_sha` are strings. All optional, so older artifacts still parse. | Artifact fails parsing → run skipped (AC-20, AC-22) |
| `AgentManifest` (shared; written by the studio, read by the runner) | changed: optional `agent_id` | Optional, so existing manifests still validate. | Runner hard-fails as today |
| DB `agent_runs` | new nullable columns | repo, pr_number, github_run_id (unique), run_url, verdict | — |
| DB `ci_installations` | new columns | status, exported agent version, pr_url. The workspace is reached through the agent (`server/src/db/schema/ci.ts:6`). At most one installation per repository in a workspace (AC-18). | — |
| Workflow env (runner input) | wiring | `DEVDIGEST_POST_AS` is set by the workflow (AC-12). The runner already reads it. | Unknown value → runner default `github_review` (`agent-runner/src/index.ts:25-28`) |

## Non-functional requirements
- **Security: token.**
  - The studio GitHub token is used only on the server. It is never sent to the client and
    never written into an exported file.
  - The exported workflow refers to secrets only through `${{ secrets.* }}` and the job's
    `GITHUB_TOKEN`.
  - The workflow grants the job no more than `contents: read` and `pull-requests: write`.
- **Security: errors.** Error messages shown to the user never include a raw GitHub response
  body or token text (AC-18).
- **Security: supply chain.** Third-party actions are never used. GitHub-owned actions are
  pinned to a full SHA (AC-12).
- **Security: published content.** The exported agent's system prompt and skills are published
  into the target repository as plain files. This is documented behaviour; no warning is shown
  (UX3 rejected).
- **Performance.** One refresh makes at most 1 run-list call plus 1 artifact-list call and 1
  artifact download per new run, per installation. At 30 runs per installation it stays well
  under GitHub's 5,000 requests/hour for a handful of installations (R2).
- **Accessibility.** Wizard steps, target options and radio choices are keyboard-operable and
  have accessible names. Disabled targets are announced as disabled.

## Inputs and provenance
| Input | Source | Trust | On error |
|-------|--------|-------|----------|
| Agent config and enabled skills | studio DB | trusted | 404 if agent missing |
| Edited workflow YAML | user, in the wizard | user-controlled | 400 if not parseable (AC-18) |
| Target repository `owner/name` | user, free text | untrusted | named error if not accessible (AC-18) |
| Default branch, branch and PR state | GitHub REST (studio PAT) | external | named or generic error (AC-18) |
| Runner bundle | server-side prebuilt `agent-runner` bundle | trusted build output | named error, no commit (AC-18) |
| Workflow runs and `devdigest-result` artifacts | GitHub Actions REST (studio PAT) | untrusted (written in the target repo's CI) | run skipped, banner (AC-22) |

## Untrusted inputs
- **Artifacts.** `devdigest-result.json` comes from a CI job in a repository the studio does not
  control.
  - It is parsed against `CiResultArtifact` before use. Any failure skips the run.
  - Only numeric, enum and short string fields are stored.
  - Text from it is rendered as plain text (React escaping), never as HTML.
- **Run urls.** A run url shown as a link must be `https://github.com/...`. Any other value is
  not rendered as a link.
- **Repository input.** The `owner/name` input is validated as `owner/name` before any GitHub
  call.
- **The user-edited workflow** is committed as written, and the user reviews it in the PR. The
  studio never executes it.
- **PR title, body and diff in CI** stay inside the runner, which already fences them with
  `wrapUntrusted()` (`agent-runner/CLAUDE.md:66-67`). This spec doesn't change that.

## Open questions
- [NEEDS CLARIFICATION] (non-blocking) When the user has hand-edited the workflow and then
  changes a Configure option, should the edit be kept (current AC-9 wording) or regenerated
  with a confirmation? Affects: AC-9 (Q31)
- [NEEDS CLARIFICATION] (non-blocking) If the commit to `devdigest/ci` succeeds but opening the
  PR fails, what is the end state? Proposed: no installation and a generic error; a retry
  reuses the branch per AC-17. Affects: AC-18 (Q32)
- [NEEDS CLARIFICATION] (non-blocking) The design's "Fail CI on" control shows three options
  (Critical / Warning + / Never). The existing field has four (`never`, `critical`, `warning`,
  `any`; `client/src/app/agents/[id]/_components/AgentEditor/_components/ConfigTab/constants.ts:10`).
  Should the CI tab offer all four, like the Config tab? Affects: AC-4 (Q33)
- [NEEDS CLARIFICATION] (non-blocking) The exact HTTP status and body GitHub returns for a
  missing `workflow` scope on the Git Data API are not documented (R1). The detection rule is
  left to the plan and must be checked against a real token. Affects: AC-18 (Q34)

## Implementation

Implemented on 2026-12-19 by plan `docs/plans/2026-12-19-ci-export-and-runs.md` (`/sdd-run-lite`, 1 fix round).
Every AC below is `met` per the per-lane reviews.

| AC | Where |
|----|-------|
| AC-1, AC-2, AC-3, AC-4 | client: `client/src/app/agents/[id]/_components/AgentEditor/_components/CiTab/CiTab.tsx:17-101` (`CiTab`), `CiTab/helpers.ts` (`isOutdated`), `AgentEditor/constants.ts:16`, `AgentEditor.tsx:33`, `AgentDetailView/constants.ts:2`; server: `server/src/modules/ci/service.ts:165` (`listInstallations`), `:172` (`listRuns`), `:258` (`toInstallation`), `:266` (`exported_version`), `routes.ts:37,46`. Tests: `CiTab/CiTab.test.tsx`, `CiTab/helpers.test.ts`, `server/test/ci-service.test.ts:212,254,422`, `server/test/ci-routes.test.ts:86,101` |
| AC-5, AC-6, AC-9, AC-10, AC-11 | `.../CiTab/_components/ExportWizard/ExportWizard.tsx:34-313` (`ExportWizard`, `PreviewStep`), `ExportWizard/helpers.ts` (`wizardReducer`, `buildExportBody`, `isValidRepo`), `ExportWizard/constants.ts` (`CI_TARGETS`). Tests: `ExportWizard/ExportWizard.test.tsx`, `ExportWizard/helpers.test.ts` |
| AC-7 | `server/src/modules/ci/helpers.ts:92` (`buildCiFiles`), `server/src/modules/ci/service.ts:111`; `ExportWizard.tsx:260-313` (runner by name only). Tests: `server/test/ci-service.test.ts:21`, `ExportWizard.test.tsx:78` |
| AC-8, AC-12, AC-13 | `server/src/modules/ci/workflow.ts:20` (`generateWorkflow`), `server/src/modules/ci/constants.ts:50` (`ACTION_PINS`); `ExportWizard.tsx:161-197`. Tests: `server/test/ci-workflow.test.ts:25-84`, `ExportWizard.test.tsx:93` |
| AC-14 | `server/src/modules/ci/helpers.ts:69` (`buildManifestYaml`). Test: `server/test/ci-helpers.test.ts:106` |
| AC-15, AC-16, AC-17, AC-18 | `server/src/modules/ci/service.ts:85` (`exportCi`), `server/src/adapters/github/octokit.ts:268` (`commitFiles` with `resetToBase`), `:381-400` (`getDefaultBranch`, `tokenScopes`), `server/src/modules/ci/repository.ts:73` (`upsertInstallation`); client `ExportWizard.tsx:74-80,250-254` (`onInstall`, error banner), `ExportWizard/helpers.ts:87-90` (`errorKey`), `client/messages/en/ci.json:111-122`. Tests: `server/test/ci-service.test.ts:75-252`, `server/test/github-ci-methods.test.ts:48-111`, `server/test/ci-routes.test.ts:37-84`, `ExportWizard.test.tsx:110,128,143` |
| AC-19 | `ExportWizard.tsx:82-88` (`onZip`), `ExportWizard/helpers.ts:66-75,93-109` (`buildExportBody`, `buildZip`, `downloadZip`). Tests: `ExportWizard.test.tsx:154,169`, `ExportWizard/helpers.test.ts:87` |
| AC-20, AC-21, AC-22 | `server/src/modules/ci/service.ts:187` (`refreshRuns`), `helpers.ts:125` (`artifactToRunRow`), `repository.ts:101,110`, `octokit.ts` (`listWorkflowRuns`, `readRunArtifact`), `server/src/db/migrations/0016_military_paper_doll.sql:9`; client `client/src/app/ci-runs/_components/CiRunsView/CiRunsView.tsx:14-72`, `client/src/lib/hooks/ci.ts:18-24` (`useRefreshCiRuns`). Tests: `server/test/ci-service.test.ts:275-391`, `server/test/ci-store.it.test.ts:94`, `server/test/github-ci-methods.test.ts:113-190`, `CiRunsView.test.tsx:45-65` |
| AC-23 | `server/src/modules/ci/helpers.ts:146` (`prId:null`), `server/src/db/schema/runs.ts`. Test: `server/test/ci-store.it.test.ts:135` |
| AC-24 | `server/src/modules/ci/repository.ts:120` (`listCiRuns`), `service.ts:271` (`toRun`); `client/src/components/ci-runs-table/CiRunsTable.tsx:22-83`, `ci-runs-table/helpers.ts` (`isGithubUrl`, `formatDuration`). Tests: `server/test/ci-store.it.test.ts:107,119`, `server/test/ci-service.test.ts:414,439`, `CiRunsTable.test.tsx`, `ci-runs-table/helpers.test.ts` |
| AC-25, AC-26 | `CiRunsView.tsx:63-64` (empty state), `:41-48` (refreshing). Tests: `CiRunsView.test.tsx:72,79` |
| AC-27 | `client/src/vendor/ui/nav.ts:44` (last item of GLOBAL, per the CI Runs design). Test: `client/src/components/app-shell/helpers.test.ts:39-49` |
| AC-28 | `agent-runner/src/artifact.ts:50-53` (`buildResultArtifact`), `agent-runner/src/context.ts:44,92` (`headSha`), `agent-runner/src/run.ts:38-42,155-158` (`VERDICT_BY_EVENT`, `runCi`). Tests: `agent-runner/src/artifact.test.ts:27,43,60`, `agent-runner/src/run.test.ts:365,395` |

Known open items:
- SI2 (failed in the step 11 smoke check, `node:22-slim`): a target repo whose root `package.json` has `"type":"commonjs"` makes the runner crash with `SyntaxError: Cannot use import statement outside a module`, exit 1. Also, `isDirectRun` (`agent-runner/src/index.ts:65`) exits 0 silently when the runner path needs URL encoding (e.g. a space) or on a Windows host. Follow-up: `.devdigest/runner/package.json` with `{"type":"module"}` (needs a revise of AC-7) and a `pathToFileURL`-based `isDirectRun`.
- `ci_installations` has no unique `(agent_id, repo)` index; `upsertInstallation` is select-then-insert, so concurrent installs could duplicate a row (race accepted as IMP2).
- A failed installations fetch on the CI tab shows the "Not in CI yet" empty state.
