# Development Plan: Smart Diff — role-grouped "Files changed" tab with inline findings

Status: done

## Goal
The PR detail "Files changed" tab opens in **Smart order**. Files are grouped by role in a fixed order: core, tests, wiring, docs, boilerplate. Each group has a header with a coloured dot, the label and description, a findings-file counter and a file count. A segmented toggle switches back to today's flat GitHub order. Findings from the latest review show up inside the diff: a dot on the file header, a coloured bar and severity label on the anchored line, and a FindingCard (Accept/Dismiss) under that line. Findings whose line isn't in the patch go in a block at the end of the file. The grouping comes from a new LLM-free route, `GET /pulls/:id/smart-diff`, backed by a pure `classifyFile(path)` that L08 can reuse.

## Context read
- `AGENTS.md`, `server/AGENTS.md`, `client/AGENTS.md` — modules are registered statically. ESM `.js` imports. Zod contracts are the route schemas. Data goes only through the hooks in `src/lib/hooks/*`. Strings go through next-intl. Both `vendor/shared` copies are do-not-touch without coordination.
- `server/INSIGHTS.md`, top 3:
  1. Response schemas are enforced at runtime. A value outside an enum gives a 500 (2026-11-24, `server/src/app.ts:129`).
  2. Hermetic route tests need `overrides: { auth: fakeAuth }` plus a service-level `ContainerOverrides.<service>` (intentService precedent, `server/src/platform/container.ts:181`, `server/test/intent-routes.test.ts:22`).
  3. Cross-module data comes through injected functions, never another module's repository (`server/src/platform/container.ts:153`). Contracts are CRLF, so use the Edit tool rather than scripted `\n` replacements (`server/src/vendor/shared/contracts/trace.ts:66`).
- `client/INSIGHTS.md`, top 3:
  1. The counting rule is each agent's newest `kind='review'` review, non-dismissed findings only (`client/src/components/severity-counters/helpers.ts:42`).
  2. Iterate `SEVERITY_LEVELS`, not `Object.keys(SEV)`, because SEV has INFO (`client/src/vendor/ui/primitives/tokens.ts:6`).
  3. A settled run refreshes caches only through `useInvalidateAfterRun(prId).all` (`client/src/lib/hooks/reviews.ts:68`), and a new key must be added there. Don't mix `borderColor` with `borderLeftColor` (`FindingCard/styles.ts:5`).
- `client/docs/architecture.md`, `server/docs/architecture.md` — key factories in `keys.ts`. Shared components take data through props. The folder map and module list need a smart-diff row. `server/specs/`, `client/specs/` and `server/docs/adr/` have nothing relevant.
- `TESTING.md` — the suites are typological. Mock the outside world, and tests on the server are hermetic unless `*.it.test.ts`.
- `.claude/skills/frontend-architecture/references/devdigest.md` — kebab-case shared folders. `components/` never imports `app/` (lint, `client/eslint.config.mjs:25`). Shared UI doesn't call data hooks.

## Scope
| Path | New / modify | Why |
|------|--------------|-----|
| `server/src/vendor/shared/contracts/brief.ts` | modify (sanctioned exception) | `SmartDiffRole` becomes `['core','tests','wiring','docs','boilerplate']` (`:129`) |
| `client/src/vendor/shared/contracts/brief.ts` | modify (sanctioned exception) | Same edit. Both files are byte-identical today (verified with `cmp`) and must stay that way |
| `server/src/modules/smart-diff/constants.ts` | new | `SMART_DIFF_ROLE_ORDER` (display order) and `ROLE_RULES` (evaluation order, regexes) |
| `server/src/modules/smart-diff/helpers.ts` | new | Pure `classifyFile`, `normalizePath`, `latestActiveFindings`, `buildSmartDiff` |
| `server/src/modules/smart-diff/deps.ts` | new | `SmartDiffDeps` and structural `SmartDiffPullFile` / `SmartDiffReview` types |
| `server/src/modules/smart-diff/service.ts` | new | `SmartDiffService.get(workspaceId, prId)` |
| `server/src/modules/smart-diff/routes.ts` | new | `GET /pulls/:id/smart-diff` |
| `server/src/modules/index.ts` | modify | Register `smartDiff` (`:27`) |
| `server/src/platform/container.ts` | modify | `smartDiffService` getter and `ContainerOverrides.smartDiffService` |
| `client/src/lib/hooks/keys.ts` | modify | `smartDiffKeys.forPr(prId) = ["smart-diff", prId]` |
| `client/src/lib/hooks/smart-diff.ts` | new | `useSmartDiff(prId)` |
| `client/src/lib/hooks/reviews.ts` | modify | Invalidate the smart-diff key in `useInvalidateAfterRun.all` (`:75`) and in `useFindingAction.onSuccess` (`:193`) |
| `client/src/components/severity-counters/helpers.ts`, `index.ts` | modify | Export `activeLatestFindings(reviews)`, the counting rule's single home |
| `client/src/app/repos/[repoId]/pulls/[number]/_components/FindingCard/**` → `client/src/components/finding-card/**` | move | Promotion: the shared DiffViewer needs it, and `components/` can't import `app/` |
| `client/src/app/repos/[repoId]/pulls/[number]/_components/FindingsPanel/FindingsPanel.tsx` | modify | Import from `@/components/finding-card` (`:10`) |
| `client/src/components/diff-viewer/smart-diff.ts` | new | Pure: `groupFilesByRole`, `findingsForFile`, `partitionFindings`, `topSeverity`, `diffTotals` |
| `client/src/components/diff-viewer/constants.ts` | modify | `ROLE_DOT_COLOR`, `DEFAULT_COLLAPSED_ROLES`, `SEVERITY_LINE_LABEL_KEY` |
| `client/src/components/diff-viewer/styles.ts` | modify | Group header (sticky), file dot, finding bar and label styles |
| `client/src/components/diff-viewer/DiffViewer/DiffViewer.tsx` | modify | Optional `groups` and `findings` props. Grouped or flat render |
| `client/src/components/diff-viewer/FileGroup/` (new: `FileGroup.tsx`, `index.ts`) | new | Collapsible group header and its files |
| `client/src/components/diff-viewer/FileCard/FileCard.tsx` | modify | Findings dot. Pass line findings. Unanchored block |
| `client/src/components/diff-viewer/CodeLine/CodeLine.tsx` | modify | Bar, label and FindingCards under the line |
| `client/src/components/diff-viewer/OutdatedFindings/` (new) | new | P2 "findings not on a diff line" block |
| `client/src/components/diff-viewer/index.ts` | modify | Export the `DiffFindingApi` type |
| `client/src/app/repos/[repoId]/pulls/[number]/_components/DiffTab/DiffTab.tsx` | modify | Data wiring, toggle, header, i18n of the existing literals |
| `client/src/app/repos/[repoId]/pulls/[number]/_components/DiffTab/_components/OrderToggle/` | new | Segmented "Smart order / Original order" |
| `client/messages/en/prReview.json` | modify | `smartDiff.*` keys (`:53`) |
| `server/docs/architecture.md`, `client/docs/architecture.md` | modify | Folder-map/module row, new key, promoted FindingCard |

## Out of scope
- `split_suggestion` logic. The route always returns `too_big:false, proposed_splits: []`. The `largeTitle`/`largeBody` strings stay unused.
- `pseudocode_summary` (left null), LLM calls of any kind, and the L08 pre-prompt filter itself.
- Changing the server's `severityCountsByPr` (`server/src/modules/pulls/helpers.ts:144`), which does not filter `kind`. See Risks.
- The Overview "PR Brief" area and `PrBrief` composition.
- Architecture, plan-verification and security review (separate agents) and `/pr-self-review` (user).

## UI & API map

**Smart order (default)**
```
┌ </> REVIEWER-ORDERED DIFF · 9 files · +247 −38 ─ [Show comments & findings (5)] ┐
│                                          [ Smart order | Original order ]        │
├──────────────────────────────────────────────────────────────────────────────────┤
│ ▾ ● Core logic — The substance of the change — review closely     ● 2   3 files │  <- sticky
│   ┌ ▸ 📄 src/api/rate-limit.ts  ●            +84 −0   💬 2 ┐  (● dot = has findings,
│   ┌ ▾ 📄 src/config.ts          ●            +12 −3        ┐   💬 = GitHub comments)
│   └ ▸ 📄 src/lib/clock.ts                    +6 −1         ┘
│ ▾ ● Tests — Verifies the change — check coverage matches the core       2 files │
│   ...
│ ▾ ● Wiring — Hooks the core into the app                           ● 1   2 files │
│ ▸ ● Docs & specs — Specifications and documentation — check …          1 file   │  (collapsed)
│ ▸ ● Boilerplate — Generated / mechanical — skim                        1 file   │  (collapsed)
└──────────────────────────────────────────────────────────────────────────────────┘
(no review yet → the right side of the header reads "Review not run yet", group counters hidden)
```

**A code line with a finding (comments & findings shown)**
```
  11 │   const limit = 100;
▌ 12 │ + const window = req.headers['x-window'];                      blocker
▌    ┌──────────────────────────────────────────────────────────────────┐
▌    │ [⛔] Untrusted header controls the rate window   security  ▾      │
▌    │ src/config.ts:12   0.92                                           │
▌    │ <rationale markdown>                                              │
▌    │ Suggested fix: <suggestion markdown>                              │
▌    │ [✓ Accept] [✕ Dismiss]                                            │
▌    └──────────────────────────────────────────────────────────────────┘
  13 │   export default …
  ── 1 finding not on a diff line ─────────────────────────────  (P2, end of file)
     [⚠] Missing timeout on fetch … (FindingCard)
```
`▌` is the left bar in `SEV[sev].c`. The right label is "blocker", "warning" or "suggestion" and uses the line's top severity.

**Original order**: the same section header ("Files changed · 9 files · +247 −38"), toggle on "Original order", and a flat FileCard list in GitHub order exactly as today. Line findings, dots and the unanchored block still render.

| Method | Route | What it does, in plain words |
|--------|-------|------------------------------|
| GET | `/pulls/:id/smart-diff` | Takes the PR's changed files and sorts each into core / tests / wiring / docs / boilerplate by its path. Returns the non-empty groups in that fixed order. For each file it gives +/− counts and the start lines of current findings (each agent's newest review, dismissed ones excluded), plus the total changed lines. No AI call; works before any review. 404 if the PR isn't in your workspace, 422 if the id isn't a UUID. Called by the client hook `useSmartDiff(prId)` from the Files changed tab. |

## Constraints
- Rules are evaluated first match wins: boilerplate → tests → wiring → docs → core. Display order is a separate constant, core → tests → wiring → docs → boilerplate. Both go in one `constants.ts`. Source: request; skill `onion-architecture` §2.1 (literals belong in domain `constants.ts`).
- The classifier goes in `smart-diff/helpers.ts`, not a custom-named file, so the domain-ring lint block covers it (`server/eslint.config.mjs:67`, files `src/modules/**/helpers.ts`, `constants.ts`). No fastify, drizzle, db or adapters imports and no I/O. Source: skill `onion-architecture` §1.
- No new dependency. No glob lib is a server dependency (`server/package.json` has none of picomatch/minimatch/micromatch), so use regexes. Source: request; skill `security` A03.
- `normalizePath`: turn `\` into `/` and strip a leading `./`. Basename regexes are anchored (`(^|/)name$`). Regexes are static module-level literals with no user-built `RegExp`, so there is no ReDoS surface. Source: skill `security` (JS quirks: `RegExp(userInput)`).
- The service takes the narrow `SmartDiffDeps` and is built once in the Container. Cross-module data comes in as functions, never as a repository import. Source: `server/src/platform/container.ts:180` (intentService pattern); skill `onion-architecture` §3 DI; `server/INSIGHTS.md` 2026-11-24.
- The route is thin: `schema: { params: IdParams, response: { 200: SmartDiffResponse } }`, then `getContext`, then one service call. No try/catch. Model it on `server/src/modules/intent/routes.ts:16`. Source: skill `fastify-best-practices`; skill `onion-architecture` §3.
- The response is runtime-validated by `SmartDiffResponse` (`server/src/vendor/shared/contracts/review-api.ts:94`). Every role value must exist in the widened enum or the reply is a 500. Source: `server/INSIGHTS.md` 2026-11-24.
- Parse once, at the edge. Inner code uses `SmartDiff`/`SmartDiffRole` types and never re-parses. Source: skill `zod` (`parse-avoid-double-validation`).
- Unknown PR → `NotFoundError`, which comes from `PullsService.detail` (`server/src/modules/pulls/service.ts:86-88`). Source: `server/src/app.ts:129`.
- Both `brief.ts` copies stay byte-identical. They are CRLF, so edit with the Edit tool. Source: `client/AGENTS.md` Gotchas; `server/INSIGHTS.md` 2026-11-20.
- ESM relative imports keep the `.js` suffix on the server. Source: `AGENTS.md` Conventions.
- Client data flows only through `useSmartDiff`, `usePrReviews`, `useFindingAction` and `usePrComments`, all called in `DiffTab` (route). `DiffViewer`, `FileGroup`, `FileCard` and `CodeLine` take props only. Source: skill `frontend-architecture` §3 and the devdigest profile (shared components don't call data hooks).
- Promote FindingCard to `src/components/finding-card/` by moving it, not copying, and update imports in the same change. Source: skill `frontend-architecture` §1 ("move, don't copy"); `client/eslint.config.mjs:25` (no `components/` → `app/`).
- Import other shared folders only through their `index.ts` (`@/components/severity-counters`, `@/components/finding-card`). No `export *`. Source: `client/eslint.config.mjs:38-48`.
- All query keys come from `keys.ts`. The new key is added to `useInvalidateAfterRun.all`. Source: `client/src/lib/hooks/keys.ts:1-8`; `client/INSIGHTS.md` 2026-11-24.
- Iterate `SEVERITY_LEVELS` (`client/src/components/severity-counters/helpers.ts:4`) for top severity and labels. Colours come from the `SEV` token (`@devdigest/ui`), never hex. Source: `client/INSIGHTS.md` 2026-11-21.
- No literal UI strings. Fix the existing literals in `DiffTab.tsx:55,60` while touching the file. Source: `client/AGENTS.md`; skill `frontend-architecture` §4.
- Line bar: use `boxShadow: inset 3px 0 0 <color>`, not a border, to avoid layout shift and React's shorthand/longhand warning. Source: `client/INSIGHTS.md` 2026-11-21 (Recurring Errors).
- Colour is never the only signal. The file dot gets `aria-label`/`title`, the line label is text, and the counter has an aria-label. Source: skill `react-best-practices` (Accessibility); `SeverityBadge` doc comment `client/src/vendor/ui/primitives/Badge.tsx:51`.
- Use stable keys: `file.path` (not index, unlike today's `DiffViewer.tsx:28`), `finding.id` and `role`. Source: skill `react-best-practices` (Key Prop Patterns).
- Derive, don't store. Grouping, totals and per-line maps are computed in pure helpers with `useMemo` only over `parsePatch` output. The only state is UI state: the order toggle, per-group open, show comments. Source: skill `react-best-practices`.
- Group and file collapse use real `<button>`s with `aria-expanded`. The segmented toggle is a `role="group"` of two `Button`s with `aria-pressed` (pattern at `client/src/app/repos/[repoId]/conventions/_components/ConventionCard/ConventionCard.tsx:70`). Source: devdigest profile (jsx-a11y warnings to pay down).
- Keep `'use client'` on interactive leaves only. Don't add Server Actions or Route Handlers. Source: skill `next-best-practices`; devdigest profile ("Next.js is UI only").

## Skills for implementer
| Skill | Applies? | Files it governs | Key rules for this change / reason not applicable |
|-------|----------|------------------|----------------------------------------------------|
| onion-architecture | yes | `server/src/modules/smart-diff/**`, `server/src/platform/container.ts`, `server/src/modules/index.ts`, server tests | Domain in helpers/constants (pure). Service with narrow deps built in the Container. Thin route. Register in index. Tests per ring (domain: plain unit; route: `app.inject` with overrides) |
| fastify-best-practices | yes | `smart-diff/routes.ts`, `platform/container.ts`, `modules/index.ts` | Default-export async plugin, `withTypeProvider<ZodTypeProvider>()`, Zod params and response schema, errors via the global handler, `inject()` tests |
| zod | yes | both `brief.ts`, `smart-diff/routes.ts`, `client/src/lib/hooks/*.ts` | `z.enum` widened in place. Types via `z.infer`. Parse once at the edge |
| typescript-expert | yes | every changed `.ts`/`.tsx` | `as const` plus `satisfies readonly SmartDiffRole[]` / `Record<CounterSeverity, …>`. Explicit return types on exported helpers. No `any` |
| security | yes (light) | `smart-diff/routes.ts`, `smart-diff/helpers.ts` (path strings) | UUID-validated id. Workspace scoping via `getContext` and the workspace-scoped detail. Static regexes only. No new deps. Finding text rendered only through the existing `Markdown` (has `safeUrlTransform`) |
| frontend-architecture | yes (preloaded) | all `client/src/**` changes | Promote FindingCard. Shared diff-viewer takes props. Pure helpers in `smart-diff.ts`. Constants `CONSTANT_CASE`. Keys in `keys.ts`. Index-only imports |
| react-best-practices | yes | `*.tsx` in diff-viewer, finding-card, DiffTab, `lib/hooks/smart-diff.ts` | Derive don't store. Stable keys. No `count && …`. a11y on toggles. Components ≤200 lines (split DiffTab via `_components/OrderToggle`) |
| next-best-practices | yes | `client/src/app/**/DiffTab/**`, moved FindingsPanel import | `'use client'` at leaves. No Route Handlers or Server Actions for API-owned data |
| react-testing-library | yes (test-writer) | new `client/**/*.test.tsx` | `fireEvent` (user-event is not installed, `client/INSIGHTS.md` 2026-11-27). Wrap in `NextIntlClientProvider` with `prReview` and `shell` messages. Mock hooks/fetch at the boundary |
| drizzle-orm-patterns | no | — | No repository or query change. Data comes through existing service methods |
| postgresql-table-design | no | — | No schema or migration change |
| mermaid-diagram | no | — | The plan adds no diagram, and the doc edits are table rows only |
| engineering-insights | implementer, at the end | `server/INSIGHTS.md`, `client/INSIGHTS.md` | Candidates: classifier decision table location; that `severityCountsByPr` ignores `kind` while the client and smart-diff filter it |
| pr-self-review | never (user only) | — | User runs `/pr-self-review` before any PR |

## Steps
1. **Widen the `SmartDiffRole` contract (sanctioned vendor/shared exception)**
   - Files: `server/src/vendor/shared/contracts/brief.ts:129`, `client/src/vendor/shared/contracts/brief.ts:129`
   - Change: `z.enum(['core', 'tests', 'wiring', 'docs', 'boilerplate'])`. Use the Edit tool and keep CRLF.
   - Acceptance: `cmp server/src/vendor/shared/contracts/brief.ts client/src/vendor/shared/contracts/brief.ts` is silent. The existing `SmartDiff` contract test still parses `role: 'core'`.
   - Verify: `cd server && pnpm exec vitest run test/contracts.test.ts` · `pnpm typecheck` (server and client)

2. **Domain: constants and pure classifier/builder**
   - Files: `server/src/modules/smart-diff/constants.ts` (new), `server/src/modules/smart-diff/helpers.ts` (new)
   - Change:
     - `SMART_DIFF_ROLE_ORDER = ['core','tests','wiring','docs','boilerplate'] as const satisfies readonly SmartDiffRole[]`.
     - `ROLE_RULES: readonly { role: SmartDiffRole; patterns: readonly RegExp[] }[]` in evaluation order, implementing the decision table below.
     - `classifyFile(path): SmartDiffRole` normalizes the path and returns the first matching rule, else `'core'`.
     - `latestActiveFindings(reviews: SmartDiffReview[])` keeps `kind==='review'`, takes the newest per `agent_id ?? agent_name ?? id`, and filters out `dismissed_at`. It mirrors `client/src/components/severity-counters/helpers.ts:42`.
     - `buildSmartDiff(files, findings): SmartDiff` groups files by role in `SMART_DIFF_ROLE_ORDER`. It keeps input file order inside a group and omits empty groups. `finding_lines` is the unique ascending `start_line` of findings with `file === path`. `split_suggestion = { too_big: false, total_lines: Σ(additions+deletions), proposed_splits: [] }`. `pseudocode_summary` is omitted.

     Decision table (each row is a test case):

     | Path | Role | Rule / decision |
     |---|---|---|
     | `pnpm-lock.yaml`, `client/package-lock.json`, `yarn.lock`, `Cargo.lock` | boilerplate | lockfiles at any depth |
     | `dist/a.js`, `client/build/x.js` | boilerplate | `dist/` or `build/` as any path segment (see Risks) |
     | `__tests__/__snapshots__/x.snap`, `a.test.ts.snap` | boilerplate | rule 1 beats rule 2 (required) |
     | `src/api.generated.ts`, `vendor/jq.min.js` | boilerplate | `*.generated.*`, `*.min.js` |
     | `a.test.ts`, `a.test.tsx`, `a.it.test.ts`, `a.spec.ts`, `a.test.js`, `a.spec.jsx`, `a.test.mjs` | tests | decided: `.(test\|spec).[cm]?[jt]sx?` |
     | `server/test/fake-auth.ts`, `src/tests/x.ts`, `src/__tests__/x.ts` | tests | `test/`, `tests/`, `__tests__/` segments |
     | `e2e/README.md`, `e2e/specs/05-pr-diff.flow.json` | tests | required decision: rule 2 beats docs |
     | `server/src/modules/index.ts`, `client/src/components/diff-viewer/index.ts`, `index.js` | wiring | barrels `index.(ts\|tsx\|js\|jsx\|mjs\|cjs)` |
     | `vitest.config.ts`, `eslint.config.mjs`, `tsconfig.json`, `tsconfig.build.json`, `.eslintrc.cjs`, `.env.example`, `docker-compose.yml`, `docker-compose.ci.yaml` | wiring | config patterns |
     | `.github/workflows/ci.yml`, `.claude/skills/security/SKILL.md` | wiring | root `.github/` and `.claude/` (required: `.claude` beats docs) |
     | `package.json`, `client/package.json` | boilerplate | decided by the user 2026-11-28 (matches the assignment screenshot): manifests at any depth are rule 1 (boilerplate), so they sit with the lock files |
     | `src/config.ts` | core | `config.ts` is not `*.config.*` (seeded e2e file stays core) |
     | `README.md`, `docs/plans/x.md`, `CHANGELOG.md`, `LICENSE`, `server/specs/README.md`, `specs/x.json` | docs | `*.md`/`*.mdx`, `docs/` and `specs/` segments (decided: specs → docs), README*/CHANGELOG*/LICENSE* (case-insensitive) |
     | `src\\win\\path.ts` | core | backslashes normalized |
     | `server/src/modules/pulls/service.ts` | core | fallback |
   - Acceptance: helpers import only `@devdigest/shared` types and `./constants.js`. `pnpm lint` shows no domain warnings.
   - Verify: `cd server && pnpm typecheck` · `pnpm lint`

3. **Application and presentation: deps, service, route, Container, registry**
   - Files: `server/src/modules/smart-diff/deps.ts` (new), `service.ts` (new), `routes.ts` (new), `server/src/platform/container.ts`, `server/src/modules/index.ts`
   - Change:
     - `SmartDiffDeps { pullFiles: (ws, prId) => Promise<SmartDiffPullFile[]>; reviewsForPull: (ws, prId) => Promise<SmartDiffReview[]> }`. Both are structural types that `PrFile` and `ReviewDto` (`server/src/modules/reviews/helpers.ts:18`) satisfy.
     - `SmartDiffService.get(ws, prId)` calls `pullFiles` (throws NotFound for an unknown PR), then `reviewsForPull`, then `buildSmartDiff(files, latestActiveFindings(reviews))`.
     - Container: add `smartDiffService` with `pullFiles: async (ws, id) => (await this.pullsService.detail(ws, id)).files` (the same files the client renders; precedent `container.ts:196`) and `reviewsForPull: (ws, id) => this.reviewService.reviewsForPull(ws, id)` (`server/src/modules/reviews/service.ts:168`). Add `ContainerOverrides.smartDiffService?: SmartDiffService`, which the getter returns first (pattern `container.ts:79,181`).
     - Route: `app.get('/pulls/:id/smart-diff', { schema: { params: IdParams, response: { 200: SmartDiffResponse } } }, …)`.
     - Register `smartDiff` in `modules/index.ts` (one import and one entry).
   - Acceptance: with the dev stack up, `GET /pulls/<seeded PR uuid>/smart-diff` returns 200 with groups in fixed order. A non-uuid id returns 422 and an unknown uuid returns 404.
   - Verify: `cd server && pnpm exec vitest run test/routes-smoke.test.ts test/contracts.test.ts` · `pnpm typecheck` · `pnpm lint`

4. **Client data layer: key, hook, invalidation, counting-rule helper**
   - Files: `client/src/lib/hooks/keys.ts`, `client/src/lib/hooks/smart-diff.ts` (new), `client/src/lib/hooks/reviews.ts`, `client/src/components/severity-counters/helpers.ts`, `client/src/components/severity-counters/index.ts`
   - Change:
     - `smartDiffKeys = { forPr: (prId: Id) => ["smart-diff", prId] as const }`.
     - `useSmartDiff(prId)` uses `useQuery({ queryKey: smartDiffKeys.forPr(prId), queryFn: () => api.get<SmartDiffResponse>(`/pulls/${prId}/smart-diff`), enabled: !!prId })`, modelled on `client/src/lib/hooks/intent.ts:23`.
     - Add `smartDiffKeys.forPr(prId)` to the `useInvalidateAfterRun.all` list (`reviews.ts:75`) and invalidate it in `useFindingAction.onSuccess` when `prId` is set (`reviews.ts:193`), because dismissing changes `finding_lines`.
     - `activeLatestFindings(reviews) = latestReviewPerAgent(reviews).flatMap(r => r.findings).filter(isActive)`, exported through `index.ts`.
   - Acceptance: existing `keys.test.ts` and `useInvalidateAfterRun.test.tsx` still pass (they use `arrayContaining`).
   - Verify: `cd client && pnpm exec vitest run src/lib/hooks src/components/severity-counters` · `pnpm typecheck`

5. **Promote FindingCard to a shared component (move only)**
   - Files: move `client/src/app/repos/[repoId]/pulls/[number]/_components/FindingCard/{FindingCard.tsx,FindingCard.test.tsx,constants.ts,helpers.ts,styles.ts,index.ts}` to `client/src/components/finding-card/`. Update `FindingsPanel.tsx:10` to `import { FindingCard } from "@/components/finding-card"`.
   - Change: none to behaviour. The `index.ts` keeps `export { FindingCard, FindingCard as default }`.
   - Acceptance: `git grep "_components/FindingCard"` finds nothing. The moved test passes unchanged.
   - Verify: `cd client && pnpm exec vitest run src/components/finding-card "src/app/repos/[repoId]/pulls/[number]/_components/FindingsPanel"` · `pnpm typecheck` · `pnpm lint`

6. **Diff-viewer pure helpers, constants, styles**
   - Files: `client/src/components/diff-viewer/smart-diff.ts` (new), `constants.ts`, `styles.ts`
   - Change:
     - `groupFilesByRole(files: PrFile[], groups: SmartDiffGroup[]): { role: SmartDiffRole; files: PrFile[] }[]` builds a path→role map from groups, keeps `files` (GitHub) order inside a group and follows the server group order. A file missing from groups falls back to `core` so nothing disappears. Empty groups are dropped.
     - `findingsForFile(findings, path)`.
     - `partitionFindings(findings, renderedKeys): { matched: Map<string, FindingRecord[]>; unanchored: FindingRecord[] }` keys on `lineKey("RIGHT", f.start_line)` and reuses `lineKey` (`comments.ts:83`), mirroring `partitionThreads` (`comments.ts:138`).
     - `topSeverity(findings): CounterSeverity | null` uses the first of `SEVERITY_LEVELS` present.
     - `diffTotals(files)` returns `{ files, additions, deletions }`.
     - `groupFindingFileCount(groupFiles, findingsByPath)` counts files, not findings.
     - Constants: `ROLE_DOT_COLOR satisfies Record<SmartDiffRole, string>` with CSS vars (core `var(--accent)`, tests `var(--ok)`, wiring `var(--info)`, docs `var(--text-secondary)`, boilerplate `var(--text-muted)`). Add `DEFAULT_COLLAPSED_ROLES = ["docs","boilerplate"] as const` and `SEVERITY_LINE_LABEL_KEY satisfies Record<CounterSeverity, string>` (`lineBlocker`, `lineWarning`, `lineSuggestion`).
     - Styles: sticky `groupHeader` (`position: "sticky", top: 0, zIndex: 2, background: var(--bg-surface)`), `fileFindingDot(color)`, `findingBar(color)` (inset boxShadow), `lineLabel(color)`.
   - Acceptance: the helpers are React-free and directive-free.
   - Verify: `cd client && pnpm typecheck` · `pnpm lint`

7. **Diff-viewer rendering: groups, file dot, line findings, unanchored block**
   - Files: `DiffViewer/DiffViewer.tsx`, `FileGroup/FileGroup.tsx` and `FileGroup/index.ts` (new), `FileCard/FileCard.tsx`, `CodeLine/CodeLine.tsx`, `OutdatedFindings/OutdatedFindings.tsx` and `index.ts` (new), `diff-viewer/index.ts`
   - Change:
     - New exported type `DiffFindingApi { findings: FindingRecord[]; show: boolean; pendingId?: string | null; onAction: (f: FindingRecord, action: FindingActionKind) => void; repoFullName?: string | null; headSha?: string | null }`.
     - `DiffViewer({ files, commenting, groups?, findings? })`. When `groups` is given it renders `groupFilesByRole(files, groups)` as `FileGroup`s, otherwise the flat list as today (the smoke test call `smoke.test.tsx:39` stays valid). File keys become `file.path`.
     - `FileGroup`: a header `<button aria-expanded>` with dot, `t("<role>Label")` — `t("<role>Description")`, and on the right `● N` (aria-label `findingFiles`, hidden when N=0) plus `t("filesCount")`. Initial open is `!DEFAULT_COLLAPSED_ROLES.includes(role)`. Files inside keep the `AUTO_EXPAND_MAX_LINES` rule (`FileCard.tsx:67`).
     - `FileCard`: `fileFindings = findingsForFile(...)`. A dot after the path when there are any (colour from `topSeverity`, `aria-label`/`title` = `t("fileHasFindings")`), separate from the `MessageSquare` comment counter (`FileCard.tsx:99`). Run `partitionFindings` over the rendered keys, pass `lineFindings` to `CodeLine`, and when `findings.show` is true render `<OutdatedFindings>` after `OutdatedComments` (P2).
     - `CodeLine`: when `lineFindings.length > 0`, apply the bar and right label (`t(SEVERITY_LINE_LABEL_KEY[top])`). When `findings.show` is true, render `FindingCard` per finding (`defaultExpanded`, `onAction={(a) => findings.onAction(f, a)}`, `pending`) in the `cs.thread` rail, after the comment threads.
     - Group, line and card strings use `useTranslations("prReview.smartDiff")`, but only inside group and finding branches.
   - Acceptance: in the app, smart order shows the groups and hides empty ones, docs/boilerplate start collapsed, a seeded finding on `src/config.ts:12` shows a bar and "warning/blocker", and the card appears after "Show comments & findings".
   - Verify: `cd client && pnpm exec vitest run src/test/smoke.test.tsx src/components` · `pnpm typecheck` · `pnpm lint`

8. **DiffTab: data wiring, segmented toggle, header, empty state, i18n**
   - Files: `client/src/app/repos/[repoId]/pulls/[number]/_components/DiffTab/DiffTab.tsx`, `DiffTab/_components/OrderToggle/{OrderToggle.tsx,index.ts}` (new), `client/messages/en/prReview.json`, `PrDetailView.tsx:105` (pass `repoFullName` and `headSha` for FindingCard links)
   - Change:
     - DiffTab calls `useSmartDiff(prId)`, `usePrReviews(prId)` (same cache as PrDetailView, so no extra request) and `useFindingAction()`.
     - `findings = activeLatestFindings(reviews ?? [])` and `reviewRan = latestReviewPerAgent(reviews ?? []).length > 0`.
     - `const [order, setOrder] = useState<"smart"|"original">("smart")`. Pass `groups={order === "smart" ? smartDiff?.groups : undefined}`. While loading or on error it falls back to the flat list, and the toggle is disabled on error.
     - Header: `t(order === "smart" ? "reviewerOrdered" : "filesChanged")` · `t("summary", diffTotals(files))`. When `!reviewRan`, the right side shows `t("reviewNotRun")` (P3).
     - Toggle button: shown when comments + findings > 0, labelled `t(showComments ? "hideComments" : "showComments", { count })`. `findings.show = showComments` (P2 — same toggle). The initial state flips from `false` to `true` (`DiffTab.tsx:22`), so finding cards and GitHub comments are visible when the tab opens (decided by the user 2026-11-28).
     - `onAction` calls `action.mutate({ findingId: f.id, action, prId })`.
     - Move the `notify.error` fallback string to `t("commentPostFailed")`.
     - `prReview.json` `smartDiff`:
       - change `coreLabel` → "Core logic"; keep `wiringLabel`, `boilerplateLabel`, `filesCount`, `findingLines`, `groupedByRole`, `largeTitle`, `largeBody`.
       - add `testsLabel` "Tests", `docsLabel` "Docs & specs".
       - add `coreDescription` "The substance of the change — review closely", `testsDescription` "Verifies the change — check coverage matches the core", `wiringDescription` "Hooks the core into the app", `docsDescription` "Specifications and documentation — check they match the code", `boilerplateDescription` "Generated / mechanical — skim".
       - add `reviewerOrdered` "Reviewer-ordered diff", `filesChanged` "Files changed", `summary` "{files} files · +{additions} −{deletions}", `smartOrder` "Smart order", `originalOrder` "Original order", `orderLabel` "Diff order".
       - add `findingFiles` "{count, plural, one {# file} other {# files}} with findings", `fileHasFindings` "Has review findings".
       - add `lineBlocker` "blocker", `lineWarning` "warning", `lineSuggestion` "suggestion".
       - add `notOnDiffLine` "{count, plural, one {# finding} other {# findings}} not on a diff line", `reviewNotRun` "Review not run yet".
       - add `showComments` "Show comments & findings ({count})", `hideComments` "Hide comments & findings ({count})", `commentPostFailed` "Couldn't post the comment to GitHub.".
   - Acceptance: the toggle switches between grouped and flat without a refetch. Accept/Dismiss on a diff card updates the card, the dot and the group counter without a reload. After a run settles (FindingsTab `onRunDone`, `useFindingsTabRuns.ts:39`), the diff tab shows fresh findings.
   - Verify: `cd client && pnpm exec vitest run "src/app/repos/[repoId]/pulls/[number]/_components"` · `pnpm typecheck` · `pnpm lint`

9. **Docs**
   - Files: `server/docs/architecture.md` (folder-map row for `src/modules/smart-diff/`, and add `smartDiff` to the module list in the `routes.ts` row), `client/docs/architecture.md` (key `smartDiffKeys.forPr` = `["smart-diff", prId]` invalidated by `useInvalidateAfterRun.all`; `FindingCard` under Shared components)
   - Acceptance: no new doc files, so no README rows are needed.
   - Verify: n/a

Acceptance by priority:
- **P1:** groups in fixed order with dot, label, description, `● N` (files with findings, hidden at 0) and "N files". Docs/boilerplate start collapsed. Empty groups are hidden. Smart/Original toggle. "REVIEWER-ORDERED DIFF · 9 files · +247 −38". File dot separate from the 💬 counter. Line bar and label. FindingCard with Accept/Dismiss under `RIGHT:start_line`. Route returns a contract-valid SmartDiff with no LLM call. Classifier table passes.
- **P2:** unanchored findings block at the end of the file. Cards hidden by the same toggle as GitHub comments.
- **P3:** cards collapsible to one line (existing FindingCard header toggle). Sticky group headers. "Review not run yet" instead of counters. Refresh after run, accept or dismiss without reload (invalidation in Step 4).

## Tests
| Owner | Path | What it pins |
|-------|------|--------------|
| implementer | `server/test/contracts.test.ts` (existing) | Run it. The `SmartDiff` `role:'core'` case still parses |
| implementer | `server/test/routes-smoke.test.ts`, `server/test/intent-routes.test.ts` (existing) | Run them. Module registration doesn't break boot |
| implementer | `client/src/components/finding-card/FindingCard.test.tsx` (existing, moved) | Moved with the component. No assertion change |
| implementer | `client/src/test/smoke.test.tsx` (existing) | Flat `DiffViewer files` render is unchanged |
| implementer | `client/src/lib/hooks/keys.test.ts`, `useInvalidateAfterRun.test.tsx`, `FindingsPanel.test.tsx`, `severity-counters/*.test.*` (existing) | Run them. No assertion changes |
| test-writer | `server/test/smart-diff-helpers.test.ts` (new) | Full decision table from Step 2 via `it.each`. `buildSmartDiff`: fixed order, empty groups omitted, in-group order kept, `finding_lines` unique and sorted, newest review per agent only, `kind:'summary'` ignored, dismissed excluded, `total_lines` sum, output passes `SmartDiff.parse` |
| test-writer | `server/test/smart-diff-routes.test.ts` (new) | `buildApp` with `overrides: { auth: fakeAuth, smartDiffService: new SmartDiffService(<in-memory deps>) }`. 200 that parses `SmartDiffResponse` with all five roles; works with zero reviews (`finding_lines: []`); unknown PR → 404 `not_found`; non-uuid → 422. Run with `DATABASE_URL=postgres://x:x@localhost:5999/x` to prove it is hermetic |
| test-writer | `server/test/contracts.test.ts` (existing file, new case) | `SmartDiffRole` accepts `tests`/`docs` and rejects an unknown role |
| test-writer | `client/src/components/diff-viewer/smart-diff.test.ts` (new) | `groupFilesByRole` (order, fallback to core, empty dropped), `partitionFindings`, `topSeverity`, `groupFindingFileCount` counts files not findings, `diffTotals` |
| test-writer | `client/src/components/diff-viewer/DiffViewer/DiffViewer.test.tsx` (new) | Grouped render: headers in order, docs/boilerplate collapsed then expand on click, `● N` hidden at 0, file dot distinct from comment count, line label "blocker", FindingCard under the anchored line when shown, unanchored block, Accept calls `onAction` |
| test-writer | `client/src/app/repos/[repoId]/pulls/[number]/_components/DiffTab/DiffTab.test.tsx` (new) | Hooks mocked (`vi.mock("@/lib/hooks/reviews")`, `"@/lib/hooks/smart-diff"`). Toggle Smart ↔ Original; "Review not run yet" with no reviews; show/hide toggle hides both comments and finding cards; dismiss → `mutate({findingId, action:'dismiss', prId})` |
| test-writer | `client/src/lib/hooks/keys.test.ts`, `useInvalidateAfterRun.test.tsx` (existing files, new assertions) | `smartDiffKeys.forPr("p1")` is `["smart-diff","p1"]` and is included in `.all()` |
| test-writer | `client/src/components/severity-counters/helpers.test.ts` (existing file, new case) | `activeLatestFindings` follows the counting rule |
| test-writer | `e2e/specs/08-pr-smart-diff.flow.json` (new) and a row in `e2e/specs/README.md` | PR #482 → Files changed → "Reviewer-ordered diff" visible → `src/config.ts` under a group → click "Original order" → file still visible |

- Final run per touched package: `cd server && pnpm test && pnpm typecheck && pnpm lint` · `cd client && pnpm test && pnpm typecheck && pnpm lint` · `cd e2e && pnpm e2e:hermetic`

## Risks & open questions
- **vendor/shared edit (needs coordination).** `AGENTS.md` lists both copies as do-not-touch. The assignment explicitly requires widening `SmartDiffRole`, so this is the sanctioned exception. Please confirm. reviewer-core resolves `@devdigest/shared` to the server copy (`reviewer-core/AGENTS.md` Gotchas) but doesn't use `SmartDiffRole` (verified with grep).
- **Classifier location.** Chosen: `server/src/modules/smart-diff/helpers.ts`, because it is domain-pure and covered by the domain lint block. L08's run-executor can import it as a pure function (a precedent for a cross-module domain import is `server/src/modules/pulls/service.ts:3` importing `reviews/cost.js`). If L08 needs the filter inside the reviewer-core pipeline (the CI agent-runner consumes reviewer-core without the server), move it to reviewer-core then. Open question for the user.
- **Decided by the user 2026-11-28:** `package.json` → boilerplate; the vendor/shared `brief.ts` edit is approved; and also confirmed: `specs/**` → docs; `e2e/README.md` → tests; `dist/` and `build/` match at any depth, so a source folder named `build/` (e.g. `src/modules/build/`) would be misclassified as boilerplate. The alternative is root-only.
- **Toggle default (decided 2026-11-28).** Cards are visible by default: the comments toggle now starts shown. This intentionally changes GitHub comments too, which were hidden on open before.
- **Client vs server split.** Recommended (in the plan): the server owns role classification and order, the thing L08 reuses. The client owns the finding overlay from `usePrReviews`, because cards need full `FindingRecord`s. The file dot and group counter are derived from the same client findings as the cards, so they can never disagree. `finding_lines` is still returned and pinned by server tests, but the client does not read it. Risk: an unused field. Alternative: drive the counters from `finding_lines`, which can flicker out of sync with the cards between two refetches.
- **Rule drift.** The server's `severityCountsByPr` (`server/src/modules/pulls/helpers.ts:144`) does not skip `kind='summary'`. The client rule and the new `latestActiveFindings` do. Summary reviews carry no findings, so there is no visible effect. Not fixed here.
- **Cost of the route.** `pullFiles` reuses `PullsService.detail`, which may refresh from GitHub once per `DETAIL_REFRESH_TTL_MS` and runs one usage query (`server/src/modules/pulls/service.ts:205-229`). This is acceptable and is the intent precedent. The alternative is a DB-only files read via `reviewRepo.getPrFiles`, but `pr_files` has no ORDER BY there (`server/src/modules/reviews/repository/pull.repo.ts:32`).
- **Sticky headers.** They may not stick if an ancestor scroll container sets `overflow: hidden`. Verify in the app. Group headers sit outside `s.fileCard` (which has overflow hidden).
- **Dismiss removes the card.** The latest-active rule excludes dismissed findings, so a dismissed card disappears from the diff after refetch, while accepted ones stay muted. This matches the counters. Confirmed by the user 2026-11-28.
- **Seeded e2e.** `05-pr-diff.flow.json` still passes: `src/config.ts` is classified core, so it is expanded.
