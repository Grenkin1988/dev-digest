---
name: sdd-run
description: "Runs the multi-agent SDD execution pipeline for an approved plan: implementer → architecture-reviewer (+ fix rounds) → test-writer → plan-verifier final (+ fix rounds) → doc-writer. Takes a spec path, optional extra requirements text and design files. spec-creator and implementation-planner are NOT part of it: run them by hand first."
disable-model-invocation: true
argument-hint: "<spec-path> [--plan <plan-path>] [--design <path> ...] [extra requirements text]"
metadata:
  version: "1.0.0"
  tags: sdd, workflow, orchestration
---

# SDD run

Arguments: `$ARGUMENTS`

You are the main session. You orchestrate; the subagents do the work. Pass **file paths**
between agents, not file dumps. Fix-round rules and caps: *Fix rounds and caps* in
`.claude/agents/README.md` (the source of truth; summarised below).

## 0. Parse and check (stop on any failure, tell the user why)

1. **Spec**: the first argument. It must exist and have `Status: approved` (or later).
2. **Plan**: `--plan <path>` if given; otherwise the one plan in `docs/plans/` whose `Spec:`
   line names this spec. None or several → stop and ask. It must be `Status: approved`
   with `Execution mode: multi-agent` (single-agent plans are run by the main session
   itself, not by this command).
3. **Designs**: every `--design <path>` (mockups, screenshots); check each exists.
4. **Extra requirements**: all remaining text. Empty is fine.

Print one line: spec, plan, designs, extra requirements (short), then start.

## 1. Pipeline

Give every agent: plan path, spec path, designs, extra requirements. Keep each report.

**Lean briefs (save re-reads).** Spec and plan are large and every agent would otherwise
read both in full. In each brief name exactly what the agent needs, and tell it to read
only that:
- implementer: its step numbers, the AC ids those steps `cover`, and the plan sections
  *Constraints*, *Skills for implementer* and the *Tests* rows owned by implementer. "Read
  the spec only for these AC ids; open other sections only if one of them is unclear."
- test-writer: the *Tests* rows it owns and the AC ids they pin.
- every agent, for code: start from the plan's `path:NN` citations and the files of its
  own steps or tests. Read a cited range (about ±40 lines), not the whole file, unless
  the agent is editing that file or the range doesn't answer the question. Each file read
  stays in the agent's context and is re-sent on every later turn, so it is the main
  cost of a run, not the brief.
- architecture-reviewer: the diff (file list) and the plan's *Constraints*; it never needs
  the spec.
- doc-writer: the *Scope* and *AC traceability* sections, plus the reports.
- plan-verifier `final` is the exception: it reads both in full by design.
Pass reports as one condensed file in the scratchpad (not pasted inline), and tell the
agent what changed since that file was written.

**Steps owned by `user` or `main session`** (see *Who may own a step*,
`.claude/agents/README.md`) are not given to a subagent:
- `user` (dependency install, `db:migrate`, a do-not-touch gate confirmation): stop, show
  the exact command or diff, wait for the user, verify the result (e.g. the package
  resolves), then continue.
- `main session` (e2e flows, `docs/agent-prompts/**`, package README prose,
  `.env.example`): the main session writes them itself at the point the plan places them,
  runs the step's *Verify*, and reports it like any other step. This is the only code or
  docs the main session writes.
If an older plan assigns such work to a subagent that its *Hard rules* forbid, do it the
same way and say so — do not send the subagent and wait for it to bounce.

| # | Agent | Input on top of the common one | Next |
|---|-------|--------------------------------|------|
| 1 | `implementer` (one, or parallel lanes, see below) | — | any Status `blocked` → stop, show the report |
| 2 | `architecture-reviewer` | diff base: the commit the run started from (usually `HEAD` before the run), not `main` when the branch carries unrelated commits | any blocking finding → **2a**; any non-blocking finding → **2b**; else 3 |
| 2b | **ask the user** (no agent) | the non-blocking findings, each marked whether it changes a component API, contract, prop or exported helper that tests will target | user picks "fix now" (→ 2a with those ids) or "leave open" (→ 3, list them in the final summary). Always decide **before** step 3, so test-writer never writes tests against an API about to change |
| 2a | `implementer` (fix round) | the Architecture Review | then `architecture-reviewer` on the fix diff only (file list from the fix report); repeat |
| 3 | `test-writer` | Implementation Report | red test under *Suspected production defects* → treat as a code gap in 4a |
| 4 | `plan-verifier` mode `final` | Implementation + Test Reports, extra requirements | gaps → **4a**, else 5 |
| 4a | code gaps → `implementer`, then `architecture-reviewer` on that diff (counts against 2a's cap); test gaps → `test-writer` | the Plan Verification Report gaps | then step 4 again |
| 5 | `doc-writer` | target packages from the plan's Scope | — |

**Parallel implementers (step 1 only).** Take the lanes from the plan's *Lanes* table
(the planner sets them; plan-verifier audits them). Quick sanity check before starting:
one package per lane, no file in two lanes. If it fails, or the plan has no *Lanes*
table (older plans), run one implementer for all steps and say why.

Start every lane whose *Starts after* is done in one message (parallel `Agent` calls);
start a dependent lane when its prerequisite lane finishes. Tell each implementer:
"execute only steps N, M; steps X, Y run in parallel in another lane, do not touch their
files". Print the lane split before starting. Wait for all lanes, then go to step 2 with
all Implementation Reports; architecture-reviewer reviews the whole diff once. Fix rounds
(2a, 4a) use one implementer.

**Caps**: 2 fix rounds for 2a, 2 rounds for 4a. At a cap, or if implementer reports that a
fix needs a re-plan (crosses a package, contract or migration change), stop and show the
remaining findings to the user for a decision. Never loop silently, never skip a step,
never fix code yourself (the only exception is a step the plan owns as `main session`,
see above).

After each step print one short progress line (step, verdict, round `n/2`).

## 2. Finish

1. Set the plan's `Status:` to `done` (all green), `partial` or `blocked`, and update its
   row in `docs/plans/README.md`.
2. Summary for the user: per-step verdicts, fix rounds used, files changed, anything left
   open, insights recorded.
3. Remind: run `/security-review`, then `/pr-self-review` before `gh pr create`. Do not
   commit unless the user asks.
