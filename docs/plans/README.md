# Development plans

Structured Development Plans produced by the `planner` subagent (`.claude/agents/planner.md`)
and executed by the `implementer` subagent (`.claude/agents/implementer.md`).

## Workflow

1. The main session runs `planner` with a change request.
2. The main session saves the returned plan here as `YYYY-MM-DD-<slug>.md`, adds a row
   below with status `draft` and shows it to the user.
3. The user approves, and the status becomes `approved`. `implementer` refuses to execute
   a plan that isn't `approved`.
4. `implementer` runs with the plan path and returns an Implementation Report. The status
   becomes `done`, `partial` or `blocked`.
5. `test-writer` runs after `implementer` and writes the new tests that the plan's *Tests*
   section assigns to it. `implementer` writes no new tests.
6. Architecture and security review are done by separate agents, and the user runs
   `/pr-self-review` before any PR.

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
