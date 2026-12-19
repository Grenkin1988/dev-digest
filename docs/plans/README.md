# Development plans

Structured Development Plans produced by the `implementation-planner` subagent
(`.claude/agents/implementation-planner.md`) from an approved feature spec
(`specs/SPEC-NN-*.md` when cross-package, else `<pkg>/specs/SPEC-NN-*.md`) or a small change that adds no new behaviour. Plans written
before 2026-12-03 came from the former `planner` agent and have no spec or execution mode.

## Workflow

1. The main session runs `implementation-planner` in `review` mode. It checks the
   requirements and returns spec issues, questions, improvements and the execution-mode
   question. Spec issues to fix go back to `spec-creator`.
2. The main session runs it in `plan` mode with the user's answers, saves the returned plan
   here as `YYYY-MM-DD-<slug>.md` and adds a row below with status `draft`. Then it runs
   `plan-verifier` in `plan-audit` mode (spec path, plan path, Requirements Review text).
   Gaps labelled `plan` go back to `implementation-planner` (plan mode, as `AUD<n>`), and
   the draft is overwritten; gaps labelled `spec` go the spec-issue route to `spec-creator`.
   Caps: *Fix rounds and caps* in [`.claude/agents/README.md`](../../.claude/agents/README.md).
   The main session adds the line
   `Plan audit: <verdict> · YYYY-MM-DD · re-plans <n>/2` under `Status: draft` and shows the
   plan with the audit to the user.
3. The user approves, and the status becomes `approved`. Nobody executes a plan that isn't
   `approved`.
4. The plan's `Execution mode` decides who executes it:
   - `multi-agent` (or absent in older plans): `implementer` writes the code and returns an
     Implementation Report; `architecture-reviewer` checks it, and its findings go back to
     `implementer` in fix rounds; `test-writer` then writes the new tests the *Tests*
     section assigns to it (`implementer` writes no new tests); `plan-verifier` (`final`)
     checks the plan and every spec AC against the result; `doc-writer` marks the spec
     `implemented`.
   - `single-agent`: the main session executes every step, writes the tests, runs the
     checks and marks the spec `implemented` itself, with no subagents. The plan-audit
     already ran before approval; there is no plan-verifier `final`.
5. The status becomes `done`, `partial` or `blocked`. Security review is done with the
   built-in `/security-review` command, and the user runs `/pr-self-review` before any PR.

Status values: `draft` · `approved` · `done` · `partial` · `blocked` · `superseded`.

## Plans

| Plan | Status | Date | Summary |
|------|--------|------|---------|
| [2026-11-27-review-and-docs-subagents](2026-11-27-review-and-docs-subagents.md) | done | 2026-11-27 | Add test-writer, architecture-reviewer, plan-verifier and doc-writer subagents, a read-only Bash hook, and update the agents README |
| [2026-11-27-intent-layer](2026-11-27-intent-layer.md) | done | 2026-11-27 | Intent Layer: flash-model PR intent classifier (author or changes-only mode), pr_intent persistence + stale/re-derive, scope-aware review filter keeping one serious signal, Overview Intent card |
| [2026-11-28-smart-diff](2026-11-28-smart-diff.md) | done | 2026-11-28 | Smart Diff: pure path classifier + GET /pulls/:id/smart-diff, role-grouped Files changed tab with Smart/Original toggle, inline findings (dot, line bar + label, FindingCard), SmartDiffRole widened in both vendor/shared copies |
| [2026-11-30-devdigest-mcp-server](2026-11-30-devdigest-mcp-server.md) | approved | 2026-11-30 | devdigest-mcp: new stdio mcp-server/ package (HTTP client to :3001, zero server changes) with list_agents, run_agent_on_pr (start+wait+findings), get_findings, get_conventions, get_blast_radius stub; .mcp.json, docs, CI |
| [2026-12-01-blast-radius](2026-12-01-blast-radius.md) | done | 2026-12-01 | Blast Radius: blast module GET /pulls/:id/blast (one getBlastRadius read, grouped by symbol, degraded+reason via server-local BlastRadius.extend), Overview card with file:line links + endpoint/cron chips + resync, real MCP get_blast_radius; optional graph view / prior PRs |
| [2026-12-02-mcp-mentor-followups](2026-12-02-mcp-mentor-followups.md) | done | 2026-12-02 | devdigest-mcp mentor follow-ups: list_agents description, get_findings numeric start_line/end_line + all_runs (per-run findings, capped, hard char cap), package.json stub text |
| [2026-12-02-review-engine-batching](2026-12-02-review-engine-batching.md) | done | 2026-12-02 | Review engine: map-reduce batches files into ≤800-line chunks with 3-way bounded parallelism (chunk-order reduce), and structured calls fail fast on finish_reason=length with a strategy hint and kept spend |
| [2026-12-02-review-runaway-output-guard](2026-12-02-review-runaway-output-guard.md) | done | 2026-12-02 | Cap review output at 32k, low reasoning on OpenRouter, record reasoning tokens, targeted retry of reasoning-runaway chunks |
| [2026-12-03-plan-audit-and-review-order](2026-12-03-plan-audit-and-review-order.md) | done | 2026-12-03 | plan-verifier plan-audit mode (draft plans, spec-aware, no commands) + spec-aware final; multi-agent order implementer → architecture-reviewer (+fix rounds) → test-writer → plan-verifier final → doc-writer; caps of 2 per checker |
| [2026-12-05-project-context-folder](2026-12-05-project-context-folder.md) | done | 2026-12-05 | SPEC-01: attach repo docs to agents/skills per repo, inject as untrusted ## Project context, trace per-doc, Project Context page with doc index |
| [2026-12-05-pr-brief](2026-12-05-pr-brief.md) | done | 2026-12-05 | SPEC-02: PR Brief on Overview (summary, Risk areas, Review focus), one risk_brief call within 8k tokens, grounded paths/lines, SHA-bound cache, ?tab=diff&file=&line= navigation |
| [2026-12-11-eval-pipeline](2026-12-11-eval-pipeline.md) | done | 2026-12-11 | SPEC-03 P0 eval pipeline: eval module + migration 0015, eval contract in both vendor copies, case modal and Evals tab, seed, verify:l06 (lite, L1 server → L2 client) |
| [2026-12-12-eval-dashboard-and-extras](2026-12-12-eval-dashboard-and-extras.md) | done | 2026-12-12 | SPEC-04: Eval Dashboard (/eval, /eval/[agentId], trend, drop alert, Run all), Promote, case modal extras, single-case and skill evals, unit-testing eval cases (lite, L1 server → L2 client) |
| [2026-12-19-multi-agent-review](2026-12-19-multi-agent-review.md) | done | 2026-12-19 | SPEC-05: agentIds launch as one multi-run (batch_id), parallel executor, GET /agents/estimates + /multi-agent-runs/:id with location grouping, PR Detail picker, /repos/:repoId/multi-agent (Configure run, Columns/Tabs, shared Run Trace drawer, Where agents disagree) (L1 server · L2 client foundation · L3 client screens) |
| [2026-12-19-ci-export-and-runs](2026-12-19-ci-export-and-runs.md) | approved | 2026-12-19 | SPEC-05: export an agent to GitHub Actions (devdigest/ci PR), CI tab, CI Runs page and run ingest into agent_runs (source='ci') |
