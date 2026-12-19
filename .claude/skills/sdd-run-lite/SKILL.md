---
name: sdd-run-lite
description: "Runs the lite SDD execution pipeline for an approved plan, with fewer agent starts than /sdd-run: implementer per lane writes tests from the ACs, then code, then self-reviews → main session runs scripts/verify.sh --full → one read-only reviewer (ACs, tests, architecture) → implementer fix rounds → main session marks the spec implemented. Same arguments as /sdd-run; spec-creator and implementation-planner are NOT part of it."
disable-model-invocation: true
argument-hint: "<spec-path> [--plan <plan-path>] [--design <path> ...] [extra requirements text]"
metadata:
  version: "1.0.0"
  tags: sdd, workflow, orchestration, cost
---

# SDD run — lite

Arguments: `$ARGUMENTS`

You are the main session. You orchestrate; the subagents do the work. This is the
cheaper alternative to `/sdd-run`, kept next to it so the two can be compared on the same
kind of plan (`docs/retros/ledger.md`). The difference:

| | `/sdd-run` | `/sdd-run-lite` |
|---|---|---|
| New tests | `test-writer`, after the architecture review | `implementer`, **first**, from the AC text |
| Review | `architecture-reviewer` + `plan-verifier final`, two fix loops | one `reviewer` per lane (in parallel), one fix loop |
| Long checks | each agent runs suites | main session runs `scripts/verify.sh --full` once per round |
| Docs | `doc-writer` | main session pastes the reviewer's AC map; `doc-writer` only when the plan's Scope has `<pkg>/docs/**` |
| Agent starts (typical) | 6–10+ | lanes × 2 (implementer + reviewer) (+ 1–2 per fix round) |

Fix-round caps: *Fix rounds and caps* in `.claude/agents/README.md` (lite rows).

## 0. Parse and check (stop on any failure, tell the user why)

Same as `/sdd-run` step 0 (`.claude/skills/sdd-run/SKILL.md`): the spec is `approved`;
the plan is the one in `docs/plans/` naming this spec (or `--plan`), `Status: approved`,
`Execution mode: multi-agent`; every `--design` exists; the rest is extra requirements.
The plan needs no change: Tests rows owned by `test-writer` are written by the
implementer of that package's lane.

Bootstrap the checkout before any lane starts: run `scripts/verify.sh --bootstrap` once. It
installs every package's deps from its own lockfile where `node_modules` is missing or is a
link to another checkout, and does nothing when all are in place. A fresh git worktree has no
`node_modules`. In the SPEC-05 run, lanes worked around that with a junction to the main
checkout, so ESLint could not resolve its plugins and a lint error first surfaced in step 2,
and the main session spent many turns installing deps (`docs/retros/ledger.md`, 2026-12-19).
If the bootstrap fails, stop and show `.verify/<pkg>-install.log`. Tell implementers in their
brief that deps are installed and that `pnpm` commands work as-is: no junctions, no direct
`node node_modules/...` calls.

For e2e, `scripts/verify.sh --e2e` calls `scripts/e2e.sh` through bash. On Windows that
script points `AGENT_BROWSER_BIN` at the agent-browser `.exe` itself, so no manual re-run is
needed. A failed flow re-run by hand to rule out a flake goes in the summary as the re-run
result.

Record the start commit: `git rev-parse HEAD` (the diff base for the reviewer).
Print one line: spec, plan, base, designs, extra requirements (short), then start.

## 1. Pipeline

**Brief every agent with paths, not content**, and name what to read (the lean-brief
rules of `/sdd-run` apply). Every implementer brief starts with the line
**`Pipeline: lite`** — without it the implementer writes no tests.

**Implementer brief (per lane), always in this shape.** Implementer turns are the main
cost of a run (each turn re-sends the whole context; the SPEC-02 replay's server and
client lanes took 77–91 turns), so hand each lane exactly what it needs and forbid the rest:

```
Pipeline: lite
Plan: docs/plans/<file>.md — read only: steps <N, M> (full text), Constraints,
  Skills for implementer, and these Tests rows: <T…>. Do not read the rest of the plan.
Spec: <path> — read only AC <ids> (and the Edge cases they name).
Files to edit (from the steps): <path>, <path>, …
Files to read, as ranges (from the plan's path:NN citations, about ±40 lines):
  <path:NN>, <path:NN>, …
Line endings: <CRLF / LF per file to edit, from `git ls-files --eol`>
Other lanes (do not touch their files): <lane → files>
Batch your work: several edits per turn, one focused test run per step, no re-reads
of a file you already have unless it changed.
```

Build the file lists from the steps and their `path:NN` citations before starting the
lane; don't make the implementer discover them from *Scope*. For the line endings, run
`git ls-files --eol <files to edit>` once for all lanes and put each file's `w/` value (the
working copy: `w/crlf` or `w/lf`) in the briefs. The `i/` value doesn't help: git stores
these files as LF, and on a Windows checkout most `server/src/**` files,
`vendor/shared/contracts` included, are CRLF on disk (`server/INSIGHTS.md`). This matters
most for a gate step on a do-not-touch path (`vendor/shared`, `vendor/ui`), where a
`\n`-anchored edit silently misses.

**Reviewer brief (per lane), always in this shape.** One reviewer for a whole multi-lane
diff reads too little of it: in the SPEC-03 run a single reviewer made 25 tool calls on
a 110-file, two-package diff, never opened the service, executor, repository or any
client file, and marked most ACs "reported, not read" (`docs/retros/ledger.md`,
2026-12-12). So start one `reviewer` per lane of the plan's *Lanes* table, **in the same
message**, each scoped to its lane:

```
Lane: <id> (<package>) — review only this lane; the other lanes have their own reviewer.
Plan: docs/plans/<file>.md — read only: steps <N, M>, Constraints, the Tests rows of this
  lane, Scope rows of this lane.
Spec: <path> — read only AC <ids covered by this lane's steps> and their Edge cases.
Diff base: <sha>. Lane files (from Scope): <path>, <path>, …
Must read in full (the core of the lane; an AC is `met` only after you read its code):
  <the lane's service/executor/repository/helpers, or hooks/components/tabs> …
Evidence: .verify/summary.md (+ the Failing tests lines of this lane's package, if any).
Reports: <scratchpad file> (this lane's section, plus cross-lane notes).
Cross-lane: list contract or API mismatches you see with another lane as findings
  of kind `code` naming both files; do not review the other lane's files otherwise.
```

A one-lane plan (or a single implementer run) still gets one reviewer, with the
"Must read in full" line. Merge the lane reports before step 3's routing: findings
keep their lane prefix (`L1-R1`, `L2-R1`), and the AC maps are joined into one.

| # | Who | Input | Next |
|---|-----|-------|------|
| 1 | `implementer` per lane (parallel, same lane rules as `/sdd-run`) | `Pipeline: lite`; plan, spec; its step numbers; the AC ids those steps cover; the *Tests* rows of its package (owner `test-writer` or `implementer`); *Constraints* and *Skills for implementer* | any `blocked` → stop, show the report |
| 1b | main session | steps owned by `main session` / `user` (e2e flows, deps, `db:migrate`), at the point the plan places them | — |
| 2 | main session | `scripts/verify.sh --full` (add `--e2e` only if the plan adds or changes an e2e flow and Docker is up) | read only the printed summary, never the logs |
| 3 | `reviewer` per lane (parallel, one message; *Reviewer brief* above) | plan, spec, base, `.verify/summary.md`, the Implementation Reports condensed into one scratchpad file, the lane's files and its must-read list. If the summary has failures, also paste its *Failing tests* lines (exact names, never just a count) into the brief of the lane that owns that package | blocking `code`/`test`/`scope` → **3a**; non-blocking only → **3b**; `plan`/`spec`/`env`/`verify` → stop and ask the user; clean → 4 |
| 3a | `implementer` fix round (`Pipeline: lite`) | the Review Report's finding ids (blocking, plus any the user picked in 3b), the exact failing test names from the summary, and the files each finding cites (same brief shape as step 1). Prefer **resuming** the lane's implementer with SendMessage when it finished less than ~5 minutes ago (its context is still cached); otherwise start one fresh implementer for all findings | then `scripts/verify.sh` (quick) → re-run only the reviewer of each lane the fix touched (resume it with SendMessage when it is still cached), with the fix file list and the previous ids |
| 3b | **ask the user** | the non-blocking findings | "fix now" → 3a with those ids; "leave open" → 4, listed in the summary |
| 4 | main session | the reviewers' *AC map for the spec*, joined into one table | set the spec `Status: implemented`, add or update its *Implementation* section with the map, update the Status cells of its index rows. If the plan's Scope lists `<pkg>/docs/**`, run `doc-writer` for those docs only |

**Caps:** 2 fix rounds (3a). At the cap, or if the implementer says a fix needs a re-plan
(another package, a contract or a migration), stop and show the open findings.
Never loop silently, never skip a step, never fix code yourself (only `main session` steps
of the plan).

After each step print one short line: step, verdict, round `n/2`.

## 2. Finish

1. Set the plan's `Status:` to `done`, `partial` or `blocked` and update its row in
   `docs/plans/README.md`.
2. Summary for the user: per-step verdicts, fix rounds used, files changed, findings left
   open, insights recorded, agent starts (count every Agent call and resume).
3. Remind: run `/workflow-retro deep label:lite-<slug>` to log the run for comparison,
   then `/security-review`, then `/pr-self-review` before `gh pr create`. Do not commit
   unless the user asks.
