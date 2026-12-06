# client — architecture

Next.js 15 App Router web app (`@devdigest/web`) on :3000. It is a thin UI over the
server API on :3001: all data goes through TanStack Query hooks, and UI strings
through next-intl. Commands are in [`../AGENTS.md`](../AGENTS.md); the screen list is in
[`../README.md`](../README.md).

## Route map (`src/app`)

| Route | Screen |
|-------|--------|
| `/` | Redirects to the first repo's PR list (empty state when there are no repos) |
| `/repos/[repoId]/pulls` | PR list: `PRRow` with score, severity counters, total COST |
| `/repos/[repoId]/pulls/[number]` | PR detail tabs (Overview, findings, diff, run history, trace drawer) |
| `/agents`, `/agents/[id]` | Agent list and editor (tabs: Config, Skills — link / unlink / reorder the agent's skills; Context — attach repo docs, see below) |
| `/skills`, `/skills/new`, `/skills/[id]` | Skills Lab: skill list + editor (tabs: Config, Context, Preview, Stats, Versions) and the import modal (`.md` / `.zip`, preview before save) |
| `/repos/[repoId]/context` | Project Context page: doc tree, preview, "Used by" counts, doc-index status and Refresh. Sidebar item "Project Context" (`src/vendor/ui/nav.ts:26`) |
| `/settings/[section]` | Settings sub-nav (`SETTINGS_SECTIONS` from `@devdigest/ui`): API keys (OpenRouter + GitHub PAT), … |
| `/onboarding` | Add a repository (`_components/AddRepoView`) |

Page-private components live in `_components/` next to the page that uses them.
Shared components live in `src/components/`.

## Data layer

```mermaid
flowchart LR
  UI["page / _components"] --> H["src/lib/hooks/*<br/>useQuery / useMutation"]
  H --> API["src/lib/api.ts<br/>apiFetch → API_BASE"]
  API --> S[(server :3001)]
  H <--> QC["QueryClient cache<br/>src/lib/providers.tsx"]
```

- `apiFetch` (`src/lib/api.ts:21`) prefixes `API_BASE` (`NEXT_PUBLIC_API_BASE`, default `http://localhost:3001`). If the API can't be reached it throws an `ApiError` with a readable message.
- Hooks are grouped by area: `core.ts` (settings, repos, pulls), `project-context.ts`, `agents.ts`, `reviews.ts`, `trace.ts`, `repo-intel.ts`.
- All query keys come from the factories in `src/lib/hooks/keys.ts`, and their values are pinned by `keys.test.ts`. The main ones:
  - `pullKeys.list(repoId)` = `["pulls", repoId]`: the list (`usePulls`, `src/lib/hooks/core.ts:103`). Rows carry the server's `severity_counts`.
  - `pullKeys.detail(prId)` = `["pull", prId]`: the detail, including the total and latest-round cost (`usePullDetail`, `core.ts:116`). `usePullByNumber` (`core.ts:130`) loads the detail by the route's PR number in one request and seeds this key.
  - `reviewKeys.forPr(prId)` = `["reviews", prId]`: reviews with findings.
  - `smartDiffKeys.forPr(prId)` = `["smart-diff", prId]`: role-grouped files of the Files changed tab (`useSmartDiff`, `src/lib/hooks/smart-diff.ts`). Invalidated by `useInvalidateAfterRun(prId).all` and by `useFindingAction`.
- When a run settles, `useInvalidateAfterRun(prId).all` (`src/lib/hooks/reviews.ts:68`) refreshes in-flight runs, run history, reviews, the PR detail (Overview cost) and every PR list (severity counters).
- Route files are thin. Each `page.tsx` reads params and renders a `_components/<Name>View`. `error.tsx`, `not-found.tsx`, `global-error.tsx` and per-segment `loading.tsx` live under `src/app/`.

## Shared components

- `SeverityCounters` (`src/components/severity-counters/SeverityCounters.tsx:41`):
  - one component for the run card (acts as a filter; click again to clear), the Timeline, and the PR list (shows a findings preview on hover)
  - presentational: it takes `counts` (precomputed, e.g. the PR list's `severity_counts`) or derives them from `findings`, and never fetches itself; the PR list's `PRRow` loads the findings for the popover lazily on first hover
- `FindingCard` (`src/components/finding-card/`): one review finding with Accept/Dismiss; used by the Findings tab list and, via `DiffViewer`, under the anchored line of the Files changed tab
- `ConfirmDialog` / `useConfirm()` (`src/components/confirm-dialog/`): the replacement for `window.confirm`, with focus trap, Escape and focus restore
- `RunCostBadge` (`src/components/run-cost-badge/RunCostBadge.tsx:38`):
  - variants `compact` (PR list), `inline` (timeline) and `detailed` (Overview)
  - "no data" renders "—", never `$0`

## Project context UI (SPEC-01)

- **Hooks.** `src/lib/hooks/project-context.ts`: `useProjectDocs` (`:37`), `useDocPreview` (`:49`), `useDocPicker` (`:82`, filter and server-side search state), `useAgentContext`/`useSaveAgentContext` (`:125`, `:133`), `useSkillContext`/`useSaveSkillContext` (`:140`, `:148`), `useDocIndexStatus` (`:156`, polls every `INDEX_POLL_MS` = 2 s while running), `useReindexDocs` (`:166`). Keys are `projectContextKeys` (`src/lib/hooks/keys.ts:81`).
- **Shared, presentational components** in `src/components/project-context/`: `ContextDocPicker` (rows, filter, drag and ArrowUp/ArrowDown reorder on the handle, `aria-live` announcement), `DocPreview` (markdown via `react-markdown` with no raw HTML; only `http:`/`https:` links are clickable, `DocPreview/helpers.ts:9`), `NoRepoState`. They take data and callbacks as props and call no data hook; the tabs own the hooks. List ordering (`mergeAttached`, `components/project-context/helpers.ts:38`) puts missing attached docs first, then attached docs in stored order, then the rest by path. Reordering uses `moveItem` (`src/lib/reorder.ts:2`).
- **Tabs.** Agent: `src/app/agents/[id]/_components/AgentEditor/_components/ContextTab/ContextTab.tsx` (adds the read-only "Inherited from skills" list and the `≈ T / 8,000 tokens` footer with a warning when over). Skill: `src/app/skills/_components/SkillEditor/_components/ContextTab/ContextTab.tsx` (adds the "Serializes as" box). Both work on the repo selected in the sidebar and show `NoRepoState` when none is selected. The agent tab key is in `AgentDetailView/constants.ts:2`.
- **Saving.** Ticking, unticking or moving saves the full ordered list at once (no Save button). A failed save restores the last saved list and shows a toast; a 400 lists the offending paths from `details.paths` (`ContextTab.tsx:52-54`).
- **Not cloned.** When the server answers `state: 'not_available'`, the tabs and the page show "isn't cloned or synced yet" and no rows. e2e flow 09 checks this on the seeded repo.
- **Trace drawer.** `SpecsRead` (`RunTraceDrawer/_components/SpecsRead/SpecsRead.tsx:11`) shows each `project_docs` entry (`≈ T tokens` if injected, else the status); a trace without `project_docs` lists `specs_read` as before. `TraceBody.tsx:80-82` labels the prompt block "Project context — attached docs (untrusted)".
- **Known gap.** The budget shown in the footer is the constant `CONTEXT_BUDGET_TOKENS = 8000` (`src/components/project-context/constants.ts:2`). It does not follow `PROJECT_CONTEXT_BUDGET_TOKENS` on the server.
- **Not automated.** Drag-and-drop reordering is a manual check; keyboard reorder is tested.

## Invariants

- No literal UI strings: use `messages/en/*.json` through `useTranslations`. Only the `en` locale exists.
- `src/vendor/shared` is a separate copy of the server contracts, so a contract change goes into both.
- Component tests mock `fetch` and wrap renders in `NextIntlClientProvider` with the needed message files.
- `pnpm typecheck` catches contract mismatches (e.g. an invalid `Severity` in fixtures) that vitest misses.
