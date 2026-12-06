# Workflow retro ledger

One row per `/workflow-retro` run, so multi-agent runs can be compared over time.
Token figures are sub-agent totals (input+output combined) unless the row says `deep`.

| date | label | agents | in→out tok | cache hit | wall | parallelism | cost | top recommendation |
|------|-------|--------|-----------|-----------|------|-------------|------|--------------------|
| 2026-12-05 | sdd-run-spec01-project-context | 7 (all depth-1; L1/L3/test-writer/arch resumed 2–4×) | ~1.10M combined (in/out split n/a) | n/a | ~58 min agent-time (wall n/a, 3 user gates) | ~1.1x (only L1‖L2, arch‖test-writer) | n/a | Planner/auditor must check each step owner against that agent's hard rules (pnpm add, e2e/**, docs/agent-prompts/** all bounced back to the user/main session) |
| 2026-12-05 | sdd-spec02-pr-brief (spec → plan → /sdd-run) | 13 instances / 19 dispatches (all depth-1, 0 nested; spec-creator, planner, auditor, fix-implementer, arch-reviewer resumed) | ~2.37M combined (in/out split n/a) | n/a | ~67 min agent-time (wall n/a, ~8 user gates) | ~1.1x (L1‖L3, L2‖L3; e2e/doc-writer in background) | n/a | Split test-writer per package in parallel (one 807 s / 221k agent was the critical path), and let re-plan return only changed sections (268k tokens to fix 3 small audit gaps) |
