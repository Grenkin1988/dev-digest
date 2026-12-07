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
| Review | `architecture-reviewer` + `plan-verifier final`, two fix loops | one `reviewer`, one fix loop |
| Long checks | each agent runs suites | main session runs `scripts/verify.sh --full` once per round |
| Docs | `doc-writer` | main session pastes the reviewer's AC map; `doc-writer` only when the plan's Scope has `<pkg>/docs/**` |
| Agent starts (typical) | 6–10+ | lanes + 1 reviewer (+ 1–2 per fix round) |

Fix-round caps: *Fix rounds and caps* in `.claude/agents/README.md` (lite rows).

## 0. Parse and check (stop on any failure, tell the user why)

Same as `/sdd-run` step 0 (`.claude/skills/sdd-run/SKILL.md`): the spec is `approved`;
the plan is the one in `docs/plans/` naming this spec (or `--plan`), `Status: approved`,
`Execution mode: multi-agent`; every `--design` exists; the rest is extra requirements.
The plan needs no change: Tests rows owned by `test-writer` are written by the
implementer of that package's lane.

Record the start commit: `git rev-parse HEAD` (the diff base for the reviewer).
Print one line: spec, plan, base, designs, extra requirements (short), then start.

## 1. Pipeline

**Brief every agent with paths, not content**, and name what to read (the lean-brief
rules of `/sdd-run` apply). Every implementer brief starts with the line
**`Pipeline: lite`** — without it the implementer writes no tests.

| # | Who | Input | Next |
|---|-----|-------|------|
| 1 | `implementer` per lane (parallel, same lane rules as `/sdd-run`) | `Pipeline: lite`; plan, spec; its step numbers; the AC ids those steps cover; the *Tests* rows of its package (owner `test-writer` or `implementer`); *Constraints* and *Skills for implementer* | any `blocked` → stop, show the report |
| 1b | main session | steps owned by `main session` / `user` (e2e flows, deps, `db:migrate`), at the point the plan places them | — |
| 2 | main session | `scripts/verify.sh --full` (add `--e2e` only if the plan adds or changes an e2e flow and Docker is up) | read only the printed summary, never the logs |
| 3 | `reviewer` | plan, spec, base, `.verify/summary.md`, the Implementation Reports condensed into one scratchpad file | blocking `code`/`test`/`scope` → **3a**; non-blocking only → **3b**; `plan`/`spec`/`env`/`verify` → stop and ask the user; clean → 4 |
| 3a | `implementer` fix round (`Pipeline: lite`) | the Review Report's finding ids (blocking, plus any the user picked in 3b). Prefer **resuming** the lane's implementer with SendMessage when it finished less than ~5 minutes ago (its context is still cached); otherwise start one fresh implementer for all findings | then `scripts/verify.sh` (quick) → `reviewer` re-run with the fix file list and the previous ids |
| 3b | **ask the user** | the non-blocking findings | "fix now" → 3a with those ids; "leave open" → 4, listed in the summary |
| 4 | main session | the reviewer's *AC map for the spec* | set the spec `Status: implemented`, add or update its *Implementation* section with the map, update the Status cells of its index rows. If the plan's Scope lists `<pkg>/docs/**`, run `doc-writer` for those docs only |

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
