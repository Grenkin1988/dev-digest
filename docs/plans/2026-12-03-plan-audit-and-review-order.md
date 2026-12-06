# Development Plan: plan-audit mode for plan-verifier + new multi-agent execution order

Status: done

Spec: none — small change without new behaviour (tooling: agent prompts and workflow docs only; precedent `docs/plans/2026-11-27-review-and-docs-subagents.md`)
Execution mode: single-agent — chosen by the user in review

## Goal
This plan makes two changes to the agent pipeline:
1. `plan-verifier` gets a `plan-audit` mode. It checks a `draft` plan against the spec, the Requirements Review, the repository and the planner template before the user approves it. Today's post-implementation check becomes the spec-aware `final` mode.
2. Multi-agent plans run in a new order: implementer → architecture-reviewer (+ capped fix rounds) → test-writer → plan-verifier `final` → doc-writer.

Every place that describes the flow is updated to say the same thing.

## Context read
- `AGENTS.md:63-66` — the "Use when" bullets for spec-creator, implementation-planner and saving the plan. `:64` holds the old multi-agent order. `:65` says save before showing and has no audit step. The *Adding a doc or spec* rule means the README row ships in the same change.
- `.claude/agents/README.md` — it maps the agents; each agent's `.md` is the source of truth (`:3-6`). Catalog `:10-19`, Inputs and outputs `:44-53`, Flow `:55-97`, Shared conventions `:99-125`.
- `.claude/agents/plan-verifier.md`:
  - `:3` description;
  - `:24-29` Where you sit;
  - `:62-66` Step 0 refuses `draft`;
  - `:80-125` the single work order;
  - `:84-97` ID table: no AC or Review-outcomes rows, spec never read;
  - `:127-134` status vocabulary;
  - `:136-168` report template.
- `.claude/agents/implementation-planner.md`:
  - `:3` description;
  - `:20-40` Where you sit;
  - `:78-83` Inputs: plan mode takes Answers only;
  - `:166-170` Execution mode block of the review template;
  - `:172` Pass 2;
  - `:307-327` Tests and After implementation;
  - `:332-336` Save as.
- `.claude/agents/implementer.md`:
  - `:3` description;
  - `:27-32` rule 1: the plan is the contract, stay in Scope;
  - `:116-140` Work order;
  - `:142-152` Stop and report;
  - `:184` *Deviations from plan* section.
- `.claude/agents/architecture-reviewer.md:3` and `:28-32` — ordered "after tests are written", in parallel with plan-verifier.
- `.claude/agents/test-writer.md:3` and `:17-26` — runs right after implementer; reviewers run afterwards.
- `.claude/agents/doc-writer.md:19` — "`test-writer` the tests, and the reviewers have run".
- `docs/plans/README.md:8-28` — the Workflow steps.
- `.claude/hooks/readonly-bash.mjs:17-27` — allowlist: `git ls-files|show|log|grep`, `ls`, `cat`, plus pnpm test/lint/typecheck. plan-audit needs nothing new.
- Package `INSIGHTS.md` / `docs/`: no package is touched, so none apply. `mcp-server/INSIGHTS.md:48-50` and past plans describe the old order as history; they are not edited.

## Review outcomes
| Id | Outcome | Effect on the plan |
|----|---------|--------------------|
| Q1 | (a): main session passes the Requirements Review text (or its id list) to plan-audit. Fallback (c): `RO` completeness rows are `not-verifiable` when it isn't passed | Step 2 (plan-verifier inputs and RO rows), Step 10 (`AGENTS.md`), Step 8 (README Inputs) |
| Q2 | (a): spec-aware in both modes; `AC<n>` and `RO<n>` ID rows; `final` checks each AC against code, tests and *AC traceability* | Step 2 |
| Q3 | (a)+(b): optional Architecture Review input for implementer. Out-of-Scope edits only inside the touched module and only for a cited finding, each one under *Deviations*. Crossing a package or needing a contract or migration change → stop and re-plan (planner plan pass → `draft` → plan-audit → re-approve) | Step 4, convention in Step 1 |
| Q4 | (b): a `final`-triggered fix that changed production code also re-runs architecture-reviewer on that fix's diff, within architecture-reviewer's own cap of 2 | Step 1 convention, Steps 2 and 5 |
| Q5 | (a): single-agent plans get plan-audit, not `final` | Steps 1, 3, 8, 9, 10 |
| Q6 | (a): each plan-audit finding is labelled `plan` or `spec`. `spec` findings go the SI route | Steps 1, 2 |
| Q7 | (b): main session adds one `Plan audit:` line (verdict, date, rounds) to the draft plan | Steps 3 (Save as), 9, 10 |
| Q8 | yes: max 2 re-plans. At the cap, stop and show the remaining gaps to the user | Step 1 convention |
| IMP1 | accepted: one file, two modes, shared core; a missing mode means `final` | Step 2 |
| IMP2 | accepted: planner plan mode takes optional plan-audit gaps, traced as `AUD<n>` in *Review outcomes*; the draft file is overwritten | Step 3 |
| IMP3 | accepted: the fix-round rule is written once in `.claude/agents/README.md`, and the other files point to it | Step 1 |
| IMP4 | accepted: hook and its tests unchanged; plan-audit's no-commands rule is prompt-enforced | Out of scope, Constraints |
| IMP5 | accepted: architecture-reviewer states it reviews a diff without the new tests | Step 5 |
| IMP6 | accepted: final grep consistency check for the old order strings | Step 11 |

## Scope
| Path | New / modify | Why |
|------|--------------|-----|
| `.claude/agents/plan-verifier.md` | modify | Two modes (plan-audit, final), spec-aware IDs, mode-aware Step 0, Plan Audit Report template, new place in the flow |
| `.claude/agents/implementation-planner.md` | modify | Flow text, review-template Execution mode line, optional plan-audit-gaps input (`AUD<n>`), Tests/After implementation text, Save as with the `Plan audit:` line |
| `.claude/agents/implementer.md` | modify | Optional Architecture Review input (fix round), out-of-Scope limit, stop-and-re-plan case, place in the flow |
| `.claude/agents/architecture-reviewer.md` | modify | Description and Where you sit: runs after implementer and before test-writer, reviews fix diffs, no new tests in scope |
| `.claude/agents/test-writer.md` | modify | Description and Where you sit: runs after the architecture fix round; plan-verifier `final` runs afterwards |
| `.claude/agents/doc-writer.md` | modify | `:19` order sentence |
| `.claude/agents/README.md` | modify | Catalog rows (plan-verifier, architecture-reviewer, implementer), Inputs and outputs rows, Flow diagram (both branches), new *Fix rounds and caps* shared convention |
| `docs/plans/README.md` | modify | Workflow: plan-audit before approval, new multi-agent order, single-agent audit, `Plan audit:` line convention, plus this plan's row |
| `AGENTS.md` | modify | `:64` order and `:65` main-session instruction: run plan-audit before showing the plan for approval |
| `docs/plans/2026-12-03-plan-audit-and-review-order.md` | new | This plan |

## Out of scope
- `.claude/hooks/readonly-bash.mjs` and `.claude/hooks/readonly-bash.test.mjs`: no allowlist change (IMP4). A per-mode hook is not built.
- No new agent file and no rename of plan-verifier.
- No edits to past plans in `docs/plans/2026-*.md` (except this one) or to any `INSIGHTS.md` history entries.
- `spec-creator.md`, `researcher.md`, `specs/README.md` and `<pkg>/specs/README.md`: they don't describe the execution order (checked in review).
- `.claude/skills/**` (including `pr-self-review`): no flow references to these agents.
- No product code in client, server, reviewer-core, e2e or mcp-server.
- Security review, and the user's `/pr-self-review`.

## UI & API map
No product UI or API change. The new flow, as it will appear in `.claude/agents/README.md` *Flow* (exact layout is the executor's choice; the order and branches are fixed):

```
implementation-planner plan ──► main session saves docs/plans/...md (draft)
        │
        ▼
plan-verifier plan-audit (read-only, no commands; spec + plan + Requirements Review text)
        │ gaps: plan → planner plan pass with AUD ids → overwrite draft → audit again (max 2 re-plans)
        │       spec → spec draft → spec-creator revise → re-approve → planner review + plan → audit
        │ main session adds "Plan audit: <verdict> · <date> · rounds <n>" → shows plan + audit → user approves
        ├── single-agent: main session executes, tests, checks, marks spec implemented → /pr-self-review
        ▼ multi-agent
implementer ──► architecture-reviewer ──(findings)──► implementer fix round (Architecture Review input)
        ▲                │                              └─► architecture-reviewer on the fix diff (max 2)
        │                ▼ clean / cap reached → user
        │          test-writer (new tests)
        │                ▼
        │          plan-verifier final (spec-aware: AC + RO rows, runs tests/lint/typecheck)
        └── gaps: code → implementer (+ architecture-reviewer on that diff, within its cap)
                  tests → test-writer; then plan-verifier final again (max 2)
                         ▼
                   doc-writer ──► user runs /pr-self-review
```

## Constraints
- `AGENTS.md` is the source of truth for agent instructions. Edit `AGENTS.md`, never a `CLAUDE.md` stub — source: `AGENTS.md:52`.
- Each agent's `.md` file is the source of truth, and `.claude/agents/README.md` must be updated in the same change — source: `.claude/agents/README.md:3-6`.
- Keep the fixed output templates stable. Callers parse them, so the `final` report keeps the exact sections of today's Plan Verification Report (`plan-verifier.md:140-168`); only rows are added (AC, RO). The plan-audit report is a separate template — source: `.claude/agents/README.md:123-124`.
- The status vocabulary stays `met | partial | missing | not-verifiable`, defined once (`plan-verifier.md:127-134`). Plan-audit gives `met` its own meaning ("the plan item is present, well-formed and consistent with the evidence") — source: IMP1.
- plan-verifier stays read-only, with `Skill` and `Agent` denied and the hook unchanged (`plan-verifier.md:4-14`). In plan-audit mode, the prompt forbids every Bash command except `git ls-files|show|log|grep`, `ls`, `cat`, `head`, `tail`, `wc`. Enforcement is by prompt, and the agent must say so — source: IMP4, `readonly-bash.mjs:17-27`.
- Step 0 gate per mode: plan-audit requires README status `draft`; `final` requires `approved | done | partial` (today's rule, `plan-verifier.md:64-66`); a missing mode means `final` — source: IMP1.
- Neither mode authors requirements. A `spec`-labelled finding is reported for the SI route and never fixed in the plan — source: `implementation-planner.md:51-53` (hard rule 2), Q6.
- Implementer's out-of-Scope allowance is narrow: only in a fix round, only inside the module already touched, only to resolve a finding cited by `file:line`, and every edit is listed under *Deviations*. Anything that crosses a package or needs a contract or migration change → status `blocked`, re-plan — source: Q3, `implementer.md:27-32`, `:142-152`.
- Fix-round caps: max 2 re-plans after plan-audit; max 2 fix rounds per checker (architecture-reviewer, plan-verifier `final`). Only the checker that found the gap re-runs, except that a `final` fix touching production code also re-runs architecture-reviewer within its cap. At a cap, stop and show the remaining gaps to the user — source: Q4, Q8, IMP3.
- Do-not-touch lists in the prompts stay identical — source: `AGENTS.md` Do-not-touch, `plan-verifier.md:51-57`.
- Prose style matches the existing agent files: plain, short sentences; every rule cites its source. Inference: this keeps the prompts consistent with each other.

## Skills for implementer
Discovered via `.claude/skills/*/SKILL.md` (14). No TS, client, server or Mermaid file changes, so none is invoked. In single-agent mode the main session applies this table.

| Skill | Applies? | Files it governs | Key rules for this change / reason not applicable |
|-------|----------|------------------|----------------------------------------------------|
| onion-architecture | no | — | No `server/src` or `reviewer-core/src` change. Its rules are only referenced in the architecture-reviewer prompt, unchanged |
| frontend-architecture | no | — | No `client/src` change |
| security | no | — | No auth, input, secrets, exec or SQL. The hook (the one security-relevant file) is out of scope (IMP4) |
| typescript-expert | no | — | No `.ts`/`.tsx`/`.mjs` change |
| fastify-best-practices | no | — | No routes, app or plugins |
| drizzle-orm-patterns | no | — | No repositories or db |
| postgresql-table-design | no | — | No schema |
| zod | no | — | No schemas or contracts |
| react-best-practices | no | — | No React |
| next-best-practices | no | — | No Next.js files |
| react-testing-library | no | — | No client tests |
| mermaid-diagram | no | — | The Flow in `.claude/agents/README.md:55-97` is an ASCII block and stays ASCII |
| engineering-insights | executor, at the end | root-level only | No package `INSIGHTS.md` covers `.claude/`, so most likely nothing is written; say so |
| pr-self-review | never invoke | — | User-only; the user runs `/pr-self-review` before any PR |

## Steps
1. **Define the fix-round convention once** — covers: Q4, Q6, Q8, IMP3
   - Owner: main session
   - Files: `.claude/agents/README.md` (*Shared conventions*, after *Test ownership is split*)
   - Change: add a bullet **Fix rounds and caps** that holds the whole rule:
     - **plan-audit gaps:** labelled `plan` → planner plan pass with the gaps as `AUD<n>` → the main session overwrites the same draft file → plan-audit again, max 2 re-plans; labelled `spec` → SI route: user sets spec to `draft` → spec-creator revise → user re-approves → planner review + plan → plan-audit.
     - **architecture-reviewer findings:** → implementer fix round (Architecture Review as input) → architecture-reviewer on the fix diff (file list or base), max 2 rounds.
     - **plan-verifier `final` gaps:** code → implementer, tests → test-writer, then `final` again, max 2 rounds. A fix that changed production code also re-runs architecture-reviewer on that diff, counted against architecture-reviewer's cap.
     - **Implementer blocked on a cross-package, contract or migration fix:** re-plan (plan back to `draft`, plan-audit, re-approve).
     - **At any cap:** the main session stops and shows the remaining gaps to the user. It never loops silently.
   - Acceptance: the bullet exists once. Steps 2–10 refer to it instead of restating caps.
   - Verify: `git grep -n "Fix rounds and caps" -- .claude AGENTS.md docs/plans/README.md` → the definition plus references only.

2. **plan-verifier: two modes, spec-aware** — covers: request part 1, Q1, Q2, Q5, Q6, IMP1, IMP4
   - Owner: main session
   - Files: `.claude/agents/plan-verifier.md`
   - Change:
     - **Frontmatter `description`:** name both modes. `plan-audit` runs before approval on a `draft` plan (input: spec path or "none", plan path, Requirements Review text or id list). `final` runs after test-writer (input: spec path or "none", plan path, optional reports and diff base). A missing mode means `final`.
     - **Intro and Where you sit:** both positions in the flow, plus the pointer to *Fix rounds and caps*.
     - **Hard rule 1:** in plan-audit mode, run no test, lint or typecheck command; only `git ls-files|show|log|grep`, `ls`, `cat`, `head`, `tail`, `wc`. The hook allows more; the prompt does not.
     - **Step 0:** mode-aware gate. plan-audit: README status must be `draft`, and the spec (if any) must be `approved`. final: `approved | done | partial`, as today. Missing plan path → clarifying questions.
     - **Shared ID table** gains: `AC<n>` (one per spec AC; none when Spec is "none" or the plan predates 2026-12-03); `RO<n>` (one per *Review outcomes* row, plus one per review id missing from that table when the review text was passed; none when the plan has no *Review outcomes*); plan-audit only: `EC<n>` (one per spec edge case), `CIT` (every `path:NN` citation resolves) and `TPL` (every planner-template section present). Without the review text, RO completeness is `not-verifiable` ("Requirements Review not passed").
     - **`## Mode: plan-audit` work order:** AC → ≥1 step and ≥1 test, or "not covered" with a reason (via *AC traceability*); EC → an AC or open question; no `(blocking)` or unmarked open question in the spec; SC: `modify` exists / `new` absent; CIT resolves (file exists and has ≥ NN lines); T: Owner present, existing path exists, Verify scripts exist in `<pkg>/package.json`; SK: one row per `.claude/skills/*/SKILL.md`; OOS vs spec Goals / Non-goals (judgement → `not-verifiable` unless the text conflicts directly); TPL. Every non-`met` row is labelled `plan` or `spec`.
     - **`## Mode: final` work order:** today's work order, plus AC rows checked against code (`path:NN`), tests and the plan's *AC traceability*, and RO rows checked against the plan text.
     - **New template *Plan Audit Report*:** Plan, Spec, Inputs; Verdict `ready for approval | gaps (<n> plan, <n> spec)`; Audit matrix with today's columns plus `Fix in` (`plan | spec | —`); Not verifiable; Commands run: "none (plan-audit runs no commands)". The *Plan Verification Report* template is kept; only its rows gain AC/RO examples.
   - Acceptance: the file has `## Mode: plan-audit` and `## Mode: final`; Step 0 accepts `draft` only in plan-audit; both templates present; the ID table lists AC, RO, EC, CIT, TPL; frontmatter keys unchanged except `description`.
   - Verify: `git grep -n -E "Mode: plan-audit|Mode: final|Plan Audit Report|RO<n>|AC<n>" -- .claude/agents/plan-verifier.md` · `git diff --stat -- .claude/agents/plan-verifier.md`

3. **implementation-planner: flow, audit input, templates** — covers: request part 2, Q5, Q7, IMP2
   - Owner: main session
   - Files: `.claude/agents/implementation-planner.md`
   - Change:
     - **Description:** after the plan pass, plan-verifier audits the draft, and the planner may be re-run with audit gaps.
     - **Where you sit:** step 5: save draft → plan-verifier `plan-audit` → re-plan on `plan` gaps (cap) → `Plan audit:` line → user approves; step 6: new multi-agent order; single-agent gets plan-audit only.
     - **Inputs:** add **Plan audit gaps** (plan mode, optional): the `plan`-labelled rows of a Plan Audit Report.
     - **Pass 2, step 1:** also map every `AUD<n>` to an outcome.
     - **Review template:** the multi-agent line becomes "implementer → architecture-reviewer (+ fix round) → test-writer → plan-verifier (final) → doc-writer". Both lines note that plan-audit runs before approval.
     - **Plan template:** *Review outcomes* example gets an `AUD1` row; *Tests*: "written after the architecture fix round"; *After implementation*: new multi-agent order, single-agent no `final`; *Save as*: after plan-audit, the caller adds `Plan audit: <ready for approval | gaps …> · YYYY-MM-DD · re-plans <n>/2` under `Status: draft`.
   - Acceptance: no remaining old-order string; `AUD` appears in Inputs, Pass 2 and the template; Save as names the `Plan audit:` line.
   - Verify: `git grep -n -E "AUD|Plan audit:|plan-audit" -- .claude/agents/implementation-planner.md`

4. **implementer: architecture fix round** — covers: Q3, request part 2
   - Owner: main session
   - Files: `.claude/agents/implementer.md`
   - Change:
     - **Description:** also re-run with an Architecture Review to fix its findings.
     - **Intro:** a short *Where you sit* (first in the multi-agent chain; then architecture-reviewer; fix rounds per *Fix rounds and caps*).
     - **Rule 1:** fix-round exception. With an Architecture Review as input, it may edit or create files outside Scope only inside a module the plan already touches, only to resolve a finding cited by `file:line`, and lists each edit under *Deviations*.
     - **Work order:** fix-round variant: read the review, fix only the cited findings, run the same focused checks and the final verification.
     - **Stop and report:** "a finding needs a change in another package, a contract change or a migration → `blocked`, re-plan".
     - **Template:** *Deviations from plan* mentions fix-round edits with the finding id.
   - Acceptance: the optional input is documented; the stop case is listed; rule 7 (no new tests) unchanged.
   - Verify: `git grep -n -E "Architecture Review|fix round" -- .claude/agents/implementer.md`

5. **architecture-reviewer: new position** — covers: request part 2, Q4, IMP5
   - Owner: main session
   - Files: `.claude/agents/architecture-reviewer.md`
   - Change:
     - **Description:** "Use after implementer, before test-writer, and on each fix diff". Drop "(and after tests are written)".
     - **Where you sit:** implementer → **you** → implementer fix round → you on the fix diff (cap) → test-writer → plan-verifier `final`; also re-run on a `final`-triggered production-code fix; the diff normally contains no new tests, so test files are covered by `pnpm lint` in later checks and `/pr-self-review`, and you don't claim them clean.
   - Acceptance: no "in parallel with `plan-verifier`" text; the fix-diff re-run is described.
   - Verify: `git grep -n -E "in parallel|after tests are written" -- .claude/agents/architecture-reviewer.md` → no hits

6. **test-writer: new position** — covers: request part 2
   - Owner: main session
   - Files: `.claude/agents/test-writer.md`
   - Change: description: "Use after implementer and the architecture review (and its fix round)". Where you sit: step 2: implementer, then architecture-reviewer and its fix rounds; step 5: plan-verifier `final` runs afterwards and may send test gaps back (*Fix rounds and caps*).
   - Acceptance: step 5 no longer names architecture-reviewer as running afterwards.
   - Verify: `git grep -n -E "architecture-reviewer|plan-verifier" -- .claude/agents/test-writer.md`

7. **doc-writer: order sentence** — covers: request part 2
   - Owner: main session
   - Files: `.claude/agents/doc-writer.md:19`
   - Change: "`implementer` wrote the code, `architecture-reviewer` checked it (fix rounds done), `test-writer` wrote the tests and `plan-verifier` (`final`) verified the plan."
   - Acceptance: the sentence matches the new order.
   - Verify: `git grep -n "plan-verifier" -- .claude/agents/doc-writer.md`

8. **Agents README: catalog, inputs/outputs, Flow** — covers: request part 2, Q1, Q5
   - Owner: main session
   - Files: `.claude/agents/README.md`
   - Change:
     - **Catalog:** implementer: also architecture fix rounds; architecture-reviewer: "after implementer, before tests; fix diffs"; plan-verifier: "two modes: plan-audit (draft plan before approval, no commands) and final (spec-aware traceability after tests)".
     - **Inputs and outputs:** planner: optional plan-audit gaps; implementer: optional Architecture Review; architecture-reviewer: fix-diff file list; plan-verifier: mode, spec path, Requirements Review text (plan-audit), Plan Audit Report / Plan Verification Report.
     - **Flow:** redraw per *UI & API map*, with plan-audit in both branches and no parallel fork.
     - **Shared conventions:** the read-only-hook bullet notes that plan-audit's no-commands rule is prompt-only.
   - Acceptance: the Flow has no parallel fork and both branches pass through plan-audit; each catalog and inputs/outputs row matches Steps 2–7.
   - Verify: `git grep -n -E "plan-audit|in parallel" -- .claude/agents/README.md`

9. **docs/plans/README.md workflow** — covers: Q5, Q7, request part 2
   - Owner: main session
   - Files: `docs/plans/README.md`
   - Change: step 2: save draft → run `plan-verifier` in `plan-audit` mode (spec path, plan path, Requirements Review text) → re-plan on `plan` gaps, `spec` gaps via the SI route, caps per *Fix rounds and caps* → add the `Plan audit:` line → show the plan with the audit. Step 4 multi-agent: the new order with fix rounds. Step 4 single-agent: plan-audit already ran; no `final`.
   - Acceptance: the workflow matches the README Flow; the status values line is unchanged.
   - Verify: `git grep -n -E "plan-audit|Plan audit:" -- docs/plans/README.md`

10. **Root AGENTS.md "Use when"** — covers: request part 2, Q1, Q5, Q7
    - Owner: main session
    - Files: `AGENTS.md:64-65`
    - Change: `:64`: a `multi-agent` plan runs implementer → architecture-reviewer (+ fix rounds) → test-writer → plan-verifier (`final`) → doc-writer. `:65`: after the plan pass, save the draft and its README row, then run `plan-verifier` in `plan-audit` mode with the spec path, the plan path and the Requirements Review text. Handle gaps per *Fix rounds and caps* (`.claude/agents/README.md`), add the `Plan audit:` line, and only then show the plan for approval. This applies to both execution modes.
    - Acceptance: both bullets match Step 9 on the order; the "save before showing" rule is kept.
    - Verify: `git grep -n -E "plan-audit|architecture-reviewer" -- AGENTS.md`

11. **Consistency sweep and wrap-up** — covers: IMP6
    - Owner: main session
    - Files: all Scope rows (read-only check)
    - Change: grep for the old order strings; confirm only Scope files changed; confirm the hook is untouched; run the engineering-insights check; set this plan's status to `done` in `docs/plans/README.md`.
    - Acceptance:
      - `git grep -n -E "test-writer -> \*\*you\*\*|in parallel with .plan-verifier|implementer → test-writer →|architecture-reviewer \+ plan-verifier|after tests are written" -- AGENTS.md .claude docs/plans/README.md` returns nothing;
      - `git diff --name-only main` lists only Scope paths;
      - `git diff --name-only main -- .claude/hooks` is empty.
    - Verify: the three commands above, plus `cd .claude/hooks && node --test readonly-bash.test.mjs`.

## AC traceability
No spec. Request items from the review (R1–R14) are traced instead.

| Item | Steps | Check | Note |
|------|-------|-------|------|
| R1 AC → step + test | 2 | Step 2 grep (`AC<n>`) | |
| R2 edge cases | 2 | `EC<n>` in the ID table | spec-labelled gaps (Q6) |
| R3 review ids have outcomes | 2, 10 | `RO<n>` + Requirements Review passed | fallback `not-verifiable` (Q1) |
| R4 Scope existence + citations | 2 | `SC`, `CIT` rows | |
| R5 Tests owner + plausible Verify | 2 | `T` rows in the plan-audit work order | |
| R6 one Skills row per skill | 2 | `SK` rows | |
| R7 OOS vs Goals; no blocking OQ | 2 | plan-audit work order | judgement → `not-verifiable` |
| R8 template sections | 2 | `TPL` row | |
| R9 Step 0 mode-aware | 2 | Step 2 acceptance | |
| R10 plan-audit runs no commands | 2, 8 | hard rule 1 text | prompt-only (IMP4) |
| R11 order consistent everywhere | 3–10 | Step 11 grep | |
| R12 re-plan with audit gaps | 3 | `AUD` grep | |
| R13 implementer fix round | 4 | Step 4 grep | |
| R14 caps | 1 | Step 1 grep | |

## Tests
Every item is owned by `main session` (single-agent). No new automated tests: the change is markdown only, and the hook is unchanged.

| Owner | Path | What it pins |
|-------|------|--------------|
| main session | `.claude/hooks/readonly-bash.test.mjs` (existing) | The unchanged hook still passes (`node --test`) |
| main session | grep checks in Steps 1–11 | Consistency of the flow text across the 9 files (R11, IMP6) |

- Final run: no package is touched, so no `pnpm test/typecheck/lint`. Run Step 11's greps, `git diff --name-only main` and `node --test` on the hook test.

## After implementation
- single-agent: the main session runs the Step 11 checks itself and sets this plan to `done`. No spec to mark `implemented`. Insights only if something substantial and non-duplicate came up. No plan-verifier `final` (Q5); the user may run it ad hoc.
- The new plan-audit applies to plans written after this lands.
- The user runs `/pr-self-review` before any PR.

## Risks & open questions
- **Cap counting (interpretation).** "max 2 per checker" is a total per checker per plan run; for architecture-reviewer it covers both its own fix rounds and re-runs triggered by `final`. A `spec`-route restart does **not** reset the re-plan counter (default), so nothing loops silently. The user can override this when reviewing the plan.
- **Prompt-only enforcement.** The plan-audit "no commands" rule and implementer's out-of-Scope allowance are prompt rules. The hook still allows `pnpm test` for plan-verifier in either mode (`readonly-bash.mjs:17-21`).
- **Test files skip architecture review.** Their architecture is covered only by `pnpm lint` in `final` and by `/pr-self-review` (IMP5, accepted).
- **Delegation by description.** Inference: too broad a `description` could make Claude Code pick plan-verifier for planning tasks, so keep "plan-audit" tied to "draft plan before approval".
- **Requirements Review is not persisted** (Q1 a). If the main session forgets to pass it, RO completeness rows fall back to `not-verifiable`. Step 10 makes passing it an explicit instruction.
- **Old plans** have no `Plan audit:` line and no AC/RO material: Spec "none" or a pre-2026-12-03 plan means no AC rows, and a missing *Review outcomes* means no RO rows (not `missing`).
